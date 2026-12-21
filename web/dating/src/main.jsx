import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { initAuth, setApp } from '@shared/api.js'
import '@shared/ui.css'
import App from './App.jsx'

setApp('dating')
initAuth().finally(() => {
  createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
})
