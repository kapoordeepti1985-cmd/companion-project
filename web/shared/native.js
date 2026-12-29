// The Android and iPhone app (folder app/) shows this same website. These are the few things that must work differently
// inside it. In a normal browser nothing here runs.
import './app.css'

const cap = () => window.Capacitor
export const inApp = () => !!cap()?.isNativePlatform?.()
const plugin = (name) => cap()?.Plugins?.[name]

const STALE_MS = 4 * 3600 * 1000   // an app left in the background this long loads the newest website when it comes back

// Call once, before the app first draws.
export function startApp() {
  if (!inApp()) return
  const ios = cap().getPlatform() === 'ios'
  document.documentElement.classList.add('app')
  // iPhone: draw up to the edges (app.css keeps the notch and the home bar free). Android does this by itself.
  if (ios) document.querySelector('meta[name=viewport]')?.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover')
  if (!navigator.share && plugin('Share')) navigator.share = (what) => plugin('Share').share(what)
  if (!ios) plugin('App')?.addListener('backButton', goBack)
  document.addEventListener('click', openInside)

  let hiddenAt = 0
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return }
    if (hiddenAt && Date.now() - hiddenAt > STALE_MS && navigator.onLine && !topBox()) window.location.reload()
  })
  const net = () => document.documentElement.classList.toggle('app-offline', !navigator.onLine)
  window.addEventListener('online', net)
  window.addEventListener('offline', net)
  net()
}

const topBox = () => document.querySelector('.app-photo') || document.querySelector('.modal-back') || document.querySelector('.bp-back')

// Android's back button: close what is open, else go one page back, else leave the app (it stays in the background).
function goBack() {
  const box = topBox()
  if (box?.classList.contains('app-photo')) box.remove()
  else if (box) {
    const back = box.classList.contains('bp-back') && box.querySelector('[aria-label="Back"]')
    if (back) back.click()
    else window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  } else if (window.location.pathname === '/') plugin('App').minimizeApp()
  else if (window.history.state?.idx > 0) window.history.back()   // idx: how many of our pages came before (react-router)
  else window.location.assign('/')
}

// Links that open a new tab in a browser. An app has no tabs, so our own pages open in a sheet over the app and photos
// open full screen. Other websites, WhatsApp, maps and phone numbers are left alone: the phone opens the right app.
function openInside(e) {
  const a = e.target.closest?.('a[target=_blank]')
  if (!a || e.defaultPrevented) return
  const img = a.querySelector('img')
  const own = new URL(a.href, window.location.href).origin === window.location.origin
  if (img && (own || a.protocol === 'blob:')) {
    e.preventDefault()
    const box = document.createElement('button')
    box.className = 'app-photo'
    box.setAttribute('aria-label', 'Close photo')
    const big = document.createElement('img')
    big.src = a.href
    big.alt = img.alt
    box.append(big)
    box.onclick = () => box.remove()
    document.body.append(box)
  } else if (own && plugin('Browser')) {
    e.preventDefault()
    plugin('Browser').open({ url: a.href })
  }
}
