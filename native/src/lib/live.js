// The live connection (/ws): new messages, "is typing", new requests and requests someone else took. It is open while the
// app is in front; everything is also asked again from time to time, in case it drops.
import { api, BASE } from './api.js'

const handlers = new Set()
let sock = null, want = false, wait = 1000, timer = null, opening = false

async function open() {
  if (!want || sock || opening) return
  opening = true
  let url
  try {
    const t = await api('POST', '/chat/ws-ticket', {})   // also renews the sign-in when it ran out
    url = t?.url ? `${t.url}?ticket=${encodeURIComponent(t.ticket)}` : `${(BASE || location.origin).replace(/^http/, 'ws')}/ws`
  } catch { again(); return } finally { opening = false }
  if (!want || sock) return
  const s = new WebSocket(url)
  sock = s
  s.onopen = () => { wait = 1000 }
  s.onmessage = (e) => { let ev; try { ev = JSON.parse(e.data) } catch { return } handlers.forEach((f) => f(ev)) }
  s.onclose = () => { if (sock === s) { sock = null; again() } }
}
function again() {
  clearTimeout(timer)
  if (want) timer = setTimeout(open, wait)
  wait = Math.min(wait * 2, 30000)
}
export function connect() { want = true; wait = 1000; open() }
export function disconnect() { want = false; clearTimeout(timer); const s = sock; sock = null; s?.close() }
export const say = (ev) => { if (sock?.readyState === 1) sock.send(JSON.stringify(ev)) }
export const onLive = (f) => { handlers.add(f); return () => handlers.delete(f) }
