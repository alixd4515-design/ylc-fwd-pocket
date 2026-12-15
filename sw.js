// YLC FWD Pocket service worker: the app and agenda work without signal; alerts always go to the network.
const V = 'ylc-pocket-v10';
const CORE = ['/', '/index.html', '/data.js', '/fb.js', '/firebase-config.js', '/vendor/firebase.js', '/cover.webp', '/manifest.json', '/icon-192.png', '/icon-512.png', '/favicon.png'];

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
  const fresh = req.mode === 'navigate' || (url.origin === location.origin && ['/', '/index.html', '/data.js', '/fb.js', '/firebase-config.js'].includes(url.pathname));
  if (fresh) {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(V).then(c => c.put(req.mode === 'navigate' ? '/' : req, copy)); return r; })
      .catch(() => caches.match(req.mode === 'navigate' ? '/' : req, { ignoreSearch: true })));
    return;
  }
  if (/googleapis\.com$|firebaseio\.com$/.test(url.hostname) && !/fonts\./.test(url.hostname)) return;
  const cacheable = url.origin === location.origin || /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!cacheable) return;
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(V).then(c => c.put(req, copy)); }
    return r;
  })));
});

// Alerts when the app is closed
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: e.data && e.data.text() }; }
  if (d.data) d = d.data; // Firebase Cloud Messaging wraps the fields in data
  const buzz = d.type === 'buzz';
  e.waitUntil(self.registration.showNotification((buzz ? 'Buzz: ' : '') + (d.title || 'YLC FWD Pocket'), {
    body: d.body || d.label || '', tag: d.id || 'ylc', icon: '/icon-192.png', badge: '/favicon.png',
    requireInteraction: buzz || d.type === 'meeting', renotify: true, vibrate: buzz ? [400, 150, 400, 150, 600] : [200],
    data: { url: '/#alerts' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => new URL(x.url).origin === location.origin);
    if (c) { c.navigate('/#alerts').catch(() => {}); return c.focus(); }
    return self.clients.openWindow('/#alerts');
  }));
});
