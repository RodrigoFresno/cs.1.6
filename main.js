import { Xash3D, Net, ErrNoLocation } from 'xash3d-fwgs';
import { unzipSync, Unzip, UnzipInflate } from 'fflate';
// Binários da engine vão em base64 (.b64) no repo: o conector do GitHub só
// grava texto. Este interceptador busca o .b64, decodifica e entrega os
// bytes originais pra engine (WASM/PK3), byte a byte iguais aos do pacote.
const __origFetch = window.fetch.bind(window);
const __BIN = /\.(wasm|pk3)$/;
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url;
  const path = new URL(url, location.href).pathname;
  if (__BIN.test(path)) {
    let b64;
    if (path.endsWith('/xash.wasm')) {
      // Grande demais pro upload do repo: vai fatiado em .b64.0/.1/.2.
      const parts = await Promise.all([0, 1, 2].map(async (i) => {
        const pr = await __origFetch(url + '.b64.' + i, init);
        if (!pr.ok) throw new Error('xash.wasm.b64.' + i + ': HTTP ' + pr.status);
        return (await pr.text()).trim();
      }));
      b64 = parts.join('');
    } else {
      const r = await __origFetch(url + '.b64', init);
      if (!r.ok) return r;
      b64 = (await r.text()).trim();
    }
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const type = path.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
    return new Response(bytes, { status: 200, headers: { 'Content-Type': type } });
  }
  return __origFetch(input, init);
};

const $ = (s) => document.querySelector(s);
const gate = $('#gate'), msg = $('#msg'), status = $('#status'), actions = $('#actions');
const bar = $('#bar'), barFill = $('#bar i');
const params = new URLSearchParams(location.search);
window.__logs = [];
window.__state = 'boot';

// --- Diagnóstico escondido (?diag=1): painel visível com etapas e tempos ---
// Método do Asleep: última linha sempre visível pra foto do travamento.
const DIAG = params.get('diag') === '1';
const __t0 = performance.now();
let __diagEl = null, __diagLines = [], __beat = 0;
function diagRender() {
  if (!__diagEl) return;
  __diagEl.textContent = __diagLines.slice(-22).join('\n');
}
function diag(tag, text) {
  const t = ((performance.now() - __t0) / 1000).toFixed(1).padStart(6, ' ');
  const line = t + 's [' + tag + '] ' + text;
  __diagLines.push(line);
  if (__diagLines.length > 300) __diagLines.shift();
  diagRender();
  return line;
}
if (DIAG) {
  __diagEl = document.createElement('pre');
  __diagEl.id = 'diag';
  __diagEl.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9999;margin:0;' +
    'padding:6px 8px;background:rgba(0,0,0,.82);color:#7CFC90;font:11px/1.35 monospace;' +
    'white-space:pre-wrap;word-break:break-all;pointer-events:none;max-height:46vh;overflow:hidden';
  document.body.appendChild(__diagEl);
  const mem = performance.memory
    ? ' heap=' + Math.round(performance.memory.usedJSHeapSize/1048576) + '/' +
      Math.round(performance.memory.jsHeapSizeLimit/1048576) + 'MB' : ' heap=n/d';
  diag('diag', 'UA=' + navigator.userAgent);
  diag('diag', 'tela=' + innerWidth + 'x' + innerHeight + ' dpr=' + devicePixelRatio +
    ' cores=' + (navigator.hardwareConcurrency || '?') +
    ' devMem=' + (navigator.deviceMemory || '?') + mem);
  diag('diag', 'crossOriginIsolated=' + window.crossOriginIsolated +
    ' SharedArrayBuffer=' + (typeof SharedArrayBuffer !== 'undefined') +
    ' standalone=' + (window.navigator.standalone === true));
  const gl2 = document.createElement('canvas').getContext('webgl2');
  diag('diag', 'webgl2=' + !!gl2 + (gl2 ? ' ' + gl2.getParameter(gl2.VERSION) : ''));
  const __ce = console.error.bind(console);
  console.error = (...a) => { diag('console-ERRO', a.join(' ').slice(0,180)); __ce(...a); };
  window.addEventListener('error', (e) =>
    diag('ERRO-JS', (e.message || e.type) + ' @' + (e.filename || '') + ':' + (e.lineno || '')));
  window.addEventListener('unhandledrejection', (e) =>
    diag('ERRO-PROMISE', String(e.reason && e.reason.message || e.reason)));
  setInterval(() => {
    __beat++;
    const m = performance.memory
      ? ' heap=' + Math.round(performance.memory.usedJSHeapSize/1048576) + 'MB' : '';
    diag('beat', '#' + __beat + ' estado=' + window.__state + m +
      ' logs=' + window.__logs.length);
  }, 5000);
}


function setProgress(pct, text) {
  bar.style.display = pct == null ? 'none' : 'block';
  if (pct != null) barFill.style.width = Math.round(pct) + '%';
  if (text) status.textContent = text;
}
function logLine(s) {
  if (DIAG) diag('engine', String(s).slice(0, 180));
  window.__logs.push(String(s));
  if (window.__logs.length > 4000) window.__logs.shift();
  console.log(s);
}

// --- IndexedDB: guarda o ZIP do jogo uma vez só, só neste aparelho ---
const DB = 'cs16-iphone', STORE = 'files', KEY = 'game-zip';
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet() {
  const db = await idb();
  return new Promise((res, rej) => {
    const q = db.transaction(STORE).objectStore(STORE).get(KEY);
    q.onsuccess = () => res(q.result || null);
    q.onerror = () => rej(q.error);
  });
}
async function idbPut(blob) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(blob, KEY);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}
async function idbDel() {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(KEY);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

function button(label, fn, secondary) {
  const b = document.createElement('button');
  b.textContent = label;
  if (secondary) b.className = 'secondary';
  b.addEventListener('click', fn, { once: false });
  return b;
}
function pickLabel(label, secondary) {
  const l = document.createElement('label');
  l.className = 'pick' + (secondary ? ' secondary' : '');
  l.textContent = label;
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.zip,application/zip';
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0];
    if (!f) return;
    try {
      setProgress(5, 'Guardando o ZIP neste aparelho…');
      await idbPut(f);
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      showHome(f);
    } catch (e) { fail(e); }
  });
  l.appendChild(input);
  return l;
}

function fail(e) {
  if (DIAG) diag('FALHA', String(e && e.stack || e).slice(0, 300));
  window.__state = 'error';
  console.error(e);
  gate.classList.remove('hidden');
  msg.textContent = 'Algo deu errado ao abrir o jogo.';
  setProgress(null, String(e && e.message || e));
}

const LIB = {
  filesystem: 'engine/xash3d-fwgs/filesystem_stdio.wasm',
  xash: 'engine/xash3d-fwgs/xash.wasm',
  menu: 'engine/cs16-client/menu_emscripten_wasm32.wasm',
  client: 'engine/cs16-client/client_emscripten_wasm32.wasm',
  server: 'engine/cs16-client/cs_emscripten_wasm32.wasm',
};
const FILES_MAP = {
  'libref_webgl2.wasm': 'engine/xash3d-fwgs/libref_webgl2.wasm',
  'libref_soft.wasm': 'engine/xash3d-fwgs/libref_soft.wasm',
  'dlls/cs_emscripten_wasm32.wasm': LIB.server,
  'dlls/cs_emscripten_wasm32.so': LIB.server,
  'dlls/mp_emscripten_wasm32.wasm': LIB.server,
  'dlls/mp_emscripten_wasm32.so': LIB.server,
  'dlls/yapb_emscripten_wasm32.wasm': 'engine/cs16-client/yapb_emscripten_wasm32.wasm',
  'dlls/yapb_emscripten_wasm32.so': 'engine/cs16-client/yapb_emscripten_wasm32.wasm',
};

const MAPS = [
  ['de_dust2','Dust 2'],['de_dust','Dust'],['de_inferno','Inferno'],['de_nuke','Nuke'],
  ['de_train','Train'],['de_aztec','Aztec'],['de_cbble','Cobble'],['de_chateau','Chateau'],
  ['de_piranesi','Piranesi'],['de_prodigy','Prodigy'],['de_storm','Storm'],['de_survivor','Survivor'],
  ['de_torn','Torn'],['de_vertigo','Vertigo'],['de_airstrip','Airstrip'],
  ['cs_office','Office'],['cs_italy','Italy'],['cs_assault','Assault'],['cs_militia','Militia'],
  ['cs_estate','Estate'],['cs_havana','Havana'],['cs_backalley','Backalley'],['cs_siege','Siege'],
  ['cs_747','747'],['as_oilrig','Oilrig'],
];
// Multiplayer P2P (Rodrigo + Maria): os pacotes da engine vão por um
// RTCDataChannel (PeerJS) entre os dois iPhones, sem servidor de jogo.
// O netcode web já é plugável: a casca fornece um sender e alimenta a fila
// de entrada do Net com IP/porta falsos consistentes de cada lado.
const HOST_IP = [127, 0, 0, 1], GUEST_IP = [127, 0, 0, 1], SERVER_PORT = 27015;
function wireNet(xash, conn, role) {
  const stats = window.__netStats = { sent: 0, recv: 0, role };
  const net = new Net({
    sendto(packet) {
      if (!conn.open) return;
      try { conn.send(new Uint8Array(packet.data)); stats.sent++; } catch (e) { /* canal fechando */ }
    },
  }, { maxPackets: 512, hostname: 'cs16', hostID: role === 'host' ? 1 : 2 });
  xash.net = net;
  // A engine gerada chama Module.net.sendto_batch, mas o Net expõe
  // sendtoBatch — sem o alias, as respostas do servidor somem em silêncio.
  if (!net.sendto_batch && net.sendtoBatch) net.sendto_batch = net.sendtoBatch.bind(net);
  // Diagnóstico: a engine criou socket, fez bind e lê a fila de entrada?
  stats.sock = 0; stats.bind = 0; stats.recvCalls = 0; stats.bindPorts = [];
  const fdPort = {};
  const _socket = net.socket.bind(net), _bind = net.bind.bind(net), _recv = net.recvfrom.bind(net);
  net.socket = (...a) => { stats.sock++; return _socket(...a); };
  let serverFd = null, clientFd = null;
  net.bind = (fd, ptr, len) => { stats.bind++;
    try { const h = net.em.HEAPU8; const p = (h[ptr + 2] << 8) | h[ptr + 3];
      stats.bindPorts.push(p); fdPort[fd] = p;
      if (p === SERVER_PORT && serverFd === null) serverFd = fd;
      if (p !== SERVER_PORT && clientFd === null) clientFd = fd;
    } catch (e) {}
    return _bind(fd, ptr, len); };
  // A fila de entrada do Net é global: sem filtro, o socket do cliente do
  // anfitrião come os pacotes do convidado antes do socket do servidor.
  // Anfitrião só entrega no socket da porta do servidor; convidado, fora dela.
  net.recvfrom = (fd, ...rest) => { stats.recvCalls++;
    const allowed = role === 'host' ? fd === serverFd : fd === clientFd;
    if (!allowed) {
      try { net.em.setValue(ErrNoLocation(net.em), 73, 'i32'); } catch (e) {}
      return -1;
    }
    return _recv(fd, ...rest); };
  const fromIp = role === 'host' ? GUEST_IP : HOST_IP;
  const fromPort = role === 'host' ? 27005 : SERVER_PORT;
  conn.on('data', async (data) => {
    let buf = data;
    if (buf && buf.arrayBuffer) buf = await buf.arrayBuffer(); // Blob
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    stats.recv++;
    net.incoming.enqueue({ ip: fromIp, port: fromPort, data: u8 });
  });
  conn.on('close', () => netDropped(role));
  conn.on('error', () => netDropped(role));
  return net;
}
function netDropped(role) {
  if (window.__state === 'net-dropped') return;
  window.__state = 'net-dropped';
  gate.classList.remove('hidden');
  msg.textContent = role === 'host'
    ? 'A Maria saiu da partida (ou a conexão caiu).'
    : 'A conexão com a sala caiu. Se quem criou a sala minimizou o jogo ou fechou, a partida acaba.';
  setProgress(null, '');
  actions.innerHTML = '';
  const b = button('Voltar pro início', () => location.reload());
  b.className = 'big';
  actions.appendChild(b);
}

async function start(zipBlob, opts) {
  opts = opts || {};
  const map = opts.map || params.get('map') || 'de_dust2';
  const team = opts.team || (params.get('team') ? Number(params.get('team')) : 1);
  const mode = opts.mode || 'solo'; // solo | host | guest
  // Sala com a Maria: quem cria escolhe bots ligados (8, completando o 5x5)
  // ou desligados (0, só os dois). Solo segue sempre com 9.
  const botCount = opts.bots != null ? opts.bots : (mode === 'solo' ? 9 : 8);
  window.__state = 'loading';
  if (DIAG) diag('start', 'map=' + map + ' team=' + team + ' mode=' + mode + ' bots=' + botCount + ' zip=' + Math.round(zipBlob.size/1048576) + 'MiB renderer=' + (params.get('renderer') || 'padrao'));
  actions.innerHTML = '';
  msg.textContent = 'Abrindo o Counter-Strike…';
  setProgress(10, 'Ligando a engine…');
  const canvas = $('#canvas');
  if (DIAG) canvas.addEventListener('webglcontextlost', (e) => diag('WEBGL', 'contexto perdido'));
  // Resolução interna limitada: o iPhone travava na tela de loading com o
  // canvas em tamanho cheio + ZIP inteiro descompactado na memória de uma
  // vez. 960 de largura máxima, CSS estica pra tela toda.
  const scale = Math.min(1, 960 / innerWidth);
  canvas.width = Math.round(innerWidth * scale);
  canvas.height = Math.round(innerHeight * scale);
  const xash = new Xash3D({
    canvas,
    renderer: params.get('renderer') || undefined,
    arguments: [...(DIAG ? ['-dev'] : []), '-windowed', '+hud_scale', '2.5', '-game', 'cstrike', '+_vgui_menus', '0',
      '+touch_config_file', 'touch_profiles/rodrigo.cfg',
      '+maxplayers', '10', '+sv_lan', '1', '+deathmatch', '1',
      ...(mode === 'guest'
        ? ['+connect', HOST_IP.join('.') + ':' + SERVER_PORT]
        : ['+map', map]),
      // Tudo liberado: grana máxima, compra o round todo, sem travas.
      '+mp_startmoney', '16000', '+mp_buytime', '60', '+mp_freezetime', '0',
      '+mp_autoteambalance', '0', '+mp_limitteams', '0', '+mp_timelimit', '0',
      '+mp_maxrounds', '0', '+mp_friendlyfire', '0', '+mp_roundtime', '9',
      // Dificuldade dos bots do ReGameDLL: 0 fácil, 1 normal, 2 difícil.
      '+bot_difficulty', String(opts.difficulty != null ? opts.difficulty : botDifficulty())],
    libraries: LIB,
    filesMap: { ...FILES_MAP, '/rodir/filesystem_stdio.wasm': LIB.filesystem, 'filesystem_stdio.wasm': LIB.filesystem },
    dynamicLibraries: [
      // A engine pede o filesystem pelo caminho absoluto
      // /rodir/filesystem_stdio.wasm (dlopen síncrono). Pré-carregar
      // exatamente esse nome faz o Emscripten reusar a instância;
      // sem isso o load falhava ("file not found, synchronous loading
      // not available"), o slot pfnLoadFileForMe da tabela de
      // enginefuncs ficava nulo e o spawn do servidor morria em
      // call_indirect/null function ao ler o banco de bots
      // (BotProfile/BotChatter) — cliente/bots nunca subiam.
      '/rodir/filesystem_stdio.wasm',
    ],
    module: {
      print: logLine,
      printErr: logLine,
    },
  });
  if (DIAG) diag('canvas', canvas.width + 'x' + canvas.height);
  window.__xash = xash;
  window.__cmd = (c) => xash.Cmd_ExecuteString(c);
  if (opts.conn) wireNet(xash, opts.conn, mode);
  if (DIAG) diag('engine', 'xash.init() comecando');
  await xash.init();
  if (DIAG) diag('engine', 'xash.init() OK');
  const FS = xash.em.FS;
  const BASE = '/rodir/';
  FS.mkdirTree(BASE);
  // Descompacta em fluxo, arquivo a arquivo direto pro FS da engine, sem
  // segurar o ZIP inteiro + todos os arquivos soltos na memória ao mesmo
  // tempo (era o pico que matava o Safari na tela de loading).
  setProgress(20, 'Carregando arquivos do jogo…');
  let fileCount = 0, sawValve = false, sawCstrike = false;
  await new Promise((resolve, reject) => {
    const uz = new Unzip();
    uz.register(UnzipInflate);
    const pending = [];
    uz.onfile = (file) => {
      if (file.name.endsWith('/')) return;
      if (file.name.startsWith('valve/')) sawValve = true;
      if (file.name.startsWith('cstrike/')) sawCstrike = true;
      const chunks = [];
      file.ondata = (err, data, final) => {
        if (err) { reject(err); return; }
        if (data && data.length) chunks.push(data);
        if (final) {
          let total = 0;
          for (const c of chunks) total += c.length;
          const bytes = new Uint8Array(total);
          let off = 0;
          for (const c of chunks) { bytes.set(c, off); off += c.length; }
          chunks.length = 0;
          const path = BASE + file.name;
          FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
          FS.writeFile(path, bytes);
          fileCount++;
          if (DIAG && fileCount % 1000 === 0) diag('zip', fileCount + ' arquivos no FS');
          if (fileCount % 500 === 0) {
            setProgress(20 + Math.min(60, fileCount / 80),
              'Carregando arquivos… ' + fileCount + ' arquivos');
          }
        }
      };
      pending.push(file);
      file.start();
    };
    (async () => {
      try {
        const reader = zipBlob.stream().getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          uz.push(value, false);
          // Respira entre pedaços pra não travar a tela no iPhone.
          await new Promise((r) => setTimeout(r, 0));
        }
        uz.push(new Uint8Array(0), true);
        resolve();
      } catch (e) { reject(e); }
    })();
  });
  if (!sawValve || !sawCstrike) {
    throw new Error('Esse ZIP não tem as pastas valve/ e cstrike/ na raiz.');
  }
  window.__fileCount = fileCount;
  if (DIAG) diag('zip', 'FIM ' + fileCount + ' arquivos valve=' + sawValve + ' cstrike=' + sawCstrike);
  setProgress(88, 'Controles de toque…');
  const [valveExtras, touchExtras, touchCfg] = await Promise.all([
    fetch('engine/xash3d-fwgs/valve/extras.pk3').then((r) => r.arrayBuffer()),
    fetch('engine/cs16-client/touch-extras.pk3').then((r) => r.arrayBuffer()),
    fetch('touch.cfg').then((r) => r.text()),
  ]);
  FS.mkdirTree(BASE + 'valve');
  FS.writeFile(BASE + 'valve/extras.pk3', new Uint8Array(valveExtras));
  FS.mkdirTree(BASE + 'cstrike');
  FS.writeFile(BASE + 'cstrike/extras.pk3', new Uint8Array(touchExtras));
  FS.mkdirTree(BASE + 'cstrike/touch_profiles');
  FS.writeFile(BASE + 'cstrike/touch_profiles/rodrigo.cfg', new TextEncoder().encode(touchCfg));
  FS.chdir(BASE);
  setProgress(100, '');
  gate.classList.add('hidden');
  window.__state = 'running';
  if (DIAG) diag('engine', 'xash.main() chamando (mapa no boot)');
  xash.main();
  if (DIAG) diag('engine', 'xash.main() retornou');
  setTimeout(() => {
    xash.Cmd_ExecuteString('touch_enable 1');
    if (mode === 'guest') startGuest(xash, team);
    else startBotsMatch(xash, team, botCount, opts.difficulty);
    if (params.get('autotest')) autotest(xash);
  }, 1500);
}

// O diálogo "Create Server" do menu não abre neste build WASM (provado
// localmente com mouse e toque): a casca cria a partida direto.
function startBotsMatch(xash, team, botCount, difficulty) {
  botCount = botCount == null ? 9 : botCount;
  difficulty = difficulty == null ? botDifficulty() : difficulty;
  window.__state = 'bots-loading';
  const cmd = (c) => { if (DIAG) diag('cmd', c); try { xash.Cmd_ExecuteString(c); } catch (e) { if (DIAG) diag('cmd-erro', c + ' :: ' + e); } };
  const unlock = () => {
    cmd('mp_startmoney 16000'); cmd('mp_buytime 60'); cmd('mp_freezetime 0');
    cmd('mp_autoteambalance 0'); cmd('mp_limitteams 0'); cmd('mp_timelimit 0');
    cmd('mp_maxrounds 0'); cmd('mp_friendlyfire 0'); cmd('mp_roundtime 9');
  };
  unlock();
  // Entra no time escolhido sozinho (1 = bandido/terrorista, 2 = polícia/CT),
  // personagem aleatório (joinclass 5). Repetir nos primeiros segundos cobre
  // o tempo de carregar o mapa; depois para pra não trocar de time no meio.
  const join = () => { cmd('jointeam ' + team); cmd('joinclass 5'); };
  [4000, 8000, 12000, 18000].forEach((t) => setTimeout(join, t));
  // Bots do próprio ReGameDLL (bot_add/bot_quota; YaPB não carrega
  // neste build). Quota uma vez só, depois do jogador entrar no time:
  // repetir quota/bot_add fazia a quota oscilar e kickar bots, e bots
  // antes do jogador lotavam o time dele.
  // Dificuldade antes da quota: os perfis entram já no nível escolhido.
  // botCount 0 (sala só Rodrigo+Maria) = quota 0, nenhum bot entra.
  setTimeout(() => { unlock(); cmd('bot_difficulty ' + difficulty);
    cmd('bot_join_after_player 1'); cmd('bot_quota ' + botCount); }, 20000);
  setTimeout(() => { window.__state = 'bots-running'; }, 90000);
}

// Convidado: conecta no IP falso do anfitrião; se a sala ainda estiver
// carregando o mapa, tenta de novo. Para quando o log confirma a conexão.
function startGuest(xash, team) {
  window.__state = 'guest-connecting';
  const cmd = (c) => { if (DIAG) diag('cmd', c); try { xash.Cmd_ExecuteString(c); } catch (e) { if (DIAG) diag('cmd-erro', c + ' :: ' + e); } };
  const target = HOST_IP.join('.') + ':' + SERVER_PORT;
  const accepted = () => window.__logs.some((l) => /connection accepted|connected to/i.test(l));
  [8000, 20000, 35000, 55000].forEach((t) => setTimeout(() => {
    if (!accepted()) cmd('connect ' + target);
  }, t));
  const join = () => { cmd('jointeam ' + team); cmd('joinclass 5'); };
  [10000, 16000, 24000, 34000, 46000, 60000].forEach((t) => setTimeout(join, t));
  setTimeout(() => { window.__state = accepted() ? 'guest-running' : 'guest-waiting'; }, 70000);
}

async function autotest(xash) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(3000);
  window.__state = 'autotest-map';
  xash.Cmd_ExecuteString('map de_dust2');
  await wait(12000);
  window.__state = 'autotest-bots';
  xash.Cmd_ExecuteString('bot_add');
  await wait(1500);
  xash.Cmd_ExecuteString('bot_add');
  await wait(1500);
  xash.Cmd_ExecuteString('bot_add');
  await wait(6000);
  xash.Cmd_ExecuteString('status');
  await wait(2000);
  window.__state = 'autotest-done';
}

async function boot() {
  if (DIAG) diag('boot', 'comecando');
  if ('serviceWorker' in navigator && !params.get('dev')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  // Rota só de teste local: ?zip=<url> busca o ZIP servido fora do pacote.
  if (params.get('zip')) {
    try {
      setProgress(5, 'Baixando ZIP de teste…');
      const r = await fetch(params.get('zip'));
      if (!r.ok) throw new Error('ZIP de teste: HTTP ' + r.status);
      await start(await r.blob());
    } catch (e) { fail(e); }
    return;
  }
  let stored = null;
  try { stored = await idbGet(); } catch (e) { /* sem IDB: segue pra seleção */ }
  if (stored) { showHome(stored); return; }
  actions.innerHTML = '';
  if (isIOS() && !isStandalone()) {
    msg.textContent = 'Primeiro adiciona esta página à tela de início (Compartilhar → Adicionar à Tela de Início) e abre pelo ícone. ' +
      'É assim que o ZIP do jogo fica guardado no iPhone sem o Safari apagar depois.';
    actions.appendChild(pickLabel('Já adicionei — selecionar o ZIP do jogo'));
  } else {
    msg.textContent = 'Seleciona o ZIP com as pastas valve/ e cstrike/ do seu Counter-Strike. ' +
      'Ele fica guardado só neste aparelho; nas próximas vezes é só tocar em Jogar.';
    actions.appendChild(pickLabel('Selecionar o ZIP do jogo'));
  }
  window.__state = 'ready-pick';
}


// Fundo real do menu original, montado dos tiles TGA do ZIP do jogador em
// tempo de execução — nenhum asset da Valve é publicado no repo.
let __bgLoaded = false;
function decodeTGA(bytes) {
  const type = bytes[2], w = bytes[12] | (bytes[13] << 8), h = bytes[14] | (bytes[15] << 8);
  const bpp = bytes[16], desc = bytes[17];
  if (type !== 2 || (bpp !== 24 && bpp !== 32)) return null;
  const px = bpp / 8, topDown = (desc & 0x20) !== 0;
  const out = new Uint8ClampedArray(w * h * 4);
  let p = 18 + bytes[0];
  for (let y = 0; y < h; y++) {
    const row = topDown ? y : h - 1 - y;
    for (let x = 0; x < w; x++) {
      const i = (row * w + x) * 4;
      out[i] = bytes[p + 2]; out[i + 1] = bytes[p + 1]; out[i + 2] = bytes[p];
      out[i + 3] = px === 4 ? bytes[p + 3] : 255;
      p += px;
    }
  }
  return { w, h, data: out };
}
async function loadMenuBackground(zipBlob) {
  if (__bgLoaded || !zipBlob) return;
  __bgLoaded = true;
  try {
    const tiles = {};
    await new Promise((resolve, reject) => {
      const uz = new Unzip();
      uz.register(UnzipInflate);
      uz.onfile = (file) => {
        const m = file.name.match(/resource\/background\/bg_new-(\d+)\.tga$/);
        if (!m) return;
        const chunks = [];
        file.ondata = (err, data, final) => {
          if (err) return;
          if (data && data.length) chunks.push(data);
          if (final) {
            let total = 0;
            for (const c of chunks) total += c.length;
            const bytes = new Uint8Array(total);
            let off = 0;
            for (const c of chunks) { bytes.set(c, off); off += c.length; }
            tiles[Number(m[1])] = bytes;
          }
        };
        file.start();
      };
      (async () => {
        try {
          const reader = zipBlob.stream().getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            uz.push(value, false);
          }
          uz.push(new Uint8Array(0), true);
          resolve();
        } catch (e) { reject(e); }
      })();
    });
    const keys = Object.keys(tiles).map(Number);
    if (!keys.length) return;
    const cols = 5, rows = Math.ceil((Math.max(...keys) + 1) / cols);
    const cv = document.createElement('canvas');
    cv.width = cols * 256; cv.height = rows * 256;
    const cx = cv.getContext('2d');
    for (const k of keys) {
      const t = decodeTGA(tiles[k]);
      if (!t) continue;
      cx.putImageData(new ImageData(t.data, t.w, t.h), (k % cols) * 256, Math.floor(k / cols) * 256);
    }
    gate.style.backgroundImage = 'url(' + cv.toDataURL('image/jpeg', 0.85) + ')';
    window.__bgTiles = keys.length;
  } catch (e) { /* sem fundo: fica a cor do menu */ }
}

// Fluxo simplificado a pedido do Rodrigo: JOGAR → mapa → bandido ou polícia.
// JOGAR COM A MARIA é o caminho irmão: criar sala com código ou entrar com código.
function showHome(zipBlob) {
  loadMenuBackground(zipBlob);
  actions.innerHTML = '';
  msg.textContent = 'Deita o celular e escolhe:';
  const play = button('Jogar com bots', () => showMaps(zipBlob,
    (map, label) => showTeams(zipBlob, map, label, 'solo'), () => showHome(zipBlob)));
  play.className = 'big';
  actions.appendChild(play);
  const maria = button('Jogar com a Maria', () => showMaria(zipBlob));
  maria.className = 'big2';
  actions.appendChild(maria);
  actions.appendChild(pickLabel('Trocar o ZIP do jogo', true));
  window.__state = 'ready-stored';
}
function showMaps(zipBlob, onPick, onBack) {
  actions.innerHTML = '';
  msg.textContent = 'Escolhe a tela:';
  const panel = document.createElement('div');
  panel.className = 'panel';
  const title = document.createElement('h2');
  title.textContent = 'Criar partida — escolhe o mapa';
  panel.appendChild(title);
  const grid = document.createElement('div');
  grid.className = 'maps';
  for (const [id, label] of MAPS) {
    grid.appendChild(button(label, () => onPick(id, label)));
  }
  panel.appendChild(grid);
  actions.appendChild(panel);
  const back = button('Voltar', onBack);
  back.className = 'back';
  actions.appendChild(back);
  window.__state = 'ready-maps';
}
function showTeams(zipBlob, map, label, mode) {
  actions.innerHTML = '';
  msg.textContent = label + ' — você vai de quê?';
  const row = document.createElement('div');
  row.className = 'teams';
  const pick = (team) => {
    if (mode === 'host') createRoom(zipBlob, map, label, team);
    else start(zipBlob, { map, team, difficulty: botDifficulty() }).catch(fail);
  };
  const t = button('BANDIDO', () => pick(1));
  t.className = 'team';
  const ct = button('POLÍCIA', () => pick(2));
  ct.className = 'team ct';
  row.appendChild(t); row.appendChild(ct);
  actions.appendChild(row);
  // Dificuldade dos bots (solo e sala; some se a sala é só os dois).
  if (mode !== 'host' || mariaBotsOn()) {
    actions.appendChild(toggleItem('Dificuldade dos bots',
      () => DIFF_LABELS[botDifficulty()],
      () => setBotDifficulty((botDifficulty() + 1) % 3)));
  }
  const back = button('Voltar', () => showMaps(zipBlob,
    (m, l) => showTeams(zipBlob, m, l, mode),
    mode === 'host' ? () => showMaria(zipBlob) : () => showHome(zipBlob)));
  back.className = 'back';
  actions.appendChild(back);
  window.__state = 'ready-team';
}

// Preferências lembradas no aparelho: bots na sala com a Maria (ligado por
// padrão; desligado = só os dois, 1x1) e dificuldade dos bots (fácil por
// padrão — no normal o Rodrigo morreu 3x sem nem andar).
const BOTS_KEY = 'cs16-maria-bots', DIFF_KEY = 'cs16-bot-difficulty';
const DIFF_LABELS = ['FÁCIL', 'NORMAL', 'DIFÍCIL'];
function mariaBotsOn() {
  try { return localStorage.getItem(BOTS_KEY) !== '0'; } catch (e) { return true; }
}
function setMariaBots(on) {
  try { localStorage.setItem(BOTS_KEY, on ? '1' : '0'); } catch (e) {}
  window.__mariaBots = on;
}
function botDifficulty() {
  try {
    const v = Number(localStorage.getItem(DIFF_KEY));
    return v === 1 || v === 2 ? v : 0;
  } catch (e) { return 0; }
}
function setBotDifficulty(v) {
  try { localStorage.setItem(DIFF_KEY, String(v)); } catch (e) {}
  window.__botDifficulty = v;
}
window.__mariaBots = mariaBotsOn();
window.__botDifficulty = botDifficulty();
// Item de menu estilo original que alterna o valor ao tocar.
function toggleItem(label, valueText, onToggle) {
  const b = document.createElement('button');
  b.className = 'toggle';
  const render = () => { b.innerHTML = label + ': <span>' + valueText() + '</span>'; };
  b.addEventListener('click', () => { onToggle(); render(); });
  render();
  return b;
}

// --- Sala com a Maria (PeerJS cloud só pra sinalização; o jogo é direto) ---
const ROOM_PREFIX = 'cs16rm-';
function roomCode() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 5; i++) c += abc[Math.floor(Math.random() * abc.length)];
  return c;
}
function peerUnavailable(zipBlob) {
  actions.innerHTML = '';
  msg.textContent = 'Não consegui falar com o serviço que junta os dois celulares. ' +
    'Confere a internet e tenta de novo — o modo sozinho com bots continua funcionando.';
  const back = button('Voltar', () => showMaria(zipBlob));
  back.className = 'back';
  actions.appendChild(back);
  window.__state = 'peer-unavailable';
}
function showMaria(zipBlob) {
  actions.innerHTML = '';
  const refreshMsg = () => {
    msg.textContent = 'Um cria a sala e passa o código, o outro entra com o código. ' +
      (mariaBotsOn()
        ? 'Os bots completam o 5x5.'
        : 'Sem bots: só vocês dois, 1x1.') +
      ' Os dois precisam do ZIP guardado no aparelho.';
  };
  refreshMsg();
  const create = button('Criar sala', () => showMaps(zipBlob,
    (map, label) => showTeams(zipBlob, map, label, 'host'), () => showMaria(zipBlob)));
  create.className = 'big2';
  actions.appendChild(create);
  actions.appendChild(toggleItem('Bots na sala',
    () => mariaBotsOn() ? 'LIGADO' : 'DESLIGADO',
    () => { setMariaBots(!mariaBotsOn()); refreshMsg(); }));
  const join = button('Entrar com código', () => showJoin(zipBlob));
  join.className = 'big2';
  actions.appendChild(join);
  const back = button('Voltar', () => showHome(zipBlob));
  back.className = 'back';
  actions.appendChild(back);
  window.__state = 'ready-maria';
}
function createRoom(zipBlob, map, label, team, attempt) {
  attempt = attempt || 0;
  if (typeof Peer === 'undefined') { peerUnavailable(zipBlob); return; }
  const code = roomCode();
  const botsOn = mariaBotsOn();
  actions.innerHTML = '';
  msg.textContent = 'Passa esse código pra Maria e espera ela entrar. ' +
    (botsOn
      ? 'Vocês vão jogar ' + label + ' com bots ' + DIFF_LABELS[botDifficulty()].toLowerCase() + 's completando o time.'
      : 'Vocês vão jogar ' + label + ' só os dois, sem bots.');
  const codeEl = document.createElement('div');
  codeEl.className = 'roomcode';
  codeEl.textContent = code;
  actions.appendChild(codeEl);
  setProgress(null, 'Criando a sala…');
  const cancel = button('Cancelar', () => { try { peer.destroy(); } catch (e) {} showMaria(zipBlob); });
  cancel.className = 'back';
  actions.appendChild(cancel);
  window.__state = 'room-waiting';
  window.__roomCode = code;
  const peer = new Peer(ROOM_PREFIX + code.toLowerCase(), { debug: 0 });
  window.__peer = peer;
  peer.on('open', () => setProgress(null, 'Sala aberta — esperando a Maria entrar com o código ' + code + '…'));
  peer.on('connection', (conn) => {
    setProgress(null, 'A Maria entrou! Abrindo a partida…');
    conn.on('open', () => {
      window.__state = 'room-host-start';
      start(zipBlob, { map, team, mode: 'host', conn,
        bots: botsOn ? 8 : 0, difficulty: botDifficulty() }).catch(fail);
    });
    conn.on('error', () => peerUnavailable(zipBlob));
  });
  peer.on('error', (e) => {
    if (e && e.type === 'unavailable-id' && attempt < 5) {
      try { peer.destroy(); } catch (err) {}
      createRoom(zipBlob, map, label, team, attempt + 1);
    } else if (window.__state === 'room-waiting') {
      peerUnavailable(zipBlob);
    }
  });
}
function showJoin(zipBlob) {
  actions.innerHTML = '';
  msg.textContent = 'Digita o código da sala e escolhe seu time:';
  const input = document.createElement('input');
  input.className = 'codeinput';
  input.placeholder = 'CÓDIGO';
  input.maxLength = 8;
  input.autocomplete = 'off';
  input.autocapitalize = 'characters';
  input.addEventListener('input', () => { input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  actions.appendChild(input);
  const row = document.createElement('div');
  row.className = 'teams';
  const t = button('BANDIDO', () => joinRoom(zipBlob, input.value.trim(), 1));
  t.className = 'team';
  const ct = button('POLÍCIA', () => joinRoom(zipBlob, input.value.trim(), 2));
  ct.className = 'team ct';
  row.appendChild(t); row.appendChild(ct);
  actions.appendChild(row);
  const back = button('Voltar', () => showMaria(zipBlob));
  back.className = 'back';
  actions.appendChild(back);
  window.__state = 'ready-join';
}
function joinRoom(zipBlob, code, team) {
  if (!code || code.length < 4) {
    msg.textContent = 'Digita o código da sala primeiro — são 5 letras/números que aparecem no celular de quem criou.';
    return;
  }
  if (typeof Peer === 'undefined') { peerUnavailable(zipBlob); return; }
  actions.innerHTML = '';
  msg.textContent = 'Entrando na sala ' + code + '…';
  setProgress(null, 'Procurando a sala…');
  window.__state = 'room-joining';
  const peer = new Peer({ debug: 0 });
  window.__peer = peer;
  let settled = false;
  const giveUp = (text) => {
    if (settled) return;
    settled = true;
    try { peer.destroy(); } catch (e) {}
    actions.innerHTML = '';
    msg.textContent = text;
    setProgress(null, '');
    const retry = button('Tentar de novo', () => showJoin(zipBlob));
    retry.className = 'big2';
    actions.appendChild(retry);
    const back = button('Voltar', () => showMaria(zipBlob));
    back.className = 'back';
    actions.appendChild(back);
    window.__state = 'room-join-failed';
  };
  const timer = setTimeout(() => giveUp(
    'Não achei essa sala. Confere o código, vê se quem criou ainda tá na tela esperando ' +
    'e se os dois estão com internet. No mesmo Wi-Fi costuma funcionar melhor.'), 30000);
  peer.on('open', () => {
    const conn = peer.connect(ROOM_PREFIX + code.toLowerCase(),
      { reliable: false, serialization: 'binary' });
    conn.on('open', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      msg.textContent = 'Entrou! Abrindo a partida…';
      window.__state = 'room-guest-start';
      start(zipBlob, { team, mode: 'guest', conn }).catch(fail);
    });
    conn.on('error', () => { clearTimeout(timer); giveUp('A conexão com a sala falhou. Tenta de novo, de preferência no mesmo Wi-Fi.'); });
  });
  peer.on('error', (e) => {
    clearTimeout(timer);
    if (e && e.type === 'peer-unavailable') {
      giveUp('Não achei essa sala. Confere o código e vê se quem criou ainda tá esperando na tela do código.');
    } else {
      giveUp('Não consegui falar com o serviço que junta os dois celulares. Confere a internet e tenta de novo.');
    }
  });
}

if (params.get('dev')) window.__cs = { start, wireNet };
boot().catch(fail);
