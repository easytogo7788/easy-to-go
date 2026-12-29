const CACHE_VERSION = 'etg-v386';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './style.css',
  './mobile.css',
  './site-config.js',
  './trip-utils.js',
  './travel-tools.js',
  './itinerary-card.js',
  './app.js',
  './cities.json',
  './halfday-routes.json',
  './homepage-p0-pack.json',
  './exchange-rates.json',
  './popular-hotels.json',
  './pretrip-check.json',
  './shopping-mustbuys.json',
  './assets/logo-192.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(cache => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isAssetImage = url.pathname.includes('/assets/') && /\.(webp|png|jpe?g|svg)$/i.test(url.pathname);
  if (isAssetImage) {
    event.respondWith(
      caches.match(req).then(cached => cached || fetch(req).then(resp => {
        if (resp && resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE_VERSION).then(cache => cache.put(req, copy)).catch(() => {});
        }
        return resp;
      }))
    );
    return;
  }

  event.respondWith(
    fetch(req).then(resp => {
      if (resp && resp.ok) {
        const copy = resp.clone();
        caches.open(CACHE_VERSION).then(cache => cache.put(req, copy)).catch(() => {});
      }
      return resp;
    }).catch(() => caches.match(req).then(cached => cached || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)))
  );
});
