// Cache só da casca + engine. O ZIP do jogo nunca passa por aqui:
// ele fica no IndexedDB, selecionado pelo jogador neste aparelho.
const CACHE = 'cs16-iphone-v7-diag';
const CORE = [
  './', 'index.html', 'main.js', 'peer.js', 'touch.cfg', 'manifest.webmanifest',
  'icon-512.png.b64', 'icon-180.png.b64', 'engine/fflate.js',
  'engine/xash3d-fwgs/index.js', 'engine/xash3d-fwgs/xash3d.js',
  'engine/xash3d-fwgs/constants.js', 'engine/xash3d-fwgs/generated/xash.js',
  'engine/xash3d-fwgs/net/index.js', 'engine/xash3d-fwgs/net/net.js',
  'engine/xash3d-fwgs/net/emNet.js', 'engine/xash3d-fwgs/utils/index.js',
  'engine/xash3d-fwgs/utils/queue.js', 'engine/xash3d-fwgs/utils/rb.js',
  'engine/xash3d-fwgs/xash.wasm.b64.0', 'engine/xash3d-fwgs/xash.wasm.b64.1',
  'engine/xash3d-fwgs/xash.wasm.b64.2', 'engine/xash3d-fwgs/filesystem_stdio.wasm.b64',
  'engine/xash3d-fwgs/libref_webgl2.wasm.b64', 'engine/xash3d-fwgs/libref_soft.wasm.b64',
  'engine/xash3d-fwgs/libmenu.wasm.b64', 'engine/xash3d-fwgs/valve/extras.pk3.b64',
  'engine/cs16-client/menu_emscripten_wasm32.wasm.b64',
  'engine/cs16-client/client_emscripten_wasm32.wasm.b64',
  'engine/cs16-client/cs_emscripten_wasm32.wasm.b64',
  'engine/cs16-client/yapb_emscripten_wasm32.wasm.b64',
  'engine/cs16-client/touch-extras.pk3.b64',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) =>
    Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true })
    .then((hit) => hit || fetch(e.request)));
});
