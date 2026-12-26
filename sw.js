/* ═══════════════════════════════════════════════════════════════
   SERVICE WORKER — OOU Study Pro v2.16.0  (offline support)

   WHAT IT DOES
   1. App files (index.html, app.js …): network-first with a short timeout, so
      online students always get the newest deploy, but on a weak/no connection the
      saved copy opens instantly. Nothing needs to be cleared manually.
   2. Third-party libraries (Supabase library, Google Fonts) are saved on the first visit and
      served from the device afterwards. PDF.js and the feature files (/features/*.js) are loaded with the app (no lazy loading).
   3. Uploaded images (Supabase Storage "public" files): saved after first view.
   4. Never touched: the admin pages, Supabase data/API calls, and Gemini calls.
      (Course data itself is saved on the device by cloud-sync.js, not here.)
═══════════════════════════════════════════════════════════════ */
const CACHE_VERSION = 'v2.16.0';
const CACHE_NAME = `oou-study-pro-${CACHE_VERSION}`;
const LIB_CACHE = 'oou-libs-v1';   /* survives app updates — these URLs are version-pinned */
const NET_TIMEOUT_MS = 4000;

const PRECACHE_URLS = [
  './', './index.html', './academic-year.js', './themes.css', './features/group-chat.js', './features/group-chat.css', './features/admin-chat.js', './features/admin-readiness.js', './features/admin-command.js', './features/admin-command.css', './app.js', './cloud-sync.js', './supabase-config.js',
  './ai-config.js', './ai-client.js', './manifest.json',
  './features/calculator.js', './features/cgpa.js', './features/week-quiz.js', './features/ai-tools.js',
  './features/self-serve.js',
  './features/admin-selfserve.js',
  './features/admin-device-requests.js',
  './icons/icon-192.svg', './icons/icon-512.svg',
];
const LIB_URLS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js',
];
const LIB_HOSTS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

function isNeverIntercepted(url) {
  if (url.pathname.includes('admin.html') || url.pathname.includes('admin.js')) return true;
  if (url.hostname === 'generativelanguage.googleapis.com' || url.hostname.includes('web3forms.com')) return true;
  if (url.hostname.endsWith('supabase.co') && !url.pathname.includes('/storage/v1/object/public/')) return true; /* data + auth: always live */
  return false;
}

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const shell = await caches.open(CACHE_NAME);
    await Promise.all(PRECACHE_URLS.map(u => shell.add(u).catch(() => {})));
    const libs = await caches.open(LIB_CACHE);
    await Promise.all(LIB_URLS.map(u => libs.match(u).then(hit => hit || libs.add(u)).catch(() => {})));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE_NAME && k !== LIB_CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const res = await Promise.race([
      fetch(request, { cache: 'no-cache' }),   /* v2.15.0: always ask the server (cheap check), never an old browser copy */
      new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), NET_TIMEOUT_MS)),
    ]);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    /* slow-but-alive network and nothing saved: wait for the real response instead of failing */
    return fetch(request);
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) {
    fetch(request).then(res => { if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone()); }).catch(() => {});
    return hit;
  }
  const res = await fetch(request);
  if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (isNeverIntercepted(url)) return;
  if (LIB_HOSTS.includes(url.hostname)) { event.respondWith(cacheFirst(req, LIB_CACHE)); return; }
  if (url.hostname.endsWith('supabase.co')) { event.respondWith(cacheFirst(req, LIB_CACHE)); return; }   /* public images */
  if (url.origin === self.location.origin) { event.respondWith(networkFirst(req)); }
});
