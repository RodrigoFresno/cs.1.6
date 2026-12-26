import { Xash3D } from 'xash3d-fwgs';
import { unzipSync } from 'fflate';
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

function setProgress(pct, text) {
  bar.style.display = pct == null ? 'none' : 'block';
  if (pct != null) barFill.style.width = Math.round(pct) + '%';
  if (text) status.textContent = text;
}
function logLine(s) {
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
      showMaps(f);
    } catch (e) { fail(e); }
  });
  l.appendChild(input);
  return l;
}

function fail(e) {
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
async function start(zipBlob, opts) {
  opts = opts || {};
  const map = opts.map || params.get('map') || 'de_dust2';
  const team = opts.team || (params.get('team') ? Number(params.get('team')) : 1);
  window.__state = 'loading';
  actions.innerHTML = '';
  msg.textContent = 'Abrindo o Counter-Strike…';
  setProgress(10, 'Lendo o ZIP do jogo…');
  const buf = new Uint8Array(await zipBlob.arrayBuffer());
  const files = unzipSync(buf);
  const names = Object.keys(files).filter((n) => !n.endsWith('/'));
  if (!names.some((n) => n.startsWith('cstrike/')) || !names.some((n) => n.startsWith('valve/'))) {
    throw new Error('Esse ZIP não tem as pastas valve/ e cstrike/ na raiz.');
  }
  setProgress(30, 'Ligando a engine…');
  const canvas = $('#canvas');
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const xash = new Xash3D({
    canvas,
    arguments: ['-windowed', '+hud_scale', '2.5', '-game', 'cstrike', '+_vgui_menus', '0',
      '+touch_config_file', 'touch_profiles/rodrigo.cfg',
      '+maxplayers', '10', '+map', map,
      // Tudo liberado: grana máxima, compra o round todo, sem travas.
      '+mp_startmoney', '16000', '+mp_buytime', '60', '+mp_freezetime', '0',
      '+mp_autoteambalance', '0', '+mp_limitteams', '0', '+mp_timelimit', '0',
      '+mp_maxrounds', '0', '+mp_friendlyfire', '0', '+mp_roundtime', '9'],
    libraries: LIB,
    filesMap: { ...FILES_MAP },
    dynamicLibraries: [
      'filesystem_stdio.wasm', 'libref_webgl2.wasm',
      'cl_dlls/client_emscripten_wasm32.wasm', 'cl_dlls/menu_emscripten_wasm32.wasm',
      'dlls/cs_emscripten_wasm32.wasm', 'dlls/mp_emscripten_wasm32.wasm',
      'dlls/yapb_emscripten_wasm32.wasm',
    ],
    module: {
      print: logLine,
      printErr: logLine,
    },
  });
  window.__xash = xash;
  window.__cmd = (c) => xash.Cmd_ExecuteString(c);
  await xash.init();
  const FS = xash.em.FS;
  const BASE = '/rodir/';
  FS.mkdirTree(BASE);
  let done = 0;
  for (const name of names) {
    const path = BASE + name;
    const dir = path.slice(0, path.lastIndexOf('/'));
    FS.mkdirTree(dir);
    FS.writeFile(path, files[name]);
    done++;
    if (done % 400 === 0) {
      setProgress(30 + 55 * done / names.length, `Carregando arquivos… ${Math.round(100 * done / names.length)}%`);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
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
  xash.main();
  setTimeout(() => {
    xash.Cmd_ExecuteString('touch_enable 1');
    startBotsMatch(xash, team);
    if (params.get('autotest')) autotest(xash);
  }, 1500);
}

// O diálogo "Create Server" do menu não abre neste build WASM (provado
// localmente com mouse e toque): a casca cria a partida direto.
function startBotsMatch(xash, team) {
  window.__state = 'bots-loading';
  const cmd = (c) => { try { xash.Cmd_ExecuteString(c); } catch (e) { /* engine ainda subindo */ } };
  const unlock = () => {
    cmd('mp_startmoney 16000'); cmd('mp_buytime 60'); cmd('mp_freezetime 0');
    cmd('mp_autoteambalance 0'); cmd('mp_limitteams 0'); cmd('mp_timelimit 0');
    cmd('mp_maxrounds 0'); cmd('mp_friendlyfire 0'); cmd('mp_roundtime 9');
    cmd('yb_quota 9'); cmd('bot_quota 9');
  };
  unlock();
  // Entra no time escolhido sozinho (1 = bandido/terrorista, 2 = polícia/CT),
  // personagem aleatório (joinclass 5). Repetir nos primeiros segundos cobre
  // o tempo de carregar o mapa; depois para pra não trocar de time no meio.
  const join = () => { cmd('jointeam ' + team); cmd('joinclass 5'); };
  [6000, 10000, 14000, 18000, 24000].forEach((t) => setTimeout(join, t));
  // Bots completam o 5x5, entrando aos poucos.
  for (let i = 0; i < 9; i++) {
    setTimeout(() => { unlock(); cmd('yb add'); cmd('bot_add'); }, 12000 + i * 4000);
  }
  setTimeout(() => { window.__state = 'bots-running'; }, 60000);
}

async function autotest(xash) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(3000);
  window.__state = 'autotest-map';
  xash.Cmd_ExecuteString('map de_dust2');
  await wait(12000);
  window.__state = 'autotest-bots';
  xash.Cmd_ExecuteString('yb add');
  await wait(1500);
  xash.Cmd_ExecuteString('yb add');
  await wait(1500);
  xash.Cmd_ExecuteString('yb add');
  await wait(6000);
  xash.Cmd_ExecuteString('status');
  await wait(2000);
  window.__state = 'autotest-done';
}

async function boot() {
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

// Fluxo simplificado a pedido do Rodrigo: JOGAR → mapa → bandido ou polícia.
function showHome(zipBlob) {
  actions.innerHTML = '';
  msg.textContent = 'Deita o celular e toca em Jogar.';
  const play = button('JOGAR', () => showMaps(zipBlob));
  play.className = 'big';
  actions.appendChild(play);
  actions.appendChild(pickLabel('Trocar o ZIP do jogo', true));
  window.__state = 'ready-stored';
}
function showMaps(zipBlob) {
  actions.innerHTML = '';
  msg.textContent = 'Escolhe a tela:';
  const grid = document.createElement('div');
  grid.className = 'maps';
  for (const [id, label] of MAPS) {
    grid.appendChild(button(label, () => showTeams(zipBlob, id, label)));
  }
  actions.appendChild(grid);
  const back = button('Voltar', () => showHome(zipBlob));
  back.className = 'back';
  actions.appendChild(back);
  window.__state = 'ready-maps';
}
function showTeams(zipBlob, map, label) {
  actions.innerHTML = '';
  msg.textContent = label + ' — você vai de quê?';
  const row = document.createElement('div');
  row.className = 'teams';
  const t = button('BANDIDO', () => start(zipBlob, { map, team: 1 }).catch(fail));
  t.className = 'team';
  const ct = button('POLÍCIA', () => start(zipBlob, { map, team: 2 }).catch(fail));
  ct.className = 'team ct';
  row.appendChild(t); row.appendChild(ct);
  actions.appendChild(row);
  const back = button('Voltar', () => showMaps(zipBlob));
  back.className = 'back';
  actions.appendChild(back);
  window.__state = 'ready-team';
}

boot().catch(fail);
