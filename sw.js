/* Offline app shell. Change VERSION whenever any file changes. */
const VERSION = 'v2';
const PREFIX = 'musichouse-' , CACHE = PREFIX + VERSION;
const FILES = ['./', './index.html', './styles.css', './icons.js', './db.js', './app.js', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './maskable-192.png', './maskable-512.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || !r.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(CACHE).then(async c =>
    (await c.match(r, { ignoreSearch: true })) ||
    (r.mode === 'navigate' && await c.match('./index.html')) ||
    fetch(r)));
});
