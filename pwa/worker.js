const assetUrls = new Set(ASSETS.map(asset => new URL(asset, self.registration.scope).href));

self.addEventListener('install', event => {
  // no-cache asks the server whether each file changed. Hosts such as GitHub Pages let the browser
  // reuse files for minutes, which would store or show the previous release after an update.
  event.waitUntil(caches.open(CACHE_NAME)
    .then(cache => cache.addAll([...assetUrls].map(url => new Request(url, { cache: 'no-cache' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('75f-toolkit-') && key !== CACHE_NAME)
      .map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !assetUrls.has(request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await (request.destination === 'image' ? fetch(request) : fetch(request, { cache: 'no-cache' }));
      if (!response.ok) throw new Error(`Static asset request failed: ${response.status}`);
      await cache.put(request, response.clone());
      return response;
    } catch (error) {
      const cached = await cache.match(request);
      if (cached) return cached;
      throw error;
    }
  })());
});
