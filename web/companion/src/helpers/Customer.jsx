// Customers: follow a booking (the dashboard and the lists are in Account.jsx, booking is in BookPopup.jsx and BookForm.jsx), share the start code, confirm the job, rate the helper.
// Online payment on (Admin → Features): the customer pays when booking, and the happy code they give the helper at the end
// completes the job and pays the helper.
// Off: nothing is paid when booking; the customer pays the helper directly after the job (task.pay_mode 'direct').
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { del, get, getAuth, post, put, setAuth } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { howLong, phoneText, rupees, when } from '@shared/format.js'
import { CheckedForm } from '@shared/form.jsx'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import * as ws from '@shared/ws.js'
import { Thanks } from './Thanks.jsx'
import { useBook } from './BookPopup.jsx'
import { Alerts, Checks, partOn, Photos, SosButton, Wellbeing } from './Care.jsx'
import './helpers.css'

export const TASK_STATUS = {
  open: 'Looking for a helper', assigned: 'Confirmed', in_progress: 'In progress', done: 'Finished: happy code needed',
  completed: 'Completed', cancelled: 'Cancelled', expired: 'No helper accepted', disputed: 'Problem reported',
}

export function Status({ s, asked }) { return <span className={`tk-status ${s}`}>{asked && s === 'open' ? 'Waiting for the helper' : asked && s === 'expired' ? 'No answer in time' : TASK_STATUS[s] || s}</span> }

// a number to tap and call
export function CallLink({ name, phone }) { return <a className="tk-call" href={`tel:${phone}`}>📞 Call {name} · {phoneText(phone)}</a> }

export function PhoneField({ value, onChange, hint, label = 'Your mobile number', required = true }) {
  return (
    <label>{label}<input data-mobile type="tel" autoComplete="off" required={required} maxLength={25} value={value} onChange={(e) => onChange(e.target.value)} placeholder="98765 43210" />
      {hint && <span className="small muted">{hint}</span>}</label>
  )
}

export async function savePhone(phone) {
  const u = await put('/auth/me/phone', { phone }, { again: true })
  const a = getAuth()
  if (a) setAuth({ ...a, user: { ...a.user, ...u } })
}

// who the visit is for, when it isn't the customer: on the booking, on the helper's job and in Admin
export function VisitFor({ p }) {
  if (!p) return null
  return (
    <div className="card stack">
      <b>Visiting {p.name}{p.relation && <span className="muted"> ({p.relation})</span>}</b>
      {p.language && <p style={{ margin: 0 }}>Speaks {p.language}</p>}
      {p.notes && <p style={{ margin: 0 }}><b>Good to know:</b> {p.notes}</p>}
      {p.phone && <CallLink name={p.name} phone={p.phone} />}
      {p.emergency_phone && <CallLink name={`${p.emergency_name || 'family'} in an emergency`} phone={p.emergency_phone} />}
    </div>
  )
}

// Opens the booking popup again with everything of this booking filled in; all helpers nearby are asked this time
function AskAgain({ t, children }) {
  const book = useBook()
  const p = t.visit_for
  const form = {
    form: { day: t.day, start: t.start_time?.slice(0, 5), hours: t.hours || 0, ...Object.fromEntries(['details', 'address', 'area', 'landmark', 'pincode'].map((k) => [k, t[k] || ''])) },
    ...(p && t.person_id ? { who: t.person_id, person: { name: '', relation: '', language: '', notes: '', emergency_name: '', ...p, phone: phoneText(p.phone), emergency_phone: phoneText(p.emergency_phone) } } : { who: 'me' }),
  }
  return <button type="button" onClick={() => book(t.service_slug, null, null, form)}>{children}</button>
}

// What happens with the request: looking, confirmed or nobody accepted
function Search({ t, direct }) {
  const free = direct ? 'You pay nothing.' : 'The full amount is back in your wallet.'
  if (t.status === 'open' && t.kind === 'shift') return <div className="card"><b>Finding helpers near you…</b><p className="small muted" style={{ marginBottom: 0 }}>We'll tell you as soon as a verified helper takes it{t.slots_left < t.helpers_needed ? ` (${t.helpers_needed - t.slots_left} of ${t.helpers_needed} places filled)` : ''}. {direct ? 'If nobody takes it by the start time, the booking is cancelled and you pay nothing.' : 'If nobody takes it by the start time, the full amount comes back to your wallet.'}</p></div>
  if (t.status === 'open') {
    return (
      <div className="tk-search" role="status">
        <span className="tk-pulse" aria-hidden="true">🔎</span>
        <div><h2>{t.chosen_name ? `Waiting for ${t.chosen_name} to accept` : 'Looking for a helper'}</h2>
          <p>{t.chosen_name ? 'Only this helper was asked.' : t.asked_count > 1 ? `We asked ${t.asked_count} helpers near you. The first to accept comes to you.` : t.asked_count === 1 ? 'We asked a helper near you.' : 'We are asking helpers near you.'} This page changes by itself when {t.chosen_name || 'a helper'} accepts.</p>
          {t.respond_by && <p className="small muted">You get an answer by {when(t.respond_by)} at the latest. {direct ? 'If nobody accepts, you pay nothing.' : 'If nobody accepts, the full amount comes back to your wallet.'}</p>}</div>
      </div>
    )
  }
  if (t.status === 'assigned' && t.helpers.length === 1) return <div className="tk-search ok" role="status"><span aria-hidden="true">✅</span><div><h2>Confirmed</h2><p>{t.helpers[0].name} accepted and comes on {when(t.starts_at)}.</p></div></div>
  if (t.status !== 'expired' && !(t.status === 'cancelled' && t.chosen_name && !t.helpers.length)) return null
  return (
    <div className="tk-search no" role="status">
      <span aria-hidden="true">😕</span>
      <div><h2>{t.status === 'cancelled' && t.cancelled_by === t.customer_id ? 'You cancelled this request' : t.chosen_name ? `${t.chosen_name} can't come` : 'No helper accepted'}</h2>
        <p>{free} {t.chosen_name ? 'We can ask the other helpers near you, at the standard price.' : 'Another day or time often works.'}</p>
        <div className="row"><AskAgain t={t}>{t.chosen_name ? 'Ask other helpers' : 'Try another time'}</AskAgain>{partOn('helper_browse') && <Link to="/browse-helpers"><button type="button" className="ghost">Browse Helpers</button></Link>}</div></div>
    </div>
  )
}

// A booking that keeps itself up to date: "Looking for a helper" becomes "Confirmed" by itself
function useTask(id) {
  const [t, err, reload] = useLoad(() => get(`/tasks/${id}`), [id])
  const waiting = t?.status === 'open'
  useEffect(() => {
    const off = ws.subscribe((ev) => { if (ev.type === 'notify') reload() })
    const timer = waiting && setInterval(() => { if (!document.hidden) reload() }, 20000)
    return () => { off(); clearInterval(timer) }
  }, [id, waiting])   // eslint-disable-line react-hooks/exhaustive-deps
  return [t, err, reload]
}

// Right after booking. Nobody has accepted yet at that moment, so it says "sent", and below it what happens with the request.
export function BookingThanks() {
  const { id } = useParams()
  const { user } = useAuth()
  const [t, err] = useTask(id)
  useEffect(() => { window.scrollTo(0, 0) }, [])
  if (err) return <Err>{err}</Err>
  if (!t) return <Loading />
  const direct = t.pay_mode === 'direct'
  const over = ['expired', 'cancelled'].includes(t.status)
  return (
    <div className="thanks stack">
      {!over && (
        <Thanks title="Thank you for your booking!">
          {t.status === 'open' && <><p>Your request is sent. It is confirmed as soon as a helper accepts it.</p><p className="thanks-mail">We will send the answer to your email, {user.email}.</p></>}
        </Thanks>
      )}
      <Search t={t} direct={direct} />
      <div className="card stack">
        <b>{t.service_name}</b>
        <p style={{ margin: 0 }}>{when(t.starts_at)}{t.hours ? ` · ${t.hours} h` : t.duration_minutes ? ` · ${howLong(t.duration_minutes)}` : ''}</p>
        <p className="muted" style={{ margin: 0 }}>{[t.address, t.area, t.landmark, t.city, t.pincode].filter(Boolean).join(', ')}</p>
        {!over && <div className="tk-price"><span>{direct ? 'Pay the helper when the service is complete' : 'Paid. We hold it until you give your happy code'}</span><b>{rupees(t.amount_paise)}</b></div>}
      </div>
      <div className="row"><Link to={`/my-tasks/${id}`}><button type="button">See my booking</button></Link><Link to="/"><button type="button" className="ghost">Go to my dashboard</button></Link></div>
    </div>
  )
}

export function TaskDetail() {
  const { id } = useParams()
  const [t, err, reload] = useTask(id)
  const act = useAction()
  const [ask, setAsk] = useState(null)   // 'cancel' | 'dispute'
  const [text, setText] = useState('')
  if (err) return <Err>{err}</Err>
  if (!t) return <Loading />
  const run = (fn) => act.run(async () => { await fn(); setAsk(null); setText(''); reload() })
  const direct = t.pay_mode === 'direct'
  const late = t.status === 'assigned' && new Date(t.starts_at) < Date.now()
  const missed = ['assigned', 'in_progress'].includes(t.status) && new Date(t.starts_at).getTime() + 15 * 60000 < Date.now()   // same as NO_SHOW_MINUTES
  const hrsLeft = (new Date(t.starts_at) - Date.now()) / 3600000
  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <Link to="/my-tasks" className="small">← My bookings</Link>
      <Search t={t} direct={direct} />
      <div className="card stack">
        <div className="spread"><h1 style={{ margin: 0 }}>{t.service_name}</h1><Status s={t.status} asked={t.chosen_name} /></div>
        <p style={{ margin: 0 }}>{when(t.starts_at)}{t.hours ? ` · ${t.hours} h` : t.duration_minutes ? ` · ${howLong(t.duration_minutes)}` : ''}{t.kind === 'shift' ? ` · ${t.helpers_needed} helpers` : ''}</p>
        <p className="muted" style={{ margin: 0 }}>{[t.address, t.area, t.landmark, t.city, t.pincode].filter(Boolean).join(', ')}</p>
        {t.details && <p style={{ margin: 0 }}>{t.details}</p>}
        <div className="tk-price">
          <span>{direct && t.status === 'completed' ? 'You paid the helper' : direct && !['cancelled', 'expired'].includes(t.status) ? 'Pay the helper when the service is complete' : t.status === 'completed' ? 'You paid' : ['cancelled', 'expired'].includes(t.status) ? 'Price' : 'Paid. We hold it until you give your happy code'}</span><b>{rupees(t.amount_paise)}</b>
          {t.refund_paise > 0 && <><span>Returned to your wallet</span><b>{rupees(t.refund_paise)}</b></>}
        </div>
        <p className="small muted" style={{ margin: 0 }}>Booked on {when(t.created_at)}{t.completed_at && ` · Completed on ${when(t.completed_at)}`}</p>
        {t.company_name && <p className="small muted" style={{ margin: 0 }}>{t.company_name}{t.gstin && ` · GSTIN ${t.gstin}`}</p>}
      </div>

      <Alerts list={t.alerts} />
      <VisitFor p={t.visit_for} />
      {t.plan_id && <p className="small muted" style={{ margin: 0 }}>🔁 Part of your <Link to="/regular-visits">regular visits</Link>.</p>}
      {late && direct && <div className="card"><b>Has your helper arrived?</b><p className="small muted" style={{ marginBottom: 0 }}>Give them the start code below. If they aren't here, call them first.</p></div>}

      {t.helpers.map((h) => (
        <div key={h.helper_id} className="card stack">
          <div className="spread"><b>{h.name}</b><span className="small muted">{h.status === 'assigned' ? 'Coming' : h.status === 'started' ? 'Working' : h.status === 'finished' || h.status === 'paid' ? 'Finished' : h.status}</span></div>
          <div className="tk-trust">
            {h.selfie_verified && <span>✅ Selfie verified</span>}
            {h.trust_score != null && <span>🛡️ Trust {h.trust_score}/100</span>}
            <span>⭐ {h.rating ?? 'New'}{h.ratings ? ` (${h.ratings})` : ''}</span>
            <span>{h.tasks_done} tasks done</span>
            {h.college && <span>🎓 {h.college}</span>}
            {h.badges?.length > 0 && <span>Care-cleared</span>}
            <Checks list={h.checks} />
          </div>
          {h.phone && <CallLink name={h.name} phone={h.phone} />}
          {h.start_otp && <div><span className="small muted">Start code: read it out when {h.name} arrives{t.visit_for ? `, or tell ${t.visit_for.name} the code` : ''}</span><div className="tk-otp">{h.start_otp}</div></div>}
          {h.finish_otp && <div><span className="small muted">Your happy code. Happy with the work? {direct ? `Pay ${h.name}${t.helpers.length === 1 ? ` ${rupees(t.amount_paise)}` : ''}` : `Give it to ${h.name}`}{direct ? ', then give them this code to complete the job' : ', and the job is complete and they are paid'}.</span><div className="tk-otp">{h.finish_otp}</div></div>}
          {h.code_ok && t.status !== 'completed' && <p className="ok" style={{ margin: 0 }}>✓ Happy code entered</p>}
          {missed && h.status === 'assigned' && <button className="ghost small" disabled={act.busy} onClick={() => window.confirm(`Did ${h.name} not come? They will be taken off this booking${t.helpers.length === 1 ? ' and it will be closed. You can then pick someone else' : ''}.`) && run(() => post(`/tasks/${id}/no-show`, { helper_id: h.helper_id }))}>{h.name} didn't come</button>}
          {h.finish_note && <p style={{ margin: 0 }}><b>Report:</b> {h.finish_note}</p>}
          <Wellbeing w={h.wellbeing} />
          {t.status === 'completed' && (h.my_rating != null ? <p style={{ margin: 0 }}>You gave {h.name} <Stars n={h.my_rating} />{h.my_review && <span className="small muted"> “{h.my_review}”</span>}</p> : <RateHelper taskId={id} h={h} onDone={reload} />)}
        </div>
      ))}

      {t.photos.length > 0 && <div className="card stack"><b>Photos from the visit</b><Photos list={t.photos} onRemove={(p) => run(() => del(`/tasks/${id}/photos/${p.photo_id}`))} /></div>}

      {t.status === 'done' && (
        <div className="card stack">
          <b>Are you happy with the work?</b>
          <p className="small muted" style={{ margin: 0 }}>{direct ? `Pay the helper ${rupees(t.amount_paise)} by UPI or cash, then give them the happy code above. The job is complete when they enter it. Not happy? Don't share the code: report a problem and our team will call you.` : "Give the helper the happy code above. They are paid only when they enter it. Not happy? Don't share the code: report a problem and we hold the payment while we look into it."}</p>
          <div className="row">
            <button className="ghost" onClick={() => setAsk('dispute')}>Report a problem</button>
          </div>
        </div>
      )}
      <div className="row">
        {t.helpers.length > 0 && ['assigned', 'in_progress'].includes(t.status) && <SosButton taskId={id} onSent={reload} />}
        {t.helpers.length > 0 && <Link to="/chats"><button className="ghost">Chat with your helper</button></Link>}
        {['open', 'assigned'].includes(t.status) && <button className="ghost" onClick={() => setAsk('cancel')}>Cancel booking</button>}
        {['assigned', 'in_progress'].includes(t.status) && <button className="ghost" onClick={() => setAsk('dispute')}>Report a problem</button>}
      </div>
      <Err>{act.error}</Err>

      {ask === 'cancel' && (
        <Modal title="Cancel this booking?" onClose={() => setAsk(null)}>
          <div className="stack">
            <p style={{ margin: 0 }}>{direct ? "You haven't paid anything, so there is nothing to refund. We'll tell the helper." : t.status === 'open' || hrsLeft >= 24 || missed ? `The full ${rupees(t.amount_paise)} comes back to your wallet.` : 'It\'s less than 24 hours to the start and a helper has kept the time free, so half comes back to your wallet and the helper gets a share of the rest.'}</p>
            <label>Reason (optional)<input maxLength={300} value={text} onChange={(e) => setText(e.target.value)} /></label>
            <button disabled={act.busy} onClick={() => run(() => post(`/tasks/${id}/cancel`, { reason: text }))}>Cancel the booking</button>
            <Err>{act.error}</Err>
          </div>
        </Modal>
      )}
      {ask === 'dispute' && (
        <Modal title="Report a problem" onClose={() => setAsk(null)}>
          <CheckedForm className="stack" summary={false} onSubmit={() => run(() => post(`/tasks/${id}/dispute`, { reason: text }))}>
            <p style={{ margin: 0 }}>{direct ? 'Our team will look into it and contact you and the helper.' : "The payment stays on hold while our team looks into it. We'll contact you and the helper."}</p>
            <label>What went wrong?<textarea rows={3} maxLength={300} required data-msg="Tell us what went wrong." value={text} onChange={(e) => setText(e.target.value)} /></label>
            <button disabled={act.busy}>Send to support</button>
            <p className="small muted" style={{ margin: 0 }}>In danger? Call 112.</p>
            <Err>{act.error}</Err>
          </CheckedForm>
        </Modal>
      )}
    </div>
  )
}

// Stars and a few words. For the helper, asked as soon as the job is confirmed; and for the customer (Helper.jsx).
export function StarForm({ title, hint, onSend }) {
  const [stars, setStars] = useState(0)
  const [text, setText] = useState('')
  const act = useAction()
  return (
    <CheckedForm className="stack tk-rate" summary={false} check={() => [!stars && ['.tk-stars', 'Tap a star to rate.']]} onSubmit={() => act.run(() => onSend(stars, text))}>
      <b>{title}</b>
      <div className="tk-stars" role="radiogroup" aria-label={title}>
        {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={n === stars} aria-label={`${n} star${n > 1 ? 's' : ''}`} className={n <= stars ? 'on' : ''} onClick={() => setStars(n)}>★</button>)}
      </div>
      {stars > 0 && <label>A few words (optional)<textarea rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />{hint && <span className="small muted">{hint}</span>}</label>}
      <button disabled={act.busy}>Send rating</button>
      <Err>{act.error}</Err>
    </CheckedForm>
  )
}

export function RateHelper({ taskId, h, onDone }) {
  return <StarForm title={`How was ${h.name}?`} hint="Your helper can read this." onSend={async (rating, body) => { await post(`/tasks/${taskId}/review`, { helper_id: h.helper_id, rating, body }); onDone() }} />
}

export const Stars = ({ n }) => <span className="tk-given" role="img" aria-label={`${n} out of 5 stars`}>{'★'.repeat(n)}<i>{'★'.repeat(5 - n)}</i></span>
