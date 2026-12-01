// Service worker for the member website (docs/MEMBER-PWA-REQUIREMENTS.md §2.4,
// §7.2). scripts/build-member-web.mjs fills in the placeholders.
//
// * Precaches the app shell, code, fonts and icons, so the Home Screen app
//   opens without a connection (screens then show "can't connect" and retry).
// * Never caches /api/ or /directory/: member data and signed file links are
//   private and always come from the network.
// * Prompt-mode updates: a new version waits until the member taps Reload
//   (the page posts SKIP_WAITING), so it never changes under someone mid-task.
const VERSION = '__VERSION__'
const BASE = '__BASE__'
const PRECACHE = __PRECACHE__
const CACHE = `esm-m-${VERSION}`

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('esm-m-') && key !== CACHE) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/directory/')) return

  // Pages: the network first (so a deploy is picked up), the cached shell offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => (await caches.match(`${BASE}/index.html`, { cacheName: CACHE })) || Response.error())
    )
    return
  }

  // Code, fonts, icons: content-hashed, so the cache first. A screen's code is
  // kept the first time it loads, so screens already visited open offline.
  event.respondWith((async () => {
    const hit = await caches.match(req, { cacheName: CACHE })
    if (hit) return hit
    const res = await fetch(req)
    if (res.ok && (url.pathname.startsWith(`${BASE}/_expo/static/`) || url.pathname.startsWith(`${BASE}/assets/`))) {
      const copy = res.clone()
      caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {})
    }
    return res
  })())
})
