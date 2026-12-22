// Bump VERSION in src/trips/registry.mjs when changing precache entries, icons/images or caching behavior.
// Updates activate after existing app windows close; never reload unsaved edits.
const VERSION = '{{swVersion}}';
const CACHE_PREFIX = 'westbound-pwa:' + encodeURIComponent(self.registration.scope) + ':';
const CACHE_NAME = CACHE_PREFIX + VERSION;
const localURL = path => new URL(path, self.registration.scope).href;
const INDEX_URL = localURL('./index.html');
const SHELL_PATHS = {{shellPaths}};
const LOCAL_URLS = new Set(SHELL_PATHS.map(localURL));
const SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.112.4';
const SDK_INTEGRITY = 'sha384-yiVMs0R/Jyz7OhoXa/DsEMUSBLjEhr/QJta2ONO+zB6I8/GmNg/7AUFrZmAJV7KV';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL_PATHS.map(path => new Request(localURL(path), { cache: 'reload' })));
    // CDN failure must not prevent basic offline reading via IndexedDB.
    try {
      await cache.add(new Request(SDK_URL, { mode: 'cors', credentials: 'omit', integrity: SDK_INTEGRITY, cache: 'reload' }));
    } catch (error) { console.warn('SDK offline cache unavailable', error); }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function readCache(key) {
  try {
    const cache = await caches.open(CACHE_NAME);
    return await cache.match(key);
  } catch (error) { console.warn(error); return undefined; }
}

async function networkFirst(request, key, canStore = true, fallBackToCache = true) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(request, { cache: 'no-cache', signal: controller.signal });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const body = await response.arrayBuffer();
    const headers = new Headers(response.headers);
    headers.delete('content-encoding');
    headers.delete('content-length');
    const complete = new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
    // Never let storage quota failures discard a successful online response.
    if (canStore && !response.redirected) {
      try { const cache = await caches.open(CACHE_NAME); await cache.put(key, complete.clone()); } catch (error) { console.warn(error); }
    }
    return complete;
  } catch (error) {
    return (fallBackToCache && await readCache(key)) || Response.error();
  } finally { clearTimeout(timeout); }
}

async function staticAsset(request) {
  return await readCache(request) || networkFirst(request, request, true, false);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const isAppPage = url.origin === self.location.origin &&
    (url.pathname === new URL(self.registration.scope).pathname || url.pathname === new URL(INDEX_URL).pathname);
  if (request.mode === 'navigate' && isAppPage) {
    // Preview/query pages may fall back to the shell but never replace its cache.
    event.respondWith(networkFirst(request, INDEX_URL, !url.search));
  } else if (request.url === SDK_URL || (LOCAL_URLS.has(request.url) && /\.(?:webp|png|svg|woff2)$/.test(url.pathname))) {
    event.respondWith(staticAsset(request));
  } else if (LOCAL_URLS.has(request.url)) {
    event.respondWith(networkFirst(request, request));
  }
  // Auth, Supabase data/storage, POSTs, other pages and external URLs pass through.
});
