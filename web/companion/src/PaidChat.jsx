// Paid chat bar (above the message box): rate, wallet, Start / End, and a running timer that turns red
// in the last minute. The server takes one minute at a time from the wallet; this bar only shows it.
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get, post } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { rupees } from '@shared/format.js'
import { Err, useAction } from '@shared/ui.jsx'
import * as ws from '@shared/ws.js'

const fmt = (secs) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`

export default function PaidChatBar({ conv, onLock, tick }) {
  const { user } = useAuth()
  const id = conv.conversation_id
  const [st, setSt] = useState(null)
  const [offset, setOffset] = useState(0)
  const [, setNow] = useState(Date.now())
  const act = useAction()
  const take = (x) => { setSt(x); if (x?.server_time) setOffset(new Date(x.server_time).getTime() - Date.now()) }
  const load = useCallback(() => get(`/conversations/${id}/session`).then(take).catch(() => {}), [id])
  useEffect(() => { load() }, [load, tick])
  useEffect(() => ws.subscribe((ev) => {
    if ((ev.type === 'session' && ev.conversation_id === id) || (ev.type === 'notify' && ev.payload?.conversation_id === id)) load()
  }), [id, load])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const isSeeker = user?.role === 'seeker'
  const locked = !!(st?.paid_chat && isSeeker && !st.free && !st.active)
  useEffect(() => { onLock(locked ? 'Start the paid chat to send messages' : null) }, [locked]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!st || !st.paid_chat) return null
  const rate = rupees(st.rate_paise)
  const back = encodeURIComponent(`/chats/${id}`)
  if (st.free) return <div className="paid-bar free">🎟️ <span>Chat is free while your booking is confirmed.</span></div>
  if (!isSeeker) {
    return st.active
      ? <div className="paid-bar live">💬 <span><b>Paid chat running</b> · {rate}/min · you earn for every minute</span></div>
      : <div className="paid-bar"><span className="muted small">Your chat rate is {rate}/min. The meter runs while {conv.other_name} has a paid chat open.</span></div>
  }
  if (!st.active) {
    const can = st.minutes_left >= 1
    return (
      <div className="paid-bar">
        <div className="grow"><b>{rate}/min</b> <span className="muted small">· wallet {rupees(st.available_paise) || '₹0'} = {st.minutes_left} min</span>
          {!can && <div className="small" style={{ color: 'var(--bad)' }}>Not enough in your wallet for one minute.</div>}</div>
        {can
          ? <button disabled={act.busy} onClick={() => act.run(async () => take(await post(`/conversations/${id}/session/start`)))}>▶ Start chat</button>
          : <Link to={`/wallet?need=${st.rate_paise - st.available_paise}&back=${back}`}><button>Recharge to chat</button></Link>}
        <Err>{act.error}</Err>
      </div>
    )
  }
  const now = Date.now() + offset
  const secs = Math.max(0, Math.floor((new Date(st.paid_until).getTime() - now) / 1000)) + (st.minutes_left || 0) * 60
  const low = secs <= 60
  return (
    <div className={low ? 'paid-bar low' : 'paid-bar live'} role="status">
      <span className="paid-timer" aria-label={`${fmt(secs)} left`}>⏱ {fmt(secs)}</span>
      <div className="grow"><b>{rate}/min</b> <span className="small muted">· {st.minutes_billed} min so far</span>
        {low && <div className="small" style={{ color: 'var(--bad)' }}><b>Less than a minute left.</b> Recharge to keep chatting.</div>}</div>
      {low && <Link to={`/wallet?back=${back}`}><button>Recharge</button></Link>}
      <button className="ghost small" disabled={act.busy} onClick={() => act.run(async () => take(await post(`/conversations/${id}/session/end`)))}>End chat</button>
      <Err>{act.error}</Err>
    </div>
  )
}
