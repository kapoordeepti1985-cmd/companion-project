// Paid chat bar (above the message box). Like AstroTalk: the person sends a chat request when the companion is
// online; she has a minute to accept; then a running timer that turns red in the last minute. The server takes one
// minute at a time from the wallet and ends the chat if either person leaves; this bar only shows it.
import { useCallback, useEffect, useState } from 'react'
import { get, post } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { rupees } from '@shared/format.js'
import { Err, useAction } from '@shared/ui.jsx'
import * as ws from '@shared/ws.js'
import { StatusDot } from '@shared/presence.jsx'
import { CHAT_PACKS, RechargeModal } from './Wallet.jsx'

const fmt = (secs) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`

export default function PaidChatBar({ conv, onLock, tick }) {
  const { user } = useAuth()
  const id = conv.conversation_id
  const [st, setSt] = useState(null)
  const [offset, setOffset] = useState(0)
  const [, setNow] = useState(Date.now())
  const [ended, setEnded] = useState(null)
  const [ask, setAsk] = useState(false)
  const act = useAction()
  const take = (x) => { setSt(x); if (x?.server_time) setOffset(new Date(x.server_time).getTime() - Date.now()) }
  const load = useCallback(() => get(`/conversations/${id}/session`).then(take).catch(() => {}), [id])
  useEffect(() => { load() }, [load, tick])
  useEffect(() => ws.subscribe((ev) => {
    if (ev.type === 'session' && ev.conversation_id === id && ev.reason) setEnded({ reason: ev.reason, refunded: ev.refunded_paise })
    if (ev.type === 'session' && ev.conversation_id === id && ev.active) setEnded(null)
    if ((ev.type === 'session' && ev.conversation_id === id) || (ev.type === 'notify' && ev.payload?.conversation_id === id)) load()
  }), [id, load])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  useEffect(() => { const t = setInterval(load, 20000); return () => clearInterval(t) }, [load])   // her online status
  const isSeeker = user?.role === 'seeker'
  const locked = !!(st?.paid_chat && isSeeker && !st.free && !st.active)
  useEffect(() => { onLock(locked ? 'Send a chat request (she must be online) to send messages' : null) }, [locked]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!st || !st.paid_chat) return null
  const rate = rupees(st.rate_paise)
  const now = Date.now() + offset
  const other = conv.other_name || 'She'
  const why = ended && endText(ended, other, isSeeker)
  const recharge = ask && (
    <RechargeModal title={`Chat with ${other}`} rate={st.rate_paise} amounts={CHAT_PACKS} onClose={() => setAsk(false)}
      intro={<p style={{ margin: 0 }}>Chatting with <b>{other}</b> costs <b>{rate} a minute</b>.</p>}
      onDone={() => { setAsk(false); load() }} />
  )
  if (st.free) return <div className="paid-bar free">🎟️ <span>Chat is free while your booking is confirmed.</span></div>
  if (!isSeeker) {
    if (st.state === 'requested') {
      const left = Math.max(0, Math.round((new Date(st.request_expires_at).getTime() - now) / 1000))
      return (
        <div className="paid-bar waiting" role="status">
          <span className="grow"><b>{other} wants a paid chat</b> · {rate}/min · {left}s to answer</span>
          <button className="ghost small" disabled={act.busy} onClick={() => act.run(async () => take(await post(`/conversations/${id}/session/decline`)))}>Decline</button>
          <button disabled={act.busy} onClick={() => act.run(async () => take(await post(`/conversations/${id}/session/accept`)))}>Accept chat</button>
          <Err>{act.error}</Err>
        </div>
      )
    }
    return st.active
      ? <div className="paid-bar live">💬 <span><b>Paid chat running</b> · {rate}/min · you earn for every minute. Stay on this page: if you leave for 30 seconds the chat ends and the minute is refunded.</span></div>
      : <div className="paid-bar">{why && <div className="small" style={{ width: '100%' }}>{why}</div>}<span className="muted small">Your chat rate is {rate}/min. People can send you a paid chat request while your <b>Online</b> switch (top bar) is on and the app is open. You are <b>{st.my_status}</b>.</span></div>
  }
  if (st.state === 'requested') {
    const left = Math.max(0, Math.round((new Date(st.request_expires_at).getTime() - now) / 1000))
    return (
      <div className="paid-bar waiting" role="status">
        <span className="paid-timer">⏳ {left}s</span>
        <div className="grow"><b>Waiting for {other} to accept…</b> <span className="small muted">· {rate}/min. Nothing is charged until she accepts.</span></div>
        <button className="ghost small" disabled={act.busy} onClick={() => act.run(async () => take(await post(`/conversations/${id}/session/end`)))}>Cancel</button>
        <Err>{act.error}</Err>
        {recharge}
      </div>
    )
  }
  if (!st.active) {
    const can = st.minutes_left >= 1
    const cs = st.companion_status
    return (
      <div className="paid-bar">
        {why && <div className="small" style={{ width: '100%' }}>{why}</div>}
        <div className="grow"><b>{rate}/min</b> <span className="muted small">· wallet {rupees(st.available_paise) || '₹0'} = {st.minutes_left} min</span>
          {' '}<StatusDot status={cs} label />
          {!can && <div className="small" style={{ color: 'var(--bad)' }}>Not enough in your wallet for one minute.</div>}
          {can && cs !== 'online' && <div className="small muted">{cs === 'busy' ? `${other} is in another chat. Try again in a few minutes.` : `${other} is offline. Try again when she's online.`}</div>}</div>
        {!can
          ? <button onClick={() => setAsk(true)}>Add money to chat</button>
          : <button disabled={act.busy || cs !== 'online'} onClick={() => act.run(async () => { setEnded(null); take(await post(`/conversations/${id}/session/start`)) })}>💬 Request chat</button>}
        <Err>{act.error}</Err>
        {recharge}
      </div>
    )
  }
  const secs = Math.max(0, Math.floor((new Date(st.paid_until).getTime() - now) / 1000)) + (st.minutes_left || 0) * 60
  const low = secs <= 60
  return (
    <div className={low ? 'paid-bar low' : 'paid-bar live'} role="status">
      <span className="paid-timer" aria-label={`${fmt(secs)} left`}>⏱ {fmt(secs)}</span>
      <div className="grow"><b>{rate}/min</b> <span className="small muted">· {st.minutes_billed} min so far</span>
        {low && <div className="small" style={{ color: 'var(--bad)' }}><b>Less than a minute left.</b> Recharge to keep chatting.</div>}</div>
      {low && <button onClick={() => setAsk(true)}>Recharge</button>}
      {recharge}
      <button className="ghost small" disabled={act.busy} onClick={() => act.run(async () => take(await post(`/conversations/${id}/session/end`)))}>End chat</button>
      <Err>{act.error}</Err>
    </div>
  )
}

function endText({ reason, refunded }, other, isSeeker) {
  const t = {
    declined: isSeeker ? `${other} couldn't take the chat right now. Nothing was charged.` : 'You declined the chat request.',
    missed: isSeeker ? `${other} didn't answer within a minute. Nothing was charged.` : 'You missed this chat request.',
    cancelled: isSeeker ? 'Request cancelled. Nothing was charged.' : 'They cancelled the chat request.',
    companion_left: isSeeker ? `${other} left the chat, so it ended.${refunded ? ` ${rupees(refunded)} for the running minute is back in your wallet.` : ''}` : 'The chat ended because you left. The running minute was refunded.',
    seeker_left: isSeeker ? 'The chat ended because you left the page.' : `${other} left, so the chat ended.`,
    balance: isSeeker ? 'The chat ended: your wallet ran out.' : 'The chat ended: their wallet ran out.',
    idle: 'The chat ended after 5 minutes without messages.',
    ended: 'The paid chat has ended.',
  }[reason]
  return t ? <span>ℹ️ {t}</span> : null
}
