import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { initAuth, setApp } from '@shared/api.js'
import '@shared/ui.css'
import { applyBrand } from '@shared/brand.js'
import { site } from './site.js'
import App from './App.jsx'

setApp('companion')
// Brand name and contact details are set in Admin → Website settings.
Promise.all([applyBrand('companion', site), initAuth()]).finally(() => {
  createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
})
