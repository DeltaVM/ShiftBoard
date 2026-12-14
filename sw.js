// ShiftBoard service worker: offline app shell.
// Network first for everything (so an update never mixes old and new files), cache as offline fallback.
const CACHE = 'shiftboard-v5';
const ASSETS = ['./', './index.html', './css/style.css?v=5', './js/app.js?v=5', './js/store.js?v=5', './js/util.js?v=5', './js/ics.js?v=5', './js/csv.js?v=5', './js/i18n.js?v=5', './js/pdf.js?v=5', './js/editor.js?v=5', './js/hours.js?v=5', './js/vendor/jspdf.es.min.js?v=5',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png'];
// cache: 'reload' bypasses the browser HTTP cache, so the new cache never stores stale files from the old version
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const timeout = (p, ms) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout')), ms); p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); }); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  const nav = req.mode === 'navigate';
  e.respondWith(timeout(fetch(req, { cache: 'no-cache' }), 6000).then(res => {
    if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(nav ? './index.html' : req, copy)); }
    return res;
  }).catch(async () => (await caches.match(req)) || (await caches.match(req, { ignoreSearch: true })) || (nav ? (await caches.match('./index.html')) || caches.match('./') : Response.error())));
});
