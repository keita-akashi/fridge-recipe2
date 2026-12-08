// 冷蔵庫レシピ Service Worker
// アプリ本体だけをキャッシュし、Gemini APIへの通信はキャッシュしません。
// ネットにつながっているときは常にサーバーの最新ファイルを使い（ネットワーク優先）、
// オフラインのときだけ保存しておいたファイルで起動します。
// そのため、GitHubのファイルを上書きすれば、次に開いたときから新しい版になります。
const VERSION = 'v1.2.1';
const CACHE = 'fridge-recipe-' + VERSION;
const FILES = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', (e) => {
  // ブラウザやGitHub側のキャッシュを通さず、必ず最新を取りに行く
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('fridge-recipe-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request, { cache: 'no-cache' });
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch {
      const cached = await cache.match(e.request, { ignoreSearch: true });
      return cached || (e.request.mode === 'navigate' ? cache.match('./index.html') : Response.error());
    }
  })());
});
