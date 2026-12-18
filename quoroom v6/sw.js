// QuoRoom service worker: lets the app install and open offline.
// Network first (so edits show straight away while developing), cache as fallback.
const CACHE = 'quoroom-v9';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './css/base.css', './css/student.css',
  './js/student/app.js', './js/core/html.js', './js/core/rules.js', './js/core/questions.js', './js/core/marking.js', './js/core/medals.js', './js/core/planner.js', './js/student/offline.js',
  './js/config.js', './js/services/backend.js', './js/services/local.js', './js/services/supabase.js', './js/services/seed.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon.svg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isStatic = /fonts\.(googleapis|gstatic)\.com$|^cdn\.jsdelivr\.net$/.test(url.hostname);
  if (url.origin !== location.origin && !isStatic) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)))
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => (list[0] ? list[0].focus() : self.clients.openWindow('./'))));
});
