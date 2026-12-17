// Service worker do Rumo: guarda os ficheiros da app para funcionar offline.
// Só mexe na cache de ficheiros. Nunca toca nos dados (IndexedDB).
importScripts('version.js');

const CACHE = 'rumo-' + self.RUMO_VERSION;
const ASSETS = [
  './', 'index.html', 'version.js', 'config.js', 'manifest.webmanifest',
  'css/app.css', 'js/app.js', 'js/db.js', 'js/schedule.js', 'js/util.js', 'js/icons.js', 'js/treino.js', 'js/levels.js', 'js/chart.js', 'js/anim.js', 'js/rail.js', 'js/google.js', 'js/poker.js', 'js/pessoas.js', 'js/horario.js', 'vendor/xlsx.mini.min.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' para não apanhar ficheiros antigos da cache HTTP do GitHub Pages
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))));
  // Não faz skipWaiting sozinho: a app mostra "Nova versão" e o Gonçalo decide quando atualizar.
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('rumo-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;          // Google, etc.: sempre rede
  if (url.pathname.endsWith('.json')) return;          // ficheiros de dados nunca vão para a cache
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      return (await cache.match('index.html')) || fetch(req);
    }
    return (await cache.match(req, { ignoreSearch: true })) || fetch(req);
  })());
});
