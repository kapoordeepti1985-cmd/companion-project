import { detailsAllowed } from '@shared/consent.js'
import { useAuth } from '@shared/auth.jsx'
import { SaveButton } from './Saved.jsx'
import { brandSettings } from '@shared/brand.js'
import { StatusDot, usePresence } from '@shared/presence.jsx'
import PlacePicker, { EMPTY_PLACE } from './PlacePicker.jsx'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { get, post } from '@shared/api.js'
import { dayLabel, hhmmPlus, indiaDay, rupees, when } from '@shared/format.js'
import { SafetyButton } from '@shared/Safety.jsx'
import { Calendar } from '@shared/Calendar.jsx'
import { Avatar, Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import { CHAT_PACKS, RechargeModal } from './Wallet.jsx'

export default function CompanionDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const [c, err] = useLoad(() => get(`/companions/${id}`), [id])
  const statusOf = usePresence([id])
  const { user } = useAuth()
  const clickedRef = useRef(null)
  useEffect(() => {
    if (!c || clickedRef.current === id) return
    clickedRef.current = id
    post(`/profiles/${encodeURIComponent(id)}/click`, { app: 'companion', profile_name: c.profile?.display_name || '', source: 'explore', details: detailsAllowed() }).catch(() => {})
  }, [c, id])
  if (err) return <Err>{err}</Err>
  if (!c) return <Loading />
  // came from "Send a booking request" on the public profile: scroll to the form
  if (typeof window !== 'undefined' && window.location.hash === '#book') setTimeout(() => document.getElementById('book')?.scrollIntoView({ behavior: 'smooth' }), 300)
  const p = c.profile || {}
  return (
    <div className="stack">
      <div className="card">
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <Avatar src={p.cover_photo} name={p.display_name} size={96} />
          <div style={{ flex: 1 }}>
            <div className="spread">
              <h1 style={{ margin: 0 }}>{p.display_name}{p.age ? `, ${p.age}` : ''} {p.is_verified && <span title="Verified" className="ok">✓</span>}</h1>
              <SafetyButton userId={id} name={p.display_name} onBlocked={() => nav('/')} />
            </div>
            <div className="row" style={{ gap: '.6rem' }}><StatusDot status={statusOf(id)} label />{user?.role === 'seeker' && <SaveButton id={id} name={p.display_name} />}</div>
            <p className="muted">{p.city}{p.languages?.length ? ` · Speaks ${p.languages.join(', ')}` : ''}</p>
            <p><b>{rupees(c.hourly_rate_paise)}</b> an hour · {c.min_hours} to {c.max_hours} hours ·{' '}
              {c.chat_rate_paise ? <><b>{rupees(c.chat_rate_paise)}</b>/min chat · </> : null}
              {c.rating_avg ? `★ ${c.rating_avg.toFixed(1)} (${c.rating_count})` : 'No reviews yet'}</p>
          </div>
        </div>
        {p.bio && <p>{p.bio}</p>}
        <div>{c.services.map((s) => <span key={s.slug} className="tag">{s.name}</span>)}</div>
        {!p.is_fake && !brandSettings().hide_ai_chat && <ProfileAiChat id={id} name={p.display_name} />}
        <MessageButton id={id} name={p.display_name} chatRate={c.chat_rate_paise} isAi={Boolean(p.is_fake)} />
      </div>
      {c.accepting ? <div id="book"><BookingForm companion={c} id={id} /></div> : <div className="card muted">{p.display_name} isn't taking bookings right now.</div>}
      <div className="card">
        <h2>Reviews</h2>
        {c.reviews.length === 0 && <p className="muted">No reviews yet.</p>}
        {c.reviews.map((r, i) => (
          <div key={i} style={{ borderBottom: '1px solid var(--line)', padding: '.5rem 0' }}>
            <b>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</b> <span className="muted small">{when(r.created_at, { timeStyle: undefined })}</span>
            {r.body && <p style={{ margin: '.25rem 0 0' }}>{r.body}</p>}
          </div>
        ))}
      </div>
    </div>
  )
}

function ProfileAiChat({ id, name }) {
  const nav = useNavigate()
  const act = useAction()
  return (
    <div className="card" style={{ marginTop: '1rem' }}>
      <b>AI chat with {name}</b>
      <p className="muted small">This is an AI simulation inspired by public profile details, not the real person.</p>
      <button className="ghost small" disabled={act.busy} onClick={() => act.run(async () => {
        await post(`/ai/profile-simulations/${id}`)
        nav(`/saathi-chat/${id}`)
      })}>{act.busy ? 'Opening AI chat…' : `Chat with AI ${name}`}</button>
      <Err>{act.error}</Err>
    </div>
  )
}

// Chat: for AI accounts, automatically opens the AI chat page (/saathi-chat/:id) without charging.
// For real companions, opens the per-minute paid chat room (/chats/:conversation_id).
function MessageButton({ id, name, chatRate, isAi }) {
  const nav = useNavigate()
  const act = useAction()
  const [params] = useSearchParams()
  const [ask, setAsk] = useState(false)
  const go = async () => {
    if (isAi) {
      await post(`/ai/profile-simulations/${id}`)
      return nav(`/saathi-chat/${id}`)
    }
    const r = await post('/conversations/direct', { user_id: id })
    nav(`/chats/${r.conversation_id}`)
  }
  const open = () => act.run(async () => {
    if (isAi) return go()
    const w = await get('/wallet/me')
    if (chatRate && w.available_paise < chatRate) return setAsk(true)
    await go()
  })
  // came from "Message" on the public profile: carry on straight away (once)
  const opened = useRef(false)
  useEffect(() => { if (params.get('go') === 'message' && !opened.current) { opened.current = true; open() } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div style={{ marginTop: '.8rem' }}>
      <button type="button" disabled={act.busy} onClick={open}>
        {act.busy ? 'Opening chat…' : isAi ? `💬 Chat with ${name}` : `💬 Chat with ${name}${chatRate ? ` · ${rupees(chatRate)}/min` : ''}`}
      </button>
      <span className="small muted" style={{ marginLeft: '.6rem' }}>
        {isAi
          ? 'Free AI chat inspired by public profile details.'
          : 'Paid per minute from your wallet. Free while a booking with her is confirmed.'}
      </span>
      <Err>{act.error}</Err>
      {ask && !isAi && (
        <RechargeModal title={`Chat with ${name}`} rate={chatRate} amounts={CHAT_PACKS} onClose={() => setAsk(false)}
          intro={<p style={{ margin: 0 }}>Chatting with <b>{name}</b> costs <b>{rupees(chatRate)} a minute</b>. You only pay for the minutes you chat, after she accepts.</p>}
          onDone={() => { setAsk(false); act.run(go) }} />
      )}
    </div>
  )
}

// The cancellation rules, with this booking's amounts, right where they confirm.
function RefundRules({ policy, total }) {
  const p = policy || { full_refund_hours: 24, late_refund_percent: 50 }
  return (
    <div className="refund-rules">
      <b>If plans change</b>
      <table className="cost-table"><tbody>
        <tr><td>You cancel {p.full_refund_hours}+ hours before the start</td><td>{rupees(total)} back (100%)</td></tr>
        <tr><td>You cancel less than {p.full_refund_hours} hours before</td><td>{rupees(Math.floor(total * p.late_refund_percent / 100))} back ({p.late_refund_percent}%)</td></tr>
        <tr><td>She cancels, declines or doesn&apos;t answer</td><td>{rupees(total)} back (100%)</td></tr>
      </tbody></table>
      <span className="small muted">Refunds go back to your wallet. <Link to="/pricing">Full rules</Link></span>
    </div>
  )
}

function BookingForm({ companion, id }) {
  const nav = useNavigate()
  const today = indiaDay(0)
  const lastDay = indiaDay(60)   // bookings open up to 60 days ahead
  const [day, setDay] = useState(today)
  const [service, setService] = useState(companion.services[0]?.slug || '')
  const [start, setStart] = useState(null)
  const [hours, setHours] = useState(companion.min_hours)
  const [place, setPlace] = useState(EMPTY_PLACE)
  const [note, setNote] = useState('')
  const [publicOk, setPublicOk] = useState(false)
  const [filmingOk, setFilmingOk] = useState(false)
  const [slots, slotErr] = useLoad(() => get(`/companions/${id}/slots?day=${day}`), [id, day])
  const [wallet, , reloadWallet] = useLoad(() => get('/wallet/me'))
  const act = useAction()

  const svc = companion.services.find((s) => s.slug === service)
  const rules = svc?.rules || {}
  const free = new Set(slots?.free_starts || [])
  // a start works only if every 30-minute block up to the end is free
  const fits = (s, h) => Array.from({ length: h * 2 }, (_, i) => hhmmPlus(s, i / 2)).every((t) => free.has(t))
  const hourOptions = Array.from({ length: companion.max_hours - companion.min_hours + 1 }, (_, i) => companion.min_hours + i)

  const [confirm, setConfirm] = useState(false)
  const [topUp, setTopUp] = useState(null)
  const total = companion.hourly_rate_paise * hours
  const name = companion.profile?.display_name || 'the companion'
  const submit = (e) => { e.preventDefault(); reloadWallet(); setConfirm(true) }   // first: tell them what it costs (fresh balance)
  const send = () => {
    act.run(async () => {
      const b = await post('/bookings', {
        companion_id: id, activity_slug: service, day, start, hours, ...placeBody(place), note: note || null,
        public_place_confirmed: publicOk, filming_ok: filmingOk,
      })
      setConfirm(false)
      nav(`/my-bookings/${b.booking_id}`)
    })
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <h2>Book {companion.profile?.display_name}</h2>
      <label>Service
        <select value={service} onChange={(e) => { setService(e.target.value); setStart(null) }}>
          {companion.services.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
        </select>
      </label>
      {svc?.note && <p className="small warn">{svc.note}</p>}
      <div className="book-when">
        <div>
          <b className="book-label">Day</b>
          <Calendar value={day} min={today} max={lastDay} today={today} onChange={(d) => { setDay(d); setStart(null) }} />
        </div>
        <div className="book-times">
          <label>How long
            <select value={hours} onChange={(e) => { setHours(Number(e.target.value)); setStart(null) }}>
              {hourOptions.map((h) => <option key={h} value={h}>{h} hour{h > 1 ? 's' : ''}</option>)}
            </select>
          </label>
          <b className="book-label">Start time on {dayLabel(day)}</b> <span className="muted small">(India time)</span>
          {slotErr ? <Err>{slotErr}</Err> : !slots ? <Loading /> : (() => {
            const ok = slots.free_starts.filter((s) => fits(s, hours))
            if (!ok.length) return <p className="muted">No free times on this day for {hours} hour{hours > 1 ? 's' : ''}. Pick another day.</p>
            const parts = [['Morning', (s) => s < '12:00'], ['Afternoon', (s) => s >= '12:00' && s < '17:00'], ['Evening', (s) => s >= '17:00']]
            return parts.map(([name, test]) => {
              const list = ok.filter(test)
              return list.length ? (
                <div key={name} className="time-group">
                  <span className="time-group-name">{name}</span>
                  <div className="slots">
                    {list.map((s) => <button type="button" key={s} className={s === start ? 'slot on' : 'slot'} onClick={() => setStart(s)}>{s}</button>)}
                  </div>
                </div>
              ) : null
            })
          })()}
        </div>
      </div>
      <PlacePicker value={place} onChange={setPlace} />
      <label style={{ fontWeight: 400 }}><input type="checkbox" checked={publicOk} onChange={(e) => setPublicOk(e.target.checked)} required />
        This is a public place, and I want platonic company only.</label>
      {rules.needs_filming_consent && (
        <label style={{ fontWeight: 400 }}><input type="checkbox" checked={filmingOk} onChange={(e) => setFilmingOk(e.target.checked)} required />
          I agree to filming for Reels or YouTube, and the companion must agree too.</label>
      )}
      <label>Message to the companion (optional)<textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {start && <p><b>{start} to {hhmmPlus(start, hours)}</b> ({hours} hour{hours > 1 ? 's' : ''}) on {dayLabel(day)} · Total <b>{rupees(companion.hourly_rate_paise * hours)}</b> ({hours} × {rupees(companion.hourly_rate_paise)})</p>}
      <button disabled={act.busy || !start || !service}>Continue →</button>
      {confirm && (() => {
        const have = wallet?.available_paise || 0
        const short = total - have
        return (
          <Modal title="Booking cost" onClose={() => setConfirm(false)}>
            <div className="stack">
              <p style={{ margin: 0 }}>Booking <b>{name}</b> for <b>{svc?.name}</b> will cost you <b>{rupees(total)}</b>.</p>
              <table className="cost-table"><tbody>
                <tr><td>When</td><td>{dayLabel(day)}, {start} to {hhmmPlus(start, hours)}</td></tr>
                <tr><td>Rate</td><td>{rupees(companion.hourly_rate_paise)} an hour × {hours} hour{hours > 1 ? 's' : ''}</td></tr>
                <tr className="total"><td>Total</td><td>{rupees(total)}</td></tr>
                <tr><td>Your wallet</td><td>{rupees(have) || '₹0'}</td></tr>
              </tbody></table>
              <RefundRules policy={companion.refund_policy} total={total} />
              {short > 0 ? (
                <>
                  <p className="need-plan" style={{ margin: 0 }}>{rupees(total)} − {rupees(have) || '₹0'} in your wallet = add <b>{rupees(short)}</b> to send this request.
                    {short < 5000 && <> The smallest recharge is ₹50, so ₹50 will be added.</>}</p>
                  <button onClick={() => setTopUp(Math.max(5000, short))}>Add {rupees(Math.max(5000, short))} and continue</button>
                </>
              ) : (
                <>
                  <p className="small muted" style={{ margin: 0 }}>Booking confirmation from <b>{name}</b> will be pending—once approved, you will get an email. <b>{rupees(total)}</b> will be blocked from your wallet for 24 hours for approval. If not approved in 24 hours, the booking will be rejected automatically and the amount will be returned to your wallet.</p>
                  <button disabled={act.busy} onClick={send}>{act.busy ? 'Sending…' : `Confirm and send request · ${rupees(total)}`}</button>
                </>
              )}
              <Err>{act.error}</Err>
              <button type="button" className="ghost" onClick={() => setConfirm(false)}>Cancel</button>
            </div>
          </Modal>
        )
      })()}
      {topUp && (
        <RechargeModal title={`Add ${rupees(topUp)} for this booking`} amounts={[topUp]}
          intro={<p style={{ margin: 0 }}>{rupees(companion.hourly_rate_paise)} an hour × {hours} hour{hours > 1 ? 's' : ''} = <b>{rupees(total)}</b>. Your wallet has {rupees(wallet?.available_paise) || '₹0'}, so you need <b>{rupees(topUp)}</b> more.</p>}
          onClose={() => setTopUp(null)} onDone={() => { setTopUp(null); reloadWallet() }} />
      )}
      <Err>{act.error}</Err>
    </form>
  )
}

// what the server takes (state and district come from the pincode on the server)
function placeBody(p) {
  const keys = ['place_name', 'place_address', 'place_area', 'place_landmark', 'place_city', 'place_pincode', 'place_google_id', 'place_lat', 'place_lon']
  return Object.fromEntries(keys.map((k) => [k, typeof p[k] === 'string' ? p[k].trim() : p[k]]))
}
