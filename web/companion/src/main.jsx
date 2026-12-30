import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { getAuth, initAuth, setApp } from '@shared/api.js'
import '@shared/ui.css'
import { applyBrand, hiring } from '@shared/brand.js'
import { applyTheme } from '@shared/theme.js'
import { site } from './site.js'
import { helperHome, helperPages } from './helpers/content.js'
import { hiringHome, hiringPages, hiringSlides } from './helpers/hiring.js'
import App from './App.jsx'
import ErrorBoundary from '@shared/ErrorBoundary.jsx'
import { watchErrors } from '@shared/errors.js'
import { onlyWhere, startLang, useLang } from '@shared/i18n/index.js'
import { inApp, startApp } from '@shared/native.js'

setApp('companion')
startApp()   // inside the Android and iPhone app only
watchErrors()   // crashes in the browser go to Admin → Error log
// Hindi: the website while we are hiring helpers, and the pages of a signed-in helper. Customer pages and Admin are in English.
onlyWhere(() => (hiring() || getAuth()?.user?.role === 'companion') && !window.location.pathname.startsWith('/admin'))
// a new language draws every page again; what is typed in a form stays
function Page() {
  useLang()
  return <App />
}
// Brand name and contact details are set in Admin → Website settings.
Promise.all([applyBrand('companion', site, helperHome, helperPages, hiringHome, hiringPages, hiringSlides), applyTheme(), initAuth(), startLang()]).finally(() => {
  createRoot(document.getElementById('root')).render(<StrictMode><ErrorBoundary><Page /></ErrorBoundary></StrictMode>)
})

// not in the app: it has its own "We can't connect" page
if ('serviceWorker' in navigator && !inApp() && window.location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
