// Sends crashes in the browser (a blank or broken page) to the server, so they show in Admin → Error log.
import { appName, whenNoAnswer } from './api.js'

let sent = 0
const seen = new Set()

export function reportError(err, kind = 'error', extra = '') {
  try {
    const message = String(err?.message || err || 'Unknown error').slice(0, 1000)
    const key = `${kind}:${message}`
    if (seen.has(key) || sent >= 20) return   // don't flood: same error once, at most 20 per page load
    seen.add(key); sent += 1
    const stack = `${err?.stack || ''}${extra ? `\n\n${extra}` : ''}`.slice(0, 8000)
    fetch('/client-errors', {
      method: 'POST', keepalive: true, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({ app: appName() || 'web', message, stack, path: location.pathname, kind, request_id: err?.requestId || '' }),
    }).catch(() => {})
    console.error('[reported]', kind, err)
  } catch { /* never let reporting break the page */ }
}

export function watchErrors() {
  whenNoAnswer((e, call) => reportError(Object.assign(new Error(`The server gave no answer to ${call}`), { requestId: e.requestId }), 'no answer'))
  window.addEventListener('error', (e) => {
    if (e.target && e.target !== window) return   // a missing image etc., not a code error
    reportError(e.error || e.message, 'error')
  }, true)
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason
    if (r && r.status && r.status < 500) return   // a normal refused request (e.g. 404), already shown on the page
    reportError(r, 'unhandledrejection')
  })
}
