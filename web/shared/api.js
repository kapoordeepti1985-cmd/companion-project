// Small fetch wrapper: sends the sign-in cookie, refreshes it once on 401, and
// turns error responses into Error objects with the server's message.
let APP = 'dating'
const listeners = new Set()

export function setApp(name) { APP = name }
export function appName() { return APP }

// Sign-in lives in httpOnly cookies set by the server: this code never sees the tokens.
// Only the signed-in user's public details are kept, in memory.
let current = null
export function getAuth() { return current }
export function setAuth(a) {
  current = a ? { user: a.user } : null
  listeners.forEach((f) => f(current))
}
export function onAuth(f) { listeners.add(f); return () => listeners.delete(f) }

// Call once before the app first draws: asks the server who is signed in (by cookie).
export async function initAuth() {
  try { localStorage.removeItem(`${APP}.auth`) } catch { /* old versions kept tokens here */ }
  try {
    current = { user: await api('GET', '/auth/me') }
  } catch (e) {
    current = null
    // The short sign-in (30 minutes) has run out, or nobody is signed in: the long one (30 days) decides.
    if (e.status === 401) await refresh().catch(() => {})
  }
}

function detail(body, status) {
  if (!body) return `Request failed (${status})`
  if (typeof body.detail === 'string') return body.detail
  if (Array.isArray(body.detail)) return body.detail.map((d) => `${(d.loc || []).slice(-1)[0]}: ${d.msg}`).join('; ')
  return `Request failed (${status})`
}

// A service that is down can't write its own error: the page reports it (shared/errors.js sets this).
let onNoAnswer = () => {}
export function whenNoAnswer(f) { onNoAnswer = f }

let refreshing = null
async function refresh() {
  if (!refreshing) refreshing = oneTabAtATime(renew).finally(() => { refreshing = null })
  return refreshing
}

// Each renewal replaces the long sign-in: with two tabs renewing at once, the slower one would sign the person out.
function oneTabAtATime(f) {
  return navigator.locks ? navigator.locks.request('auth-refresh', f) : f()
}

async function renew() {
  const r = await fetch('/auth/refresh', { method: 'POST', headers: { 'X-Requested-With': 'fetch' }, credentials: 'same-origin' })
  if (r.ok) { setAuth(await r.json()); return true }
  if (current && (r.status === 401 || r.status === 403)) setAuth(null)   // a busy server doesn't sign anyone out
  return false
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Admin → website switcher: the website (and its database) the admin panel is working on. Sent only with
// /admin/... calls; the server checks that the person is an admin.
const ADMIN_SITE_KEY = 'admin-site'
export function adminSite() { try { return sessionStorage.getItem(ADMIN_SITE_KEY) || '' } catch { return '' } }
export function setAdminSite(key) { try { key ? sessionStorage.setItem(ADMIN_SITE_KEY, key) : sessionStorage.removeItem(ADMIN_SITE_KEY) } catch { /* private mode */ } }

// Admin → "Managing": the dating website's people, from the same admin panel. '' = the website you're on.
const ADMIN_APP_KEY = 'admin-app'
export function adminApp() { try { return APP === 'companion' ? sessionStorage.getItem(ADMIN_APP_KEY) || '' : '' } catch { return '' } }
export function setAdminApp(name) { try { name ? sessionStorage.setItem(ADMIN_APP_KEY, name) : sessionStorage.removeItem(ADMIN_APP_KEY) } catch { /* private mode */ } }

export async function api(method, path, body, opts = {}) {
  // When the servers are very busy they answer 503 (or 429/502/504) instead of falling over.
  // Reading again is always safe; a change is re-sent only if the server says it never started it, or if the caller
  // says that sending it twice does no harm (opts.again): then also when the connection broke.
  for (let attempt = 0; ; attempt++) {
    try {
      return await apiOnce(method, path, body, opts)
    } catch (e) {
      const busy = [429, 502, 503, 504].includes(e.status)
      const lost = opts.again && e instanceof TypeError   // no answer at all: the server is restarting or the phone lost signal
      const safe = method === 'GET' || e.notProcessed || opts.again
      if (!(busy || lost) || !safe || attempt >= 3) {
        if (e.noAnswer) onNoAnswer(e, `${method} ${path.split('?')[0]}`)
        throw e
      }
      const wait = (e.retryAfter ? e.retryAfter * 1000 : 800 * 2 ** attempt) + Math.random() * 400
      await sleep(wait)
    }
  }
}

async function apiOnce(method, path, body, { form = false, raw = false, retry = true } = {}) {
  // X-Requested-With proves the request comes from our own pages (the server refuses cookie changes without it)
  const headers = { 'X-Requested-With': 'fetch' }
  if (path.startsWith('/admin/') && adminApp()) { headers['X-Admin-App'] = adminApp(); headers['X-Admin-Site'] = 'main' }   // dating accounts live in the main database
  else if (path.startsWith('/admin/') && adminSite()) headers['X-Admin-Site'] = adminSite()
  let payload
  if (form) payload = body
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
  const r = await fetch(path, { method, headers, body: payload, credentials: 'same-origin' })
  if (r.status === 401 && retry && !path.startsWith('/auth/otp') && !path.startsWith('/auth/signup') && path !== '/auth/me') {
    if (await refresh()) return apiOnce(method, path, body, { form, raw, retry: false })
  }
  if (raw) {
    if (!r.ok) { const e = new Error(`Request failed (${r.status})`); e.status = r.status; throw e }
    return r
  }
  const text = await r.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!r.ok) {
    const rid = r.headers.get('X-Request-ID')
    // server errors show a short reference, so support can find the exact request in the logs
    const err = new Error(detail(data, r.status) + (r.status >= 500 && rid && !String(data?.detail || '').includes('Reference') ? ` (Reference: ${rid.slice(0, 12)})` : ''))
    err.status = r.status
    err.requestId = rid
    err.noAnswer = r.headers.get('X-No-Answer') === '1'   // the web server got no answer from the service behind it
    err.notProcessed = r.headers.get('X-Not-Processed') === '1'
    err.retryAfter = Number(r.headers.get('Retry-After')) || 0
    throw err
  }
  return data
}

export const get = (p) => api('GET', p)
export const post = (p, b = {}, opts) => api('POST', p, b, opts)
export const put = (p, b = {}, opts) => api('PUT', p, b, opts)
export const del = (p) => api('DELETE', p)
export const upload = (p, fields) => {
  const fd = new FormData()
  Object.entries(fields).forEach(([k, v]) => fd.append(k, v))
  return api('POST', p, fd, { form: true })
}

// Fetch a file that needs the access token (an admin selfie, say) as an object URL.
export async function authedObjectUrl(path) {
  const r = await api('GET', path, undefined, { raw: true })
  return URL.createObjectURL(await r.blob())
}

const leaving = new Set()
export function beforeLogout(f) { leaving.add(f) }   // runs while the person is still signed in

export async function logout() {
  await Promise.race([Promise.allSettled([...leaving].map((f) => f())), sleep(3000)])   // never keeps anyone signed in
  try { await post('/auth/logout') } catch { /* ignore */ }
  setAuth(null)
}

export function qs(params) {
  const s = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') s.append(k, v) })
  const out = s.toString()
  return out ? `?${out}` : ''
}
