// ネットワーク優先: オンラインのときは毎回ネットワークから取り直し、保存分はオフラインのときだけ使う。
// index.html はこれからも変わるので、キャッシュ名を上げなくてもオンラインの人は常に最新の画面を開ける。
const CACHE = 'yapps-blue-vector-v1';
const ASSETS = ['./', './index.html', './manifest.json', '../icons/icon-192.png', '../icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(ASSETS.map((a) => c.add(a).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('yapps-blue-vector-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const resp = await fetch(req);
      if (resp && resp.ok) c.put(req, resp.clone()).catch(() => {});
      return resp;
    } catch (err) {
      const hit = await c.match(req);
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await c.match('./index.html') || await c.match('./');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
