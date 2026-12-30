// Minimal PWA service worker for Saathi.
// Enables "Install App" / "Add to Home Screen" and caches static shell assets safely.
// Never caches API calls, auth requests, WebSockets, or non-GET requests.
const CACHE = 'saathi-shell-v4'   // a new number drops everything cached before: raise it when a file in public/ changes (v4: the new name in the manifest)
const SHELL = ['/', '/manifest.webmanifest', '/favicon.svg', '/apple-touch-icon.png', '/logo-512.png']

// Only the website's own files are cached: built assets (/assets/…, names change with every release) and the
// shell files above. Everything else, every API answer included, always goes to the network. (An allow-list,
// so a new API path can never be cached by mistake.)
const STATIC = /^\/assets\/|\.(?:png|svg|ico|webmanifest|woff2?)$/

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

// A new request for a helper (services/common/push.py). While the website is open in front of them it rings by itself
// (RequestAlert.jsx); Apple wants a notification for every message all the same.
self.addEventListener('push', (event) => {
  let m
  try { m = event.data.json() } catch { return }
  event.waitUntil((async () => {
    if (m.over) {
      for (const n of await self.registration.getNotifications({ tag: m.tag })) n.close()
      return
    }
    const open = (await self.clients.matchAll({ type: 'window' })).filter((c) => c.visibilityState === 'visible')
    open.forEach((c) => c.postMessage({ type: 'job-alert' }))
    if (open.some((c) => c.focused) && m.tag !== 'test' && !/iPhone|iPad|Macintosh/.test(self.navigator.userAgent)) return
    await self.registration.showNotification(m.title, {
      body: m.body, tag: m.tag, icon: '/logo-512.png', badge: '/logo-512.png', renotify: !!m.ring, silent: !m.ring, requireInteraction: true,
      ...(m.ring ? { vibrate: [500, 200, 500, 200, 500, 600, 500, 200, 500, 200, 500, 600, 500, 200, 500, 200, 500] } : {}),
    })
  })())
})

// A tap opens the website; the request is on the screen there, with Accept.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' })
    if (open) { open.postMessage({ type: 'job-alert' }); return open.focus() }
    return self.clients.openWindow('/')
  })())
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // Network-first for HTML navigations so users always get fresh releases.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        // keep the newest home page, so that without internet the app opens with files that are in the cache
        if (url.pathname === '/' && res.ok && !res.redirected) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put('/', copy)).catch(() => {})
        }
        return res
      }).catch(() => caches.match('/'))
    )
    return
  }

  if (!STATIC.test(url.pathname) || url.pathname.startsWith('/media/')) return   // people's photos: never cached
  // Cache-first for hashed static assets (JS/CSS/icons/fonts).
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone()
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {})
      }
      return res
    }))
  )
})
