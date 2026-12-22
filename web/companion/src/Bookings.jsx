import { mapsLink } from '@shared/maps.js'
import { useState } from 'react'
import { site } from './site.js'
import { Link, useParams } from 'react-router-dom'
import { get, post } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { rupees, statusText, when } from '@shared/format.js'
import { Avatar, Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import { payWithRazorpay } from '@shared/razorpay.js'
import { TestCard } from './Membership.jsx'

const ACTIVE = ['requested', 'accepted', 'paid', 'in_progress', 'disputed']

const STATUS_TONE = {
  requested: 'brand',
  accepted: 'warn',
  paid: 'ok',
  in_progress: 'ok',
  completed: 'ok',
  disputed: 'bad',
  cancelled: 'neutral',
  declined: 'neutral',
  expired: 'neutral',
}

export default function Bookings() {
  const { user } = useAuth()
  const [rows, err] = useLoad(() => get('/bookings'))
  const [tab, setTab] = useState('upcoming')
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  const sorted = rows.slice().sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const upcoming = sorted.filter((b) => ACTIVE.includes(b.status))
  const past = sorted.filter((b) => !ACTIVE.includes(b.status)).reverse()
  const shown = tab === 'upcoming' ? upcoming : tab === 'past' ? past : [...upcoming, ...past]
  const isCompanion = user?.role === 'companion'

  return (
    <div className="bk-wrap">
      <div className="bk-head">
        <div>
          <h1>My bookings</h1>
          <p>{isCompanion ? 'Manage upcoming plans and past sessions with seekers.' : 'Track your upcoming plans, requests, and past sessions.'}</p>
        </div>
        {!isCompanion && <Link to="/"><button type="button">Explore companions →</button></Link>}
      </div>

      <div className="bk-stats">
        <div className="bk-stat"><b>{upcoming.length}</b><span>Upcoming</span></div>
        <div className="bk-stat"><b>{past.length}</b><span>Past</span></div>
        <div className="bk-stat"><b>{rows.length}</b><span>Total</span></div>
      </div>

      <div className="bk-tabs" role="tablist" aria-label="Filter bookings">
        {[['upcoming', 'Upcoming', upcoming.length], ['past', 'Past', past.length], ['all', 'All', rows.length]].map(([k, label, cnt]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k}
            className={tab === k ? 'bk-tab on' : 'bk-tab'} onClick={() => setTab(k)}>
            {label} <span className="bk-tab-cnt">{cnt}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="bk-empty">
          <div className="bk-empty-icon" aria-hidden="true">📅</div>
          <h3>{tab === 'past' ? 'No past bookings yet' : 'No upcoming bookings'}</h3>
          <p>{tab === 'past'
            ? 'Completed and cancelled bookings will appear here.'
            : isCompanion
              ? 'New booking requests from seekers will show up here.'
              : 'Find a companion for coffee, a walk, an event, or a city tour.'}</p>
          {!isCompanion && tab !== 'past' && (
            <Link to="/" style={{ marginTop: '.35rem' }}><button type="button" className="small">Browse companions</button></Link>
          )}
        </div>
      ) : (
        <div className="bk-list">
          {shown.map((b) => <Row key={b.booking_id} b={b} />)}
        </div>
      )}
    </div>
  )
}

function Row({ b }) {
  const needsPay = b.status === 'accepted' && b.my_role === 'seeker'
  const tone = needsPay ? 'warn' : (STATUS_TONE[b.status] || 'neutral')
  const label = needsPay ? 'Pay to confirm' : (statusText[b.status] || b.status)
  return (
    <Link to={`/my-bookings/${b.booking_id}`} className="bk-card">
      <div className="bk-main">
        <Avatar src={b.other?.cover_photo} name={b.other?.display_name} size={52} />
        <div className="bk-info">
          <div className="bk-title">{b.activity_name} <span className="muted" style={{ fontWeight: 400 }}>with</span> {b.other?.display_name}</div>
          <div className="bk-meta">{when(b.starts_at)}{b.place_name ? ` · 📍 ${b.place_name}` : ''}</div>
        </div>
      </div>
      <div className="bk-right">
        <div className="bk-price">{rupees(b.my_role === 'companion' ? b.payout_paise : b.amount_paise)}</div>
        <span className={`bk-pill ${tone}`}>{label}</span>
      </div>
    </Link>
  )
}

export function BookingDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const [b, err, reload, setB] = useLoad(() => get(`/bookings/${id}`), [id])
  const act = useAction()
  const [modal, setModal] = useState(null)
  const [msg, setMsg] = useState(null)
  if (err) return <Err>{err}</Err>
  if (!b) return <Loading />
  const isSeeker = b.my_role === 'seeker'
  const other = b.other || {}
  const startsIn = (new Date(b.starts_at) - Date.now()) / 3600000
  const doPost = (path, body = {}, after) => act.run(async () => { const r = await post(path, body); setB(r.booking || r); after?.(r) })

  return (
    <div className="stack">
      <div className="card">
        <div className="spread">
          <h1 style={{ margin: 0 }}>{b.activity_name}</h1>
          <span className="tag">{statusText[b.status]}</span>
        </div>
        <div className="row" style={{ marginTop: '.5rem' }}>
          <Avatar src={other.cover_photo} name={other.display_name} size={56} />
          <div>
            <b>{isSeeker ? 'Companion' : 'Booked by'}: {other.display_name}</b> {other.is_verified && '✓'}
            <div className="muted small">{when(b.starts_at)} to {when(b.ends_at, { dateStyle: undefined })}</div>
            <div className="small place-line">📍 <b>{b.place_name}</b>{fullAddress(b) && <>, {fullAddress(b)}</>}
              {b.place_landmark && <span className="muted"> · Landmark: {b.place_landmark}</span>}{' '}
              <a href={mapsLink(b)} target="_blank" rel="noopener noreferrer">Open in Google Maps ↗</a></div>
          </div>
        </div>
        <p>
          {isSeeker ? <>Total <b>{rupees(b.amount_paise)}</b></> : <>You get <b>{rupees(b.payout_paise)}</b> ({rupees(b.amount_paise)} paid by the customer)</>}
        </p>
        {b.note && <p className="muted">“{b.note}”</p>}
        {b.service_note && <p className="small warn">{b.service_note}</p>}
        {b.cancel_reason && <p className="muted small">Reason: {b.cancel_reason}</p>}
        <div className="row">
          {b.conversation_id && <Link to={`/chats/${b.conversation_id}`}><button className="ghost small">Chat</button></Link>}
          {isSeeker && <Link to={`/c/${b.companion_id}`}><button className="ghost small">Profile</button></Link>}
        </div>
      </div>

      {/* companion: answer the request */}
      {!isSeeker && b.status === 'requested' && b.accept_by && <div className="card hold-note"><b>Please accept or decline by {when(b.accept_by)}.</b> <span className="small">After that the request is turned down automatically. The customer's {rupees(b.amount_paise)} is already held, so you are paid if you accept.</span></div>}
      {!isSeeker && b.status === 'requested' && (
        <div className="card stack">
          <h2>New request</h2>
          <p className="muted">Accept only if you're free and comfortable with the place. The customer then has until the payment deadline to pay.</p>
          <AcceptControls b={b} busy={act.busy}
            onAccept={(filming_ok) => doPost(`/bookings/${id}/accept`, { filming_ok })}
            onDecline={() => doPost(`/bookings/${id}/decline`, { reason: prompt('Reason (optional)') || null })} />
        </div>
      )}

      {isSeeker && b.status === 'requested' && (
        <div className="card hold-note">
          <b>⏳ Booking confirmation from {other.display_name} is pending.</b>
          <p className="small" style={{ margin: '.35rem 0 0' }}>Once approved, you will get an email. <b>{rupees(b.amount_paise)}</b> is blocked from your wallet for 24 hours for approval{b.accept_by ? ` (until ${when(b.accept_by)})` : ''}. If not approved within 24 hours, the booking will be rejected automatically and {rupees(b.amount_paise)} will be returned to your wallet.</p>
        </div>
      )}
      {isSeeker && b.status === 'accepted' && <PayPanel id={id} onPaid={reload} />}
      {!isSeeker && b.status === 'accepted' && <div className="card muted">Waiting for the customer to pay{b.pay_by ? ` by ${when(b.pay_by)}` : ''}. The booking is confirmed once payment is checked.</div>}
      {!isSeeker && ['paid', 'in_progress', 'completed'].includes(b.status) && <PayoutPanel id={id} />}

      {/* on the day */}
      {(b.status === 'paid' || b.status === 'in_progress') && (
        <div className="card stack">
          <h2>On the day</h2>
          <p className="muted small">Meet only at the booked public place. Check in when you meet and check out when you finish.</p>
          <div className="row">
            {b.status === 'paid' && <button disabled={act.busy || startsIn > 0.5} onClick={() => doPost(`/bookings/${id}/checkin`, { kind: 'start' })}
              title={startsIn > 0.5 ? 'Opens 30 minutes before the start' : ''}>Check in: we've met</button>}
            {b.status === 'in_progress' && <button disabled={act.busy} onClick={() => doPost(`/bookings/${id}/checkin`, { kind: 'end' })}>Check out: we're done</button>}
            <button className="ghost" disabled={act.busy} onClick={() => act.run(async () => setModal({ share: (await get(`/bookings/${id}/share-text`)).text }))}>Share with a friend</button>
            <button className="sos" disabled={act.busy} onClick={() => setModal({ sos: true })}>SOS</button>
          </div>
        </div>
      )}

      {/* cancel, dispute, review */}
      <div className="card stack">
        {['requested', 'accepted', 'paid'].includes(b.status) && (
          <div>
            <button className="ghost" disabled={act.busy} onClick={() => setModal({ cancel: true })}>Cancel booking</button>
          </div>
        )}
        {['paid', 'in_progress', 'completed'].includes(b.status) && startsIn < 0 && (
          <div><button className="ghost" disabled={act.busy} onClick={() => setModal({ dispute: true })}>Report a problem with this booking</button></div>
        )}
        {b.status === 'completed' && <Review id={id} name={other.display_name} />}
        {b.status === 'disputed' && <p className="muted">Our team is looking at this booking. Any payout is on hold until it's settled.</p>}
        {msg && <p className="ok">{msg}</p>}
        <Err>{act.error}</Err>
      </div>

      {modal?.share && (
        <Modal title="Share your plans" onClose={() => setModal(null)}>
          <p>{modal.share}</p>
          <div className="row">
            <button onClick={() => navigator.clipboard?.writeText(modal.share)}>Copy</button>
            {navigator.share && <button className="ghost" onClick={() => navigator.share({ text: modal.share })}>Share</button>}
          </div>
        </Modal>
      )}
      {modal?.sos && (
        <Modal title="Are you safe?" onClose={() => setModal(null)}>
          <p><b>If you're in danger, call 112 now.</b> Women's helpline: 181.</p>
          <div className="row">
            <a href="tel:112"><button className="sos">Call 112</button></a>
            <button className="ghost" disabled={act.busy} onClick={() => act.run(async () => {
              const pos = await new Promise((res) => navigator.geolocation ? navigator.geolocation.getCurrentPosition((p) => res(p.coords), () => res(null), { timeout: 5000 }) : res(null))
              const r = await post(`/bookings/${id}/checkin`, { kind: 'sos', lat: pos?.latitude, lon: pos?.longitude })
              setModal(null); setMsg(`Our team has been alerted. ${r.call}`)
            })}>Alert the {site.brand} team</button>
          </div>
        </Modal>
      )}
      {modal?.cancel && (
        <ReasonModal title="Cancel this booking?" button="Cancel booking" busy={act.busy}
          note={b.status === 'paid' ? (isSeeker
            ? (startsIn >= 24 ? 'You get a full refund because it is more than 24 hours away.' : 'It starts within 24 hours, so you get a 50% refund.')
            : 'The customer gets a full refund.') : null}
          onClose={() => setModal(null)}
          onSubmit={(reason) => doPost(`/bookings/${id}/cancel`, { reason }, (r) => {
            setModal(null)
            if (r.refund_paise) setMsg(`Cancelled. A refund of ${rupees(r.refund_paise)} goes back the way you paid (your wallet, or your card or bank through Razorpay).`)
          })} />
      )}
      {modal?.dispute && (
        <ReasonModal title="What went wrong?" button="Send to the team" required busy={act.busy}
          note="For example, they didn't come, they left early, or they asked for something not allowed. We'll hold the payout while we look."
          onClose={() => setModal(null)} onSubmit={(reason) => doPost(`/bookings/${id}/dispute`, { reason }, () => setModal(null))} />
      )}
      {b.events?.length > 0 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>History</h2>
          <ul className="tx-list">{b.events.map((e) => (
            <li key={e.event_id}><span className="tx-ico" aria-hidden="true">•</span>
              <div className="tx-main"><b>{statusText[e.to_status] || e.to_status}</b><span className="muted small">{when(e.at)}{e.note ? ` · ${e.note}` : ''}</span></div></li>
          ))}</ul>
        </div>
      )}
      <p className="small muted">Booking reference {b.booking_id.slice(0, 8)} · {user.email}</p>
    </div>
  )
}

function AcceptControls({ b, busy, onAccept, onDecline }) {
  const [filming, setFilming] = useState(false)
  const needsFilming = b.activity_slug === 'reels_youtube_costar'
  return (
    <>
      {needsFilming && (
        <label style={{ fontWeight: 400 }}><input type="checkbox" checked={filming} onChange={(e) => setFilming(e.target.checked)} />I agree to be filmed for Reels or YouTube</label>
      )}
      <div className="row">
        <button disabled={busy || (needsFilming && !filming)} onClick={() => onAccept(filming)}>Accept</button>
        <button className="ghost" disabled={busy} onClick={onDecline}>Decline</button>
      </div>
    </>
  )
}

function ReasonModal({ title, button, note, required, busy, onClose, onSubmit }) {
  const [reason, setReason] = useState('')
  return (
    <Modal title={title} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); onSubmit(reason || null) }}>
        {note && <p>{note}</p>}
        <label>Reason{required ? '' : ' (optional)'}<textarea rows={3} maxLength={300} required={required} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <button disabled={busy}>{button}</button>
      </form>
    </Modal>
  )
}

function PayPanel({ id, onPaid }) {
  const [info, err, reload] = useLoad(() => get(`/payments/booking/${id}`), [id])
  const [paidCard, setPaidCard] = useState('')
  const [paidCardOk, setPaidCardOk] = useState(false)
  const act = useAction()
  if (err) return <div className="card"><Err>{err}</Err></div>
  if (!info) return <div className="card"><Loading /></div>
  const p = info.payment
  if (!p) return <div className="card muted">The payment is being set up. Refresh in a moment.</div>
  if (p.status === 'submitted') {
    return <div className="card"><h2>Payment received</h2><p className="muted">We're confirming it with the bank. This page updates in a moment.</p><button className="ghost small" onClick={reload}>Refresh</button></div>
  }
  const ins = p.instructions || {}
  const head = (
    <>
      <h2>Pay {rupees(p.amount_paise)} to confirm</h2>
      {info.pay_by && <p className="warn">Pay by {when(info.pay_by)}, or the booking is released.</p>}
    </>
  )
  if (ins.method === 'razorpay') {
    return (
      <div className="card stack">
        {head}
        <p className="muted small">Secure payment through Razorpay, our payment gateway. You get a receipt, and it shows in Payments.</p>
        <button disabled={act.busy} onClick={() => act.run(async () => {
          const res = await payWithRazorpay({ key: ins.key, order_id: ins.order_id, amount: ins.amount_paise, name: site.brand, description: `Booking ${id.slice(0, 8)}` })
          const r = await post(`/payments/booking/${id}/razorpay`, res)
          if (r?.booking_status === 'paid') onPaid(); else reload()
        })}>{act.busy ? 'Opening payment…' : `Pay ${rupees(p.amount_paise)}`}</button>
        <p className="small muted">Pay only through this screen. Never pay a companion directly.</p>
        <Err>{act.error}</Err>
      </div>
    )
  }
  if (ins.method === 'test_card') {
    return (
      <div className="card stack">
        {head}
        {paidCard ? (
          <div className="form-gap receipt">
            <div className="receipt-tick">✓</div>
            <h3>Payment successful!</h3>
            <p className="muted" style={{ margin: 0 }}>Paid <b>{rupees(p.amount_paise)}</b> from card •••• {paidCard}. Your booking is confirmed.</p>
            <button className="wide-btn" onClick={() => { if (paidCardOk) onPaid(); else reload() }}>Continue</button>
          </div>
        ) : (
          <TestCard plan={{ price_paise: p.amount_paise }} pay={async (last4) => {
            const r = await post(`/payments/booking/${id}/test-card`, { card_last4: last4 })
            setPaidCard(last4)
            setPaidCardOk(r?.booking_status === 'paid')
          }} />
        )}
      </div>
    )
  }
  return (
    <div className="card stack">
      {head}
      <p className="muted">Online payment isn't switched on yet. Please try again a little later; your booking is held until the time above.</p>
      <button className="ghost small" onClick={reload}>Try again</button>
    </div>
  )
}

function PayoutPanel({ id }) {
  const [info] = useLoad(() => get(`/payments/booking/${id}`), [id])
  const po = info?.payout
  if (!po) return null
  const text = po.status === 'released' ? `Sent to your bank account by Razorpay${po.provider_transfer_id ? ` (reference ${po.provider_transfer_id})` : ''}. It usually arrives within a few hours.`
    : po.on_hold ? 'On hold while a problem report is reviewed.'
      : `Scheduled for after ${when(po.release_after)}.`
  return <div className="card"><h2>Your payout: {rupees(po.amount_paise)}</h2><p className="small muted" style={{ margin: 0 }}>Your 80% after the 20% platform fee.</p><p className="muted">{text}</p></div>
}

function Review({ id, name }) {
  const [rating, setRating] = useState(5)
  const [body, setBody] = useState('')
  const [done, setDone] = useState(false)
  const act = useAction()
  if (done) return <p className="ok">Thanks for your review.</p>
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await post(`/bookings/${id}/review`, { rating, body: body || null }); setDone(true) }) }}>
      <h2>Review {name}</h2>
      <div className="row">{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} className={n <= rating ? 'slot on' : 'slot'} onClick={() => setRating(n)} aria-label={`${n} stars`}>★</button>)}</div>
      <textarea rows={3} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="How was it? (optional)" />
      <button disabled={act.busy}>Post review</button>
      <Err>{act.error === "You've already reviewed this booking" ? null : act.error}</Err>
      {act.error === "You've already reviewed this booking" && <p className="muted">You've already reviewed this booking.</p>}
    </form>
  )
}

export function fullAddress(b) {
  return [b.place_address, b.place_area, b.place_city, [b.place_state, b.place_pincode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
}
