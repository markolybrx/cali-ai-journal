const CACHE_NAME = 'cali-pwa-v1.7.7';
const CORE_ASSETS = ['./', './index.html', './cali.css', './voiceprint.js', './vault.js', './link.js', './brain.js', './core-gl.js', './ppg.js', './vendor/maplibre-gl.css', './vendor/maplibre-gl-csp.js', './vendor/maplibre-gl-csp-worker.js', './livemap.js', './app.js', './pcm-worklet.js', './manifest.webmanifest', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(CORE_ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res && res.status === 200) { const cp = res.clone(); caches.open(CACHE_NAME).then((c) => c.put(e.request, cp)).catch(() => {}); }
      return res;
    }).catch(() => caches.match(e.request).then((h) => h || caches.match('./index.html')))
  );
});
