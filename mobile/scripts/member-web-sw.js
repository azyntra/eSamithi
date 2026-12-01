// Service worker for the member website (docs/MEMBER-PWA-REQUIREMENTS.md §2.4,
// §7.2). scripts/build-member-web.mjs fills in the placeholders.
//
// * Precaches the app shell, code, fonts and icons, so the Home Screen app
//   opens without a connection (screens then show "can't connect" and retry).
// * Never caches /api/ or /directory/: member data and signed file links are
//   private and always come from the network.
// * Prompt-mode updates: a new version waits until the member taps Reload
//   (the page posts SKIP_WAITING), so it never changes under someone mid-task.
// * Notifications (§5): shows each push, and a tap opens the app at the
//   right screen through the same routing the Android app uses.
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

// ── Notifications (WEB-PUSH-3/7) ──────────────────────────────────────────────
// The server sends { title, body, data } — the same as the Android app gets.
// iOS requires every push to show a notification, so one is always shown.
self.addEventListener('push', (event) => {
  let msg = {}
  try { msg = event.data ? event.data.json() : {} } catch { msg = { body: event.data ? event.data.text() : '' } }
  const data = msg.data || {}
  event.waitUntil(self.registration.showNotification(msg.title || 'eSamithi', {
    body: msg.body || '',
    data,
    icon: `${BASE}/icons/icon-192.png`,
    badge: `${BASE}/icons/icon-192.png`,
    // A newer message about the same thing replaces the older one
    tag: data.type && (data.id || data.report_id) ? `${data.sam || ''}:${data.type}:${data.id || data.report_id}` : undefined
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data || {}
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const win = wins.find((w) => new URL(w.url).pathname.startsWith(`${BASE}/`)) || wins[0]
    if (win) {
      await win.focus()
      win.postMessage({ type: 'esamithi-push-open', data })
      return
    }
    await self.clients.openWindow(`${BASE}/?push=${encodeURIComponent(JSON.stringify(data))}`)
  })())
})
