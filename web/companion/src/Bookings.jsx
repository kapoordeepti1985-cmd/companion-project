import { mapsLink } from '@shared/maps.js'
import { useState } from 'react'
import { site } from './site.js'
import { Link, useParams } from 'react-router-dom'
import { get, post } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { rupees, statusText, when } from '@shared/format.js'
import { Avatar, Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import { payWithRazorpay } from '@shared/razorpay.js'

const ACTIVE = ['requested', 'accepted', 'paid', 'in_progress', 'disputed']

export default function Bookings() {
  const [rows, err] = useLoad(() => get('/bookings'))
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  const sorted = rows.slice().sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const upcoming = sorted.filter((b) => ACTIVE.includes(b.status))
  const past = sorted.filter((b) => !ACTIVE.includes(b.status)).reverse()
  return (
    <div>
      <h1>Bookings</h1>
      <h2>Upcoming</h2>
      {upcoming.length === 0 && <p className="muted">Nothing coming up.</p>}
      {upcoming.map((b) => <Row key={b.booking_id} b={b} />)}
      <h2 style={{ marginTop: '1.5rem' }}>Past</h2>
      {past.length === 0 && <p className="muted">No past bookings.</p>}
      {past.map((b) => <Row key={b.booking_id} b={b} />)}
    </div>
  )
}

function Row({ b }) {
  return (
    <Link to={`/my-bookings/${b.booking_id}`} className="card spread" style={{ textDecoration: 'none', color: 'inherit', display: 'flex' }}>
      <div className="row">
        <Avatar src={b.other?.cover_photo} name={b.other?.display_name} size={48} />
        <div>
          <b>{b.activity_name}</b> with {b.other?.display_name}
          <div className="muted small">{when(b.starts_at)} · {b.place_name}</div>
        </div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div>{rupees(b.my_role === 'companion' ? b.payout_paise : b.amount_paise)}</div>
        <div className={b.status === 'accepted' && b.my_role === 'seeker' ? 'warn small' : 'muted small'}>
          {b.status === 'accepted' && b.my_role === 'seeker' ? 'Pay to confirm' : statusText[b.status]}
        </div>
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
      {!isSeeker && b.status === 'requested' && (
        <div className="card stack">
          <h2>New request</h2>
          <p className="muted">Accept only if you're free and comfortable with the place. The customer then has until the payment deadline to pay.</p>
          <AcceptControls b={b} busy={act.busy}
            onAccept={(filming_ok) => doPost(`/bookings/${id}/accept`, { filming_ok })}
            onDecline={() => doPost(`/bookings/${id}/decline`, { reason: prompt('Reason (optional)') || null })} />
        </div>
      )}

      {isSeeker && b.status === 'requested' && <div className="card muted">Waiting for {other.display_name} to accept. You pay only after they accept.</div>}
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
            if (r.refund_paise) setMsg(`Cancelled. A refund of ${rupees(r.refund_paise)} will be sent to the UPI account that paid.`)
          })} />
      )}
      {modal?.dispute && (
        <ReasonModal title="What went wrong?" button="Send to the team" required busy={act.busy}
          note="For example, they didn't come, they left early, or they asked for something not allowed. We'll hold the payout while we look."
          onClose={() => setModal(null)} onSubmit={(reason) => doPost(`/bookings/${id}/dispute`, { reason }, () => setModal(null))} />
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
  const [utr, setUtr] = useState('')
  const [done, setDone] = useState(null)
  const act = useAction()
  if (err) return <div className="card"><Err>{err}</Err></div>
  if (!info) return <div className="card"><Loading /></div>
  const p = info.payment
  if (!p) return <div className="card muted">The payment is being set up. Refresh in a moment.</div>
  const ins = p.instructions
  if (p.status === 'submitted' || done) {
    return <div className="card"><h2>Payment sent for checking</h2><p className="muted">{done || 'We check UPI payments by hand, usually within a few hours. You get a message once it is confirmed.'}</p></div>
  }
  if (ins?.method === 'razorpay') {
    return (
      <div className="card stack">
        <h2>Pay {rupees(p.amount_paise)} to confirm</h2>
        {info.pay_by && <p className="warn">Pay by {when(info.pay_by)}, or the booking is released.</p>}
        <p className="muted small">UPI, cards, net banking and wallets, through Razorpay.</p>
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
  return (
    <div className="card stack">
      <h2>Pay {rupees(p.amount_paise)} to confirm</h2>
      {info.pay_by && <p className="warn">Pay by {when(info.pay_by)}, or the booking is released.</p>}
      {ins ? (
        <>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <img className="qr" src={ins.qr} alt="UPI QR code" />
            <div className="stack">
              <div>UPI ID: <b>{ins.upi_id}</b></div>
              <div>Name: {ins.payee_name}</div>
              <div>Amount: <b>{rupees(ins.amount_paise)}</b></div>
              <a href={ins.upi_link}><button type="button">Pay with a UPI app</button></a>
            </div>
          </div>
          <ol className="small">{ins.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        </>
      ) : <p className="muted">Payment details aren't available right now.</p>}
      <form className="row" onSubmit={(e) => {
        e.preventDefault()
        act.run(async () => {
          const r = await post(`/payments/booking/${id}/reference`, { reference: utr.replace(/\s/g, '') })
          if (r.booking_status === 'paid') onPaid(); else { setDone(r.message); reload() }
        })
      }}>
        <label style={{ flex: 1 }}>12-digit UPI reference (UTR)<input inputMode="numeric" pattern="\s*(\d\s*){12}" required value={utr} onChange={(e) => setUtr(e.target.value)} /></label>
        <button disabled={act.busy}>I've paid</button>
      </form>
      <p className="small muted">Pay only through this screen. Never pay a companion directly.</p>
      <Err>{act.error}</Err>
    </div>
  )
}

function PayoutPanel({ id }) {
  const [info] = useLoad(() => get(`/payments/booking/${id}`), [id])
  const po = info?.payout
  if (!po) return null
  const text = po.status === 'released' ? `Paid to your UPI ID${po.provider_transfer_id ? ` (reference ${po.provider_transfer_id})` : ''}.`
    : po.on_hold ? 'On hold while a problem report is reviewed.'
      : `Scheduled for after ${when(po.release_after)}.`
  return <div className="card"><h2>Your payout: {rupees(po.amount_paise)}</h2><p className="muted">{text}</p></div>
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
