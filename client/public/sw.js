// SIPAL AirNav — Service Worker (Update-Safe PWA)
// - /api/* dan /uploads/* SELALU langsung ke server (tidak pernah di-cache agar data real-time & auto-update aman)
// - Aset /assets/* (Vite content-hashed) menggunakan Cache-First untuk loading super cepat
// - Navigasi halaman HTML menggunakan Network-First dengan fallback offline ramah

const CACHE_NAME = 'sipal-airnav-static-v1';
const CORE_ASSETS = [
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/icon.svg',
  '/apple-touch-icon.png',
];

const OFFLINE_HTML = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>SIPAL AirNav — Sedang Offline</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0B2545;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;padding:24px}
    .card{max-width:420px;background:#134074;border:1px solid rgba(125,211,252,.25);border-radius:18px;padding:28px;text-align:center;box-shadow:0 20px 45px rgba(0,0,0,.35)}
    h1{margin:0 0 8px;font-size:20px}
    p{margin:0 0 20px;font-size:13px;line-height:1.6;color:#cbd5e1}
    button{background:#38bdf8;color:#0B2545;border:0;border-radius:12px;padding:10px 20px;font-weight:700;font-size:13px;cursor:pointer}
  </style>
</head>
<body>
  <div class="card">
    <h1>Koneksi ke Server Terputus</h1>
    <p>SIPAL AirNav membutuhkan koneksi jaringan lokal / VPN / internet untuk menyinkronkan data peralatan CNS-ATM secara real-time.</p>
    <button onclick="location.reload()">Coba Muat Ulang</button>
  </div>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {})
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
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // NEVER cache API calls, uploaded files, or service worker itself
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/uploads/') ||
    url.pathname === '/sw.js'
  ) {
    return;
  }

  // HTML Navigation: Network-First (always fresh after app update), fallback to cache / offline page
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put('/', copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match('/');
          if (cached) return cached;
          return new Response(OFFLINE_HTML, {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        })
    );
    return;
  }

  // Vite hashed assets (/assets/*) and icons: Cache-First for instant load
  if (url.pathname.startsWith('/assets/') || CORE_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(request, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
  }
});
