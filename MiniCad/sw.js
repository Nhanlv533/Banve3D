// sw.js — Service Worker nhẹ cho MiniCAD PWA
// Chiến lược: Cache-First cho file nặng ít đổi (.wasm, three.module.min.js), Network-First cho HTML/JS/CSS để luôn nhận bản mới nhất từ GitHub Pages.
const CACHE_NAME = 'minicad-pwa-v12';
const STATIC_HEAVY = [
  './vendor/three.module.min.js',
  './vendor/manifold/manifold.js',
  './vendor/manifold/manifold.wasm',
  './icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_HEAVY)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isHeavyVendor = url.pathname.endsWith('.wasm') || url.pathname.includes('/vendor/');
  if (isHeavyVendor) {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      }))
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
