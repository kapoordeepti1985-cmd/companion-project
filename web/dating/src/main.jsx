import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { initAuth, setApp } from '@shared/api.js'
import '@shared/ui.css'
import App from './App.jsx'
import { applyBrand } from '@shared/brand.js'
import { site } from './site.js'
import ErrorBoundary from '@shared/ErrorBoundary.jsx'
import { watchErrors } from '@shared/errors.js'

setApp('dating')
watchErrors()   // crashes in the browser go to Admin → Error log
// Brand name, company and contact details come from Admin → Website settings (dating app), like the Saathi site.
Promise.all([applyBrand('dating', site), initAuth()]).finally(() => {
  createRoot(document.getElementById('root')).render(<StrictMode><ErrorBoundary><App /></ErrorBoundary></StrictMode>)
})
