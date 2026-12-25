// Service Worker cho English Reader – hỗ trợ chạy offline hoàn toàn (kể cả từ điển 10 MB).
const CACHE_NAME = 'english-reader-v6';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './lib/jszip.min.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/app.js',
  './js/db.js',
  './js/lemma.js',
  './js/dict.js',
  './js/epub.js',
  './js/translate.js',
  './js/words.js',
  './js/reader.js',
  './js/settings.js',
  './js/srs.js',
  './js/vocab.js',
  './js/highlights.js',
  './js/notebook.js',
  './js/ai.js',
  './js/backup.js',
  './js/sync.js',
  './data/dict.tsv',
  './data/phrases.tsv',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Các API ngoài (Google Translate, MyMemory, Gemini) luôn đi thẳng mạng
  if (url.origin !== self.location.origin) return;

  // Từ điển, thư viện & biểu tượng: ưu tiên Cache-first (tải tức thì, không tốn băng thông)
  if (url.pathname.endsWith('/data/dict.tsv') || url.pathname.endsWith('/data/phrases.tsv') || url.pathname.includes('/lib/') || url.pathname.includes('/icons/')) {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      }))
    );
    return;
  }

  // HTML / CSS / JS: ưu tiên Mạng để nhận bản cập nhật mới nhất, nếu mất mạng thì dùng Cache
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
