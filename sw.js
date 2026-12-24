// Ouvre l'appli sans réseau. Toujours la dernière version quand il y a du réseau.
var C = 'mes-depenses-1', F = ['./', 'index.html', 'engine.js', 'local.js', 'extras.js', 'app.js', 'manifest.webmanifest', 'nunito-600.woff2', 'nunito-800.woff2', 'nunito-900.woff2', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(C).then(function (c) { return c.addAll(F); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (k) { return Promise.all(k.filter(function (x) { return x.indexOf('mes-depenses-') === 0 && x !== C; }).map(function (x) { return caches.delete(x); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(function (r) { if (r.ok) { var k = r.clone(); caches.open(C).then(function (c) { c.put(e.request, k); }); } return r; }).catch(function () { return caches.match(e.request, { ignoreSearch: true }).then(function (r) { return r || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()); }); }));
});
