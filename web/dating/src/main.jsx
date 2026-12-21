import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { initAuth, setApp } from '@shared/api.js'
import '@shared/ui.css'
import App from './App.jsx'
import ErrorBoundary from '@shared/ErrorBoundary.jsx'
import { watchErrors } from '@shared/errors.js'

setApp('dating')
watchErrors()   // crashes in the browser go to Admin → Error log
initAuth().finally(() => {
  createRoot(document.getElementById('root')).render(<StrictMode><ErrorBoundary><App /></ErrorBoundary></StrictMode>)
})
