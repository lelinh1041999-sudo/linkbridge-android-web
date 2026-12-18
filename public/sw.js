const CACHE_NAME = 'linhbridge-v117';
const PRECACHE = [
  './',
  './index.html',
  './css/styles.css',
  './css/macos-desktop.css',
  './js/app.js',
  './js/macos-desktop.js',
  './js/scrcpy-client.js',
  './js/keymap.js',
  './js/audio-worklet.js',
  './js/webusb-driver.js',
  './bin/imgclip.dex',
  './bin/appmeta.dex',
  './manifest.webmanifest',
  './icons/favicon-32.png',
  './icons/icon-64.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never intercept Bridge API calls or external origins
  if (url.origin !== self.location.origin || url.pathname.includes('/api/')) return;

  // Network-first with no-store so fresh deployments show up immediately
  event.respondWith(
    fetch(req, { cache: 'no-store' })
      .then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
