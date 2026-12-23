// One WebSocket per signed-in tab, for live messages, typing and call signalling.
import { getAuth, post } from './api.js'

const handlers = new Set()
let sock = null
let wantOpen = false
let retry = 1000
const queue = []

let direct = null   // null = not asked yet; '' = same address as the page; else the backend's own socket address

// Locally (and on one server) the socket is /ws on this address and the sign-in cookie goes with it.
// With the website on Netlify the socket goes straight to the backend with a one-minute ticket.
async function url() {
  if (direct === null || direct) {
    const r = await post('/chat/ws-ticket').catch(() => null)
    direct = r?.url || ''
    if (direct && r.ticket) return `${direct}?ticket=${encodeURIComponent(r.ticket)}`
  }
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${location.host}/ws`
}

let opening = false
async function open() {
  if (!wantOpen || !getAuth()?.user || sock || opening) return
  opening = true
  let u
  try { u = await url() } finally { opening = false }
  if (!wantOpen || sock) return
  sock = new WebSocket(u)
  sock.onopen = () => { retry = 1000; while (queue.length) sock.send(queue.shift()) }
  sock.onmessage = (e) => {
    let ev
    try { ev = JSON.parse(e.data) } catch { return }
    handlers.forEach((h) => h(ev))
  }
  sock.onclose = () => {
    sock = null
    if (wantOpen) setTimeout(open, retry)
    retry = Math.min(retry * 2, 15000)
  }
}

export function connect() { if (!wantOpen) { wantOpen = true; open() } }
export function disconnect() { wantOpen = false; sock?.close(); sock = null }
// Reconnect with a fresh token (after a refresh).
export function reconnect() { if (wantOpen) { sock?.close() } }

export function send(ev) {
  const s = JSON.stringify(ev)
  if (sock?.readyState === WebSocket.OPEN) sock.send(s)
  else { queue.push(s); if (!sock) open() }
}

export function subscribe(h) { handlers.add(h); return () => handlers.delete(h) }
