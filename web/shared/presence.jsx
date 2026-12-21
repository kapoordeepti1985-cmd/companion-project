// Live "online / busy / offline" for companions (and people in chat lists). Asks the server every 20 seconds
// for the ids on screen. Online means: their Online switch is on AND they have the app open right now.
import { useEffect, useState } from 'react'
import { post } from './api.js'

const status = new Map()
const wanted = new Set()
const subs = new Set()
let timer = null

async function refresh() {
  const ids = [...wanted]
  for (let i = 0; i < ids.length; i += 600) {
    try {
      const r = await post('/chat/presence', { user_ids: ids.slice(i, i + 600) })
      Object.entries(r.statuses || {}).forEach(([k, v]) => status.set(k, v))
    } catch { /* keep the last known status */ }
  }
  subs.forEach((f) => f((n) => n + 1))
}

export function statusOf(uid) { return (uid && status.get(uid)) || 'offline' }

export function usePresence(uids) {
  const [, tick] = useState(0)
  const key = (uids || []).filter(Boolean).join(',')
  useEffect(() => {
    if (!key) return undefined
    key.split(',').forEach((u) => wanted.add(u))
    subs.add(tick)
    refresh()
    if (!timer) timer = setInterval(refresh, 20000)
    return () => { subs.delete(tick); if (!subs.size) { clearInterval(timer); timer = null } }
  }, [key])
  return statusOf
}

// Sample profiles on the website: their "online" comes from the server, never from the file.
export function useLiveProfiles(people) {
  usePresence((people || []).map((p) => p.uid))
  for (const p of people || []) { p.status = statusOf(p.uid); p.online = p.status === 'online' }
  return people
}

export const STATUS_TEXT = { online: 'Online now', busy: 'Busy in a chat', offline: 'Offline' }

export function StatusDot({ status: st, label = false }) {
  return (
    <span className={`presence presence-${st}`} title={STATUS_TEXT[st]}>
      <span className="presence-dot" aria-hidden="true" />{label && STATUS_TEXT[st]}
    </span>
  )
}
