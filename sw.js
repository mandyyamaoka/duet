// 有網路時用最新檔案，沒網路時用存好的檔案。Firebase 的資料由 Firebase 自己處理離線。
// 同一個 github.io 網域下可能有其他 App，所以只清掉自己的舊快取。
const PREFIX = 'futari-week-';
const CACHE = PREFIX + 'v1';
const cacheable = (url) =>
  url.href.startsWith(self.registration.scope) || url.href.startsWith('https://www.gstatic.com/firebasejs/');

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
);
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !cacheable(new URL(e.request.url))) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
        }
        return res;
      })
      .catch(async () => {
        const c = await caches.open(CACHE);
        const hit = await c.match(e.request, { ignoreSearch: true });
        if (hit) return hit;
        return (e.request.mode === 'navigate' && (await c.match(self.registration.scope))) || Response.error();
      })
  );
});
