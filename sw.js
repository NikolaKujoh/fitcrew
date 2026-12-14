// Stale-while-revalidate for the app's own files: opens offline, picks up new code on next launch.
const C = 'fitcrew-v1';
const FILES = ['./', 'index.html', 'app.js', 'logic.js', 'manifest.webmanifest', 'icon.png'];

self.oninstall = e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
self.onactivate = e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim()));

self.onfetch = e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // PubMed etc. go straight to network
  const key = u.origin + u.pathname;
  const net = fetch(e.request).then(r => { if (r.ok) caches.open(C).then(c => c.put(key, r.clone())); return r; });
  e.waitUntil(net.catch(() => {}));
  e.respondWith(caches.match(key).then(hit => hit || net));
};
