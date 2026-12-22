// Minimal PWA service worker for Saathi.
// Enables "Install App" / "Add to Home Screen" and caches static shell assets safely.
// Never caches API calls, auth requests, WebSockets, or non-GET requests.
const CACHE = 'saathi-shell-v1'
const SHELL = ['/', '/manifest.webmanifest', '/favicon.svg', '/apple-touch-icon.png', '/logo-512.png']

const SKIP_PREFIXES = [
  '/auth/', '/profiles/', '/site/', '/admin/', '/companions', '/services', '/bookings',
  '/payments/', '/wallet/', '/memberships/', '/membership-plans', '/conversations',
  '/notifications', '/chat/', '/config', '/favorites', '/ai/', '/media/', '/ws', '/client-errors',
  '/activities', '/cities', '/verification', '/safety',
]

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
  if (SKIP_PREFIXES.some((p) => url.pathname.startsWith(p))) return

  // Network-first for HTML navigations so users always get fresh releases.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('/'))
    )
    return
  }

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
