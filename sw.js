// 楊梅高中行事曆 Service Worker
// 策略：
// - App 外殼（index.html、manifest、圖示）：安裝時預先快取，離線也能開啟
// - data/events.json：網路優先（拿到最新同步資料），離線時用上次快取
// - 其他同源檔案：快取優先，背景更新（stale-while-revalidate）
// 修改前端程式後，請把 CACHE_VERSION 加 1，舊快取會自動清除。
const CACHE_VERSION = 'v1';
const CACHE_NAME = `ymhs-calendar-${CACHE_VERSION}`;

const APP_SHELL = [
  './',
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // 外部連結不攔截

  // 日曆資料：網路優先，失敗用快取
  if (url.pathname.endsWith('/data/events.json')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // 頁面導覽：網路優先，離線顯示快取首頁或離線頁
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached = await caches.match('./index.html');
        return cached || caches.match('./offline.html');
      })
    );
    return;
  }

  // 其他同源資源：快取優先，背景更新
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
