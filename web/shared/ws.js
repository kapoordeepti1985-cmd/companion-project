// One WebSocket per signed-in tab, for live messages, typing and call signalling.
import { getAuth } from './api.js'

const handlers = new Set()
let sock = null
let wantOpen = false
let retry = 1000
const queue = []

function url() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${location.host}/ws`  // the sign-in cookie goes with it; no token in the URL
}

function open() {
  if (!wantOpen || !getAuth()?.user) return
  sock = new WebSocket(url())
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
