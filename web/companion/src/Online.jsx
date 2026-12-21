// The Online switch (top bar, for everyone in Saathi) and the incoming chat request pop-up (companions).
// A companion shows as online only while her switch is on AND the app is open; people who book can hide too.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get, post, put } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { rupees } from '@shared/format.js'
import * as ws from '@shared/ws.js'

let audio = null   // browsers only allow sound after a click, so the switch click unlocks it
function unlockSound() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume() } catch { audio = null }
}
function ring() {
  if (!audio) return
  try {
    const t = audio.currentTime
    for (const [at, f] of [[0, 880], [0.18, 1175]]) {
      const o = audio.createOscillator(); const g = audio.createGain()
      o.frequency.value = f; o.type = 'sine'
      g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(0.25, t + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.16)
      o.connect(g).connect(audio.destination); o.start(t + at); o.stop(t + at + 0.18)
    }
  } catch { /* no sound */ }
}

export function OnlineSwitch() {
  const { user } = useAuth()
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => get('/chat/availability').then(setSt).catch(() => {}), [])
  useEffect(() => {
    load()
    const t = setInterval(load, 20000)
    const off = ws.subscribe((ev) => {
      if (ev.type === 'availability' || ev.type === 'session' || ev.type === 'chat_request' || ev.type === 'chat_request_closed') load()
    })
    return () => { clearInterval(t); off() }
  }, [load])
  if (!st) return null
  const isCompanion = user?.role === 'companion'
  const flip = async () => {
    unlockSound()
    if (!st.online && isCompanion && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {})
    }
    setBusy(true)
    try { setSt(await put('/chat/availability', { online: !st.online })) } finally { setBusy(false) }
  }
  const isBusy = st.online && st.status === 'busy'
  const label = isBusy ? 'Busy' : st.online ? 'Online' : 'Offline'
  const tip = isCompanion
    ? (st.online ? 'You can get paid chat requests. Keep the app open. Click to go offline.' : 'Go online to get paid chat requests.')
    : (st.online ? 'Companions can see you are online. Click to hide.' : 'You appear offline. Click to show you are online.')
  return (
    <button type="button" className={`online-switch ${isBusy ? 'busy' : st.online ? 'on' : ''}`} role="switch" aria-checked={st.online}
      onClick={flip} disabled={busy} title={tip}>
      <span className="track" aria-hidden="true" />{label}
    </button>
  )
}

// Companions: a ringing pop-up for each chat request, with a countdown. Accept opens the chat.
export function ChatRequests() {
  const nav = useNavigate()
  const [reqs, setReqs] = useState([])
  const [, setNow] = useState(0)
  const [err, setErr] = useState(null)
  const skew = useRef(0)
  const take = useCallback((list) => {
    if (list[0]?.server_time) skew.current = new Date(list[0].server_time).getTime() - Date.now()
    setReqs(list)
  }, [])
  const load = useCallback(() => get('/chat/requests').then(take).catch(() => {}), [take])
  useEffect(() => {
    load()
    return ws.subscribe((ev) => {
      if (ev.type === 'chat_request') {
        skew.current = new Date(ev.server_time).getTime() - Date.now()
        setReqs((r) => [...r.filter((x) => x.conversation_id !== ev.conversation_id), ev])
        if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
          try { new Notification(`${ev.from_name} wants to chat`, { body: `${rupees(ev.rate_paise)}/min. Accept within a minute.`, tag: ev.session_id }) } catch { /* ignore */ }
        }
      }
      if (ev.type === 'chat_request_closed') setReqs((r) => r.filter((x) => x.conversation_id !== ev.conversation_id))
    })
  }, [load])
  useEffect(() => {
    if (!reqs.length) return undefined
    ring()
    const t = setInterval(() => setNow(Date.now()), 1000)
    const r = setInterval(ring, 2500)
    return () => { clearInterval(t); clearInterval(r) }
  }, [reqs.length])
  const r = reqs[0]
  if (!r) return null
  const left = Math.max(0, Math.round((new Date(r.expires_at).getTime() - (Date.now() + skew.current)) / 1000))
  const drop = () => setReqs((x) => x.filter((y) => y.conversation_id !== r.conversation_id))
  const answer = async (how) => {
    setErr(null)
    try {
      await post(`/conversations/${r.conversation_id}/session/${how}`)
      drop()
      if (how === 'accept') nav(`/chats/${r.conversation_id}`)
    } catch (e) { setErr(e.message); if (/ended|ran out/i.test(e.message)) setTimeout(drop, 2500) }
  }
  return (
    <div className="chat-req-back" role="alertdialog" aria-modal="true" aria-labelledby="chat-req-title">
      <div className="chat-req">
        <span className="ring" aria-hidden="true">💬</span>
        <h2 id="chat-req-title">{r.from_name} wants to chat</h2>
        <p className="muted" style={{ margin: 0 }}>Paid chat at <b>{rupees(r.rate_paise)}/min</b>. The meter starts when you accept.</p>
        <div className={left <= 15 ? 'count low' : 'count'}>{left}s</div>
        {err && <p className="small" style={{ color: 'var(--bad)' }}>{err}</p>}
        <div className="row">
          <button className="decline" onClick={() => answer('decline')}>Decline</button>
          <button className="accept" onClick={() => answer('accept')}>Accept chat</button>
        </div>
        {reqs.length > 1 && <p className="small muted">{reqs.length - 1} more waiting</p>}
      </div>
    </div>
  )
}
