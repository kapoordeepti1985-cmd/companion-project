// Test people on a test copy of the services: an admin, a customer, and what they do around the helper in the app.
// Never point this at the live website.
const BASE = process.env.SAATHI_TEST || 'http://localhost:8090'
if (!/\/\/(localhost|127\.0\.0\.1)[:/]/.test(`${BASE}/`)) throw new Error('Only for a test copy on this computer')

export async function call(who, method, path, body) {
  const ask = (m, p, x) => fetch(BASE + p, { method: m, headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json', ...(who ? { cookie: who.cookie } : {}) }, body: x && JSON.stringify(x) })
  const got = (r) => r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
  let r = await ask(method, path, body)
  if (r.status === 401 && who) {   // in these runs the access lasts only a minute
    const n = await ask('POST', '/auth/refresh', {})
    if (n.ok) { who.cookie = [...new Map(`${who.cookie}; ${got(n)}`.split('; ').filter(Boolean).map((c) => [c.split('=')[0], c]))].map(([, c]) => c).join('; '); r = await ask(method, path, body) }
  }
  const data = await r.json().catch(() => null)
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(data)}`)
  return { data, cookie: got(r) }
}
export const file = async (who, path) => Buffer.from(await (await fetch(BASE + path, { headers: { cookie: who.cookie, 'X-Requested-With': 'fetch' } })).arrayBuffer())
export const codeFor = async (email) => (await call(null, 'POST', '/auth/otp/request', { app: 'companion', email })).data.dev_code
export async function signIn(email, signup) {
  const r = await call(null, 'POST', '/auth/otp/verify', { app: 'companion', email, code: await codeFor(email) })
  if (!r.data.needs_signup) return { ...r.data.user, cookie: r.cookie }
  const s = await call(null, 'POST', '/auth/signup', { signup_token: r.data.signup_token, ...signup })
  return { ...s.data.user, cookie: s.cookie }
}
export const phone = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`
export const admin = () => signIn('admin@example.com')
export const customer = () => signIn(`asha${Date.now()}@example.com`, { role: 'seeker', adult: true, display_name: 'Asha', phone: phone() })
export const helper = (email, name = 'Ravi') => signIn(email, { role: 'companion', display_name: name, date_of_birth: '1995-05-05', gender: 'man', pincode: '201301', phone: phone() })

export async function openBooking(a) {   // customers can book where there are approved helpers (Admin → Helpers by area)
  const all = (await call(a, 'GET', '/admin/service-area/districts')).data.districts
  await call(a, 'PUT', '/admin/service-area/launch', { open: true, districts: all.filter((d) => d.ready).map(({ state, district }) => ({ state, district })) })
}
export async function approve(a) {   // the helper who registered last
  const [h] = (await call(a, 'GET', '/admin/helpers')).data
  if (!h) throw new Error('No helper waits for approval')
  await call(a, 'POST', `/admin/helpers/${h.user_id}/decide`, { status: 'approved', badges: [], note: '' })
}
export const tomorrow = () => new Date(Date.now() + 86400e3 + 5.5 * 3600e3).toISOString().slice(0, 10)
export const book = async (c, more = {}) => (await call(c, 'POST', '/tasks', { service_slug: 'errands', day: tomorrow(), start: '11:00', hours: 2, address: 'B-14, Sector 50', area: 'Sector 50', pincode: '201301', details: 'Medicines and vegetables for my mother.', ...more })).data
export const task = async (who, id) => (await call(who, 'GET', `/tasks/${id}`)).data
