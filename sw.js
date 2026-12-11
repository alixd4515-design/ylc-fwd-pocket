// YLC FWD Pocket service worker: the app and agenda work without signal; alerts always go to the network.
const V = 'ylc-pocket-v4';
const CORE = ['/', '/index.html', '/data.js', '/cover.webp', '/manifest.json', '/icon-192.png', '/icon-512.png', '/favicon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) return; // live alerts: network only
  const fresh = req.mode === 'navigate' || (url.origin === location.origin && ['/', '/index.html', '/data.js'].includes(url.pathname));
  if (fresh) {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(V).then(c => c.put(req.mode === 'navigate' ? '/' : req, copy)); return r; })
      .catch(() => caches.match(req.mode === 'navigate' ? '/' : req, { ignoreSearch: true })));
    return;
  }
  const cacheable = url.origin === location.origin || /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!cacheable) return;
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(V).then(c => c.put(req, copy)); }
    return r;
  })));
});
