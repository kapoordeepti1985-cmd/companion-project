// Customers: pick a service (booking itself is in BookPopup.jsx and BookForm.jsx), follow the task, share the start code, confirm the job, rate the helper.
// Online payment on (Admin → Features): the customer pays when booking, and the happy code they give the helper at the end
// completes the job and pays the helper.
// Off: nothing is paid when booking; the customer pays the helper directly after the job (task.pay_mode 'direct').
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { del, get, getAuth, post, put, setAuth } from '@shared/api.js'
import { howLong, phoneText, rupees, when } from '@shared/format.js'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import { Alerts, Checks, partOn, Photos, SosButton, Wellbeing } from './Care.jsx'
import { useCatalogue } from './HelperSite.jsx'
import ServicePicker from './ServicePicker.jsx'
import './helpers.css'

export const TASK_STATUS = {
  open: 'Looking for a helper', assigned: 'Helper confirmed', in_progress: 'In progress', done: 'Finished: happy code needed',
  completed: 'Completed', cancelled: 'Cancelled', expired: 'No helper was free', disputed: 'Problem reported',
}

export function Status({ s, asked }) { return <span className={`tk-status ${s}`}>{asked && s === 'open' ? 'Waiting for the helper' : asked && s === 'expired' ? 'No answer in time' : TASK_STATUS[s] || s}</span> }

// a number to tap and call
export function CallLink({ name, phone }) { return <a className="tk-call" href={`tel:${phone}`}>📞 Call {name} · {phoneText(phone)}</a> }

export function PhoneField({ value, onChange, hint, label = 'Your mobile number', required = true }) {
  return (
    <label>{label}<input type="tel" autoComplete="off" required={required} maxLength={25} value={value} onChange={(e) => onChange(e.target.value)} placeholder="98765 43210" />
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

const unrated = (t) => t.status === 'completed' && t.helpers.some((h) => h.my_rating == null)

// signed-in home for customers: tap a service to book it
export function BookHome() {
  const [cat, err] = useCatalogue()
  const [mine] = useLoad(() => get('/tasks/mine'))
  if (err) return <Err>{err}</Err>
  if (!cat) return <Loading />
  const rate = (mine || []).find(unrated)
  return (
    <div className="stack">
      {rate && <Link to={`/my-tasks/${rate.task_id}`} className="card tk-card"><b>★ How was {rate.service_name}?</b> <span className="muted">Rate {rate.helpers.find((h) => h.my_rating == null).name}</span></Link>}
      <h1 style={{ margin: 0 }}>What do you need help with?</h1>
      <ServicePicker cat={cat} />
    </div>
  )
}

export function MyTasks() {
  const [rows, err] = useLoad(() => get('/tasks/mine'))
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  return (
    <div className="stack">
      <div className="tk-head"><h1 style={{ margin: 0 }}>My bookings</h1><Link to="/book"><button>Book a helper</button></Link></div>
      {(partOn('visit_plans') || partOn('family_sharing')) && <p className="tk-also">{partOn('visit_plans') && <Link to="/regular-visits">🔁 Weekly visits</Link>}{partOn('family_sharing') && <Link to="/family">👪 Share visits with family</Link>}</p>}
      {!rows.length && <p className="muted">No bookings yet. <Link to="/book">Book your first helper →</Link></p>}
      {rows.map((t) => (
        <Link key={t.task_id} to={`/my-tasks/${t.task_id}`} className="card tk-card">
          <div className="spread"><b>{t.service_name}</b><Status s={t.status} asked={t.chosen_name} /></div>
          <div className="small muted">{when(t.starts_at)} · {t.area || t.city} · {rupees(t.amount_paise)}{t.kind === 'shift' && ` · ${t.helpers_needed} helpers`}{t.chosen_name && ` · ${t.chosen_name}`}{t.visit_for && ` · for ${t.visit_for.name}`}</div>
          {unrated(t) && <b className="small ok">★ Rate your helper</b>}
        </Link>
      ))}
    </div>
  )
}

export function TaskDetail() {
  const { id } = useParams()
  const [t, err, reload] = useLoad(() => get(`/tasks/${id}`), [id])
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
      <div className="card stack">
        <div className="spread"><h1 style={{ margin: 0 }}>{t.service_name}</h1><Status s={t.status} asked={t.chosen_name} /></div>
        <p style={{ margin: 0 }}>{when(t.starts_at)}{t.hours ? ` · ${t.hours} h` : t.duration_minutes ? ` · ${howLong(t.duration_minutes)}` : ''}{t.kind === 'shift' ? ` · ${t.helpers_needed} helpers` : ''}</p>
        <p className="muted" style={{ margin: 0 }}>{[t.address, t.area, t.landmark, t.city, t.pincode].filter(Boolean).join(', ')}</p>
        {t.details && <p style={{ margin: 0 }}>{t.details}</p>}
        <div className="tk-price">
          <span>{direct ? 'Pay the helper after the job' : t.status === 'completed' ? 'You paid' : ['cancelled', 'expired'].includes(t.status) ? 'Price' : 'Paid. We hold it until you give your happy code'}</span><b>{rupees(t.amount_paise)}</b>
          {t.refund_paise > 0 && <><span>Returned to your wallet</span><b>{rupees(t.refund_paise)}</b></>}
        </div>
        {t.company_name && <p className="small muted" style={{ margin: 0 }}>{t.company_name}{t.gstin && ` · GSTIN ${t.gstin}`}</p>}
      </div>

      <Alerts list={t.alerts} />
      <VisitFor p={t.visit_for} />
      {t.plan_id && <p className="small muted" style={{ margin: 0 }}>🔁 Part of your <Link to="/regular-visits">regular visits</Link>.</p>}
      {late && direct && <div className="card"><b>Has your helper arrived?</b><p className="small muted" style={{ marginBottom: 0 }}>Give them the start code below. If they aren't here, call them first.</p></div>}
      {t.status === 'open' && t.chosen_name && <div className="card"><b>Waiting for {t.chosen_name} to accept…</b><p className="small muted" style={{ marginBottom: 0 }}>{t.chosen_name} has until {when(t.respond_by)}. {direct ? "If they decline or don't answer, you pay nothing and can pick someone else." : "If they decline or don't answer, the full amount comes back to your wallet."}</p></div>}
      {['cancelled', 'expired'].includes(t.status) && t.chosen_name && !t.helpers.length && <div className="card"><b>Need someone else?</b> <Link to={`/book/${t.service_slug}`}>Pick another helper →</Link></div>}
      {t.status === 'open' && !t.chosen_name && <div className="card"><b>Finding a helper near you…</b><p className="small muted" style={{ marginBottom: 0 }}>We'll tell you as soon as a verified helper takes it{t.slots_left < t.helpers_needed ? ` (${t.helpers_needed - t.slots_left} of ${t.helpers_needed} places filled)` : ''}. {direct ? 'If nobody takes it by the start time, the booking is cancelled and you pay nothing.' : 'If nobody takes it by the start time, the full amount comes back to your wallet.'}</p></div>}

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
          {h.finish_otp && <div><span className="small muted">Your happy code. Happy with the work? {direct ? 'Pay' : 'Give it to'} {h.name}{direct ? ', then give them this code to complete the job' : ', and the job is complete and they are paid'}.</span><div className="tk-otp">{h.finish_otp}</div></div>}
          {h.code_ok && t.status !== 'completed' && <p className="ok" style={{ margin: 0 }}>✓ Happy code entered</p>}
          {missed && h.status === 'assigned' && <button className="ghost small" disabled={act.busy} onClick={() => window.confirm(`Did ${h.name} not come? They will be taken off this booking${t.helpers.length === 1 ? ' and it will be closed. You can then pick someone else' : ''}.`) && run(() => post(`/tasks/${id}/no-show`, { helper_id: h.helper_id }))}>{h.name} didn't come</button>}
          {h.finish_note && <p style={{ margin: 0 }}><b>Report:</b> {h.finish_note}</p>}
          <Wellbeing w={h.wellbeing} />
          {t.status === 'completed' && (h.my_rating != null ? <p className="small muted" style={{ margin: 0 }}>You gave {h.name} {h.my_rating} ★. Thank you!</p> : <RateHelper taskId={id} h={h} onDone={reload} />)}
        </div>
      ))}

      {t.photos.length > 0 && <div className="card stack"><b>Photos from the visit</b><Photos list={t.photos} onRemove={(p) => run(() => del(`/tasks/${id}/photos/${p.photo_id}`))} /></div>}

      {t.status === 'done' && (
        <div className="card stack">
          <b>{direct ? 'Is the job done?' : 'Are you happy with the work?'}</b>
          <p className="small muted" style={{ margin: 0 }}>{direct ? `Pay the helper ${rupees(t.amount_paise)} by UPI or cash, then give them the happy code above or confirm here. If you don't, it confirms by itself 24 hours after the helper finished. Not happy? Report a problem and our team will call you.` : "Give the helper the happy code above. They are paid only when they enter it. Not happy? Don't share the code: report a problem and we hold the payment while we look into it."}</p>
          <div className="row">
            {direct && <button disabled={act.busy} onClick={() => run(() => post(`/tasks/${id}/confirm`))}>Yes, the job is done</button>}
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
          <div className="stack">
            <p style={{ margin: 0 }}>{direct ? 'Our team will look into it and contact you and the helper.' : "The payment stays on hold while our team looks into it. We'll contact you and the helper."}</p>
            <label>What went wrong?<textarea rows={3} maxLength={300} required value={text} onChange={(e) => setText(e.target.value)} /></label>
            <button disabled={act.busy || !text.trim()} onClick={() => run(() => post(`/tasks/${id}/dispute`, { reason: text }))}>Send to support</button>
            <p className="small muted" style={{ margin: 0 }}>In danger? Call 112.</p>
            <Err>{act.error}</Err>
          </div>
        </Modal>
      )}
    </div>
  )
}

// asked as soon as the job is confirmed
function RateHelper({ taskId, h, onDone }) {
  const [stars, setStars] = useState(0)
  const [text, setText] = useState('')
  const act = useAction()
  return (
    <form className="stack tk-rate" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await post(`/tasks/${taskId}/review`, { helper_id: h.helper_id, rating: stars, body: text }); onDone() }) }}>
      <b>How was {h.name}?</b>
      <div className="tk-stars" role="radiogroup" aria-label="Your rating">
        {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={n === stars} aria-label={`${n} star${n > 1 ? 's' : ''}`} className={n <= stars ? 'on' : ''} onClick={() => setStars(n)}>★</button>)}
      </div>
      {stars > 0 && <label>A few words (optional)<textarea rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></label>}
      <button disabled={act.busy || !stars}>{stars ? 'Send rating' : 'Tap a star to rate'}</button>
      <Err>{act.error}</Err>
    </form>
  )
}
