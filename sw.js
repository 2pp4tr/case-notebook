/* 사건 수첩 · 서비스 워커 — 정적 파일을 캐시해 앱처럼 빠르게 엽니다. */
var CACHE = 'casebook-v6';
var ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './config.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-192.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-64.png'
];

// 설치할 때는 브라우저 HTTP 캐시를 건너뛰고 새 파일을 받아 둔다.
function precache(cache) {
  return Promise.all(ASSETS.map(function (url) {
    return fetch(new Request(url, { cache: 'reload' })).then(function (res) {
      if (res && res.status === 200) return cache.put(url, res);
    }).catch(function () {});
  }));
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(precache).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;          // Supabase/CDN은 그대로 통과
  if (/\/config\.js$/.test(url.pathname)) {                 // 설정은 항상 최신을 먼저
    event.respondWith(fetch(req).catch(function () { return caches.match(req); }));
    return;
  }
  if (req.mode === 'navigate') {                            // 페이지는 네트워크 우선
    event.respondWith(
      fetch(req).catch(function () {
        return caches.match('./index.html').then(function (r) { return r || caches.match('./'); });
      })
    );
    return;
  }
  event.respondWith(
    caches.match(req).then(function (cached) {
      var network = fetch(req).then(function (res) {
        if (res && res.status === 200) {
          caches.open(CACHE).then(function (c) { c.put(req, res.clone()); });
        }
        return res;
      }).catch(function () { return cached; });
      return cached || network;
    })
  );
});
