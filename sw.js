// M6 离线缓存 Service Worker：重型静态资源（PBR 贴图/字体/Three.js）缓存优先，游戏代码网络优先防脏缓存

const CACHE_NAME = 'future-war-dev';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icon.svg',
  './assets/manifest.json',
  './assets/fonts/chakra-petch-600.woff2',
  './assets/fonts/chakra-petch-700.woff2',
  './assets/textures/terrain/grass_diff.jpg',
  './assets/textures/terrain/grass_nor.jpg',
  './assets/textures/terrain/grass_rough.jpg',
  './assets/textures/terrain/dirt_diff.jpg',
  './assets/textures/terrain/dirt_nor.jpg',
  './assets/textures/terrain/dirt_rough.jpg',
  './assets/textures/terrain/rock_diff.jpg',
  './assets/textures/terrain/rock_nor.jpg',
  './assets/textures/terrain/rock_rough.jpg',
  './assets/textures/terrain/concrete_diff.jpg',
  './assets/textures/terrain/concrete_nor.jpg',
  './assets/textures/terrain/concrete_rough.jpg',
  './assets/models/derrick.glb',
  './assets/models/prism.glb',
  './vendor/three.module.min.js',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(PRECACHE_ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  const prefix = CACHE_NAME.replace(/-[a-z0-9]+$/, '-');
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => (k.startsWith(prefix) || k.startsWith('future-war-')) && k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isStaticAsset = /\/(assets|vendor)\//.test(url.pathname);
  if (isStaticAsset) {
    // 不可变重型资产：缓存优先，未命中时回源并写入缓存（离线优雅降级不抛 TypeError）
    event.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => new Response('', { status: 503 }))),
    );
    return;
  }

  // 页面与脚本：网络优先（保证发版即更新），离线自动回退缓存（导航回退 index.html，子资源回退 503）
  event.respondWith(
    fetch(req).then(res => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req).then(hit => hit
      || (req.mode === 'navigate' ? caches.match('./index.html') : null)
      || new Response('', { status: 503 }))),
  );
});
