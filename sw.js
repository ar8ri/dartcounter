// Service Worker: App-Shell offline verfügbar machen (Cache-First, versioniert)
const VERSION = 'dartcaller-v1.1.1';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/parser.js', 'js/speech.js', 'js/caller.js', 'js/db.js', 'js/x01.js', 'js/checkout.js', 'js/stats.js',
  'js/soundpack.js', 'js/sanitize.js', 'js/modes/trainings.js', 'js/ui/board.js', 'js/ui/charts.js',
  'fonts/barlow-400.woff2', 'fonts/barlow-600.woff2', 'fonts/barlowcond-500.woff2', 'fonts/barlowcond-700.woff2', 'fonts/barlowcond-800.woff2',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-512-maskable.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match('index.html')))
  );
});
