import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { initAuth, setApp } from '@shared/api.js'
import '@shared/ui.css'
import { applyBrand } from '@shared/brand.js'
import { applyTheme } from '@shared/theme.js'
import { site } from './site.js'
import { helperHome, helperPages } from './helpers/content.js'
import { hiringHome, hiringPages, hiringSlides } from './helpers/hiring.js'
import App from './App.jsx'
import ErrorBoundary from '@shared/ErrorBoundary.jsx'
import { watchErrors } from '@shared/errors.js'
import { inApp, startApp } from '@shared/native.js'

setApp('companion')
startApp()   // inside the Android and iPhone app only
watchErrors()   // crashes in the browser go to Admin → Error log
// Brand name and contact details are set in Admin → Website settings.
Promise.all([applyBrand('companion', site, helperHome, helperPages, hiringHome, hiringPages, hiringSlides), applyTheme(), initAuth()]).finally(() => {
  createRoot(document.getElementById('root')).render(<StrictMode><ErrorBoundary><App /></ErrorBoundary></StrictMode>)
})

// not in the app: it has its own "We can't connect" page
if ('serviceWorker' in navigator && !inApp() && window.location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
