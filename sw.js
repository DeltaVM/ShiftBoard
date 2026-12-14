// ShiftBoard service worker: offline app shell.
// Pages: network first, cache fallback. Assets: cache first, refreshed in the background.
const CACHE = 'shiftboard-v5';
const ASSETS = ['./', './index.html', './css/style.css', './js/app.js', './js/store.js', './js/util.js', './js/ics.js', './js/csv.js', './js/i18n.js', './js/pdf.js', './js/editor.js', './js/hours.js', './js/vendor/jspdf.es.min.js',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(res => { if (res.ok) caches.open(CACHE).then(c => c.put('./index.html', res.clone())); return res; })
      .catch(async () => (await caches.match(req, { ignoreSearch: true })) || (await caches.match('./index.html')) || caches.match('./')));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(cached => {
    const network = fetch(req).then(res => { if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); } return res; });
    if (cached) { e.waitUntil(network.catch(() => {})); return cached; }
    return network;
  }));
});
