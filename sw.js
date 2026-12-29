// 問題や画面を更新したら VERSION を変える
const VERSION = 'fp2-2026-12-29-4';
const FILES = ['./', './index.html', './app.js', './questions.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'}))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('fp2-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// 端末内を優先するので、電波が弱くても待たされない
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.match(e.request, {ignoreSearch: true}).then(r => r || fetch(e.request)));
});
