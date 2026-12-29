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
