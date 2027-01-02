// Helpers: profile (the services they offer, with the price, our fee and what they earn; area, college, bank account), requests from customers who picked
// them, job board near them, start with the customer's code, finish with a report, then the customer's happy code
// completes the job. Their share is locked in the wallet until then; after it they withdraw it to the bank.
import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { get, post, put, setAuth } from '@shared/api.js'
import { GENDERS, useAuth } from '@shared/auth.jsx'
import { BirthDate } from '@shared/birth.jsx'
import { hiring, payOnline } from '@shared/brand.js'
import { howLong, phoneText, rupees, when } from '@shared/format.js'
import { CheckedForm } from '@shared/form.jsx'
import { PincodeInput } from '@shared/pincode.jsx'
import { Err, Loading, useAction, useLoad } from '@shared/ui.jsx'
import * as ws from '@shared/ws.js'
import { PhotoChoice } from './Browse.jsx'
import { Alerts, partOn, PhotoUpload, PlanRequests, SosButton, WellbeingForm } from './Care.jsx'
import { FREE_TIMES, FreeTimes, FreeTimesCard, timesWrong, toForm, toServer } from './FreeTimes.jsx'
import { SERVICE_ICONS } from './icons.jsx'
import { KycCards, KycReminder } from './Kyc.jsx'
import { CallLink, PhoneField, savePhone, StarForm, Stars, Status, VisitFor } from './Customer.jsx'
import { ApprovalPending, PendingNotice } from './Pending.jsx'
import { AlertsCard, ANSWERED } from './RequestAlert.jsx'
import { PoliceCard } from './Police.jsx'
import { Registration } from './Registration.jsx'
import { THANKS } from './Thanks.jsx'
import { HelperMoney } from '../Wallet.jsx'
import './helpers.css'
import './account.css'

const HELPER_STATUS = {
  approved: 'Approved. You can take tasks.',
  rejected: 'Not approved. Write to us through the Contact page if you think this is a mistake.',
  paused: 'Paused by our team. Write to us through the Contact page.',
}

// The number of customers waiting for this helper's answer, for the menu. Asked again after each page change, notice or
// answer, and every 2 minutes.
export function useWaiting(isHelper) {
  const { pathname } = useLocation()
  const [n, setN] = useState({})
  useEffect(() => {
    if (!isHelper) return undefined
    const load = () => { if (!document.hidden) get('/tasks/jobs/waiting').then((w) => setN({ '/': w.requests, '/regular-visits': w.plans })).catch(() => {}) }
    load()
    const t = setInterval(load, 120000)
    const off = ws.subscribe((ev) => { if (ev.type === 'notify') load() })
    window.addEventListener(ANSWERED, load)
    return () => { clearInterval(t); off(); window.removeEventListener(ANSWERED, load) }
  }, [isHelper, pathname])
  return n
}

function timeLeft(iso) {
  const min = Math.max(1, Math.round((new Date(iso) - Date.now()) / 60000))
  return min < 60 ? `${min} min left` : `${Math.floor(min / 60)} h ${min % 60} min left`
}

export function Jobs() {
  const [d, err, reload] = useLoad(() => get('/tasks/jobs/open'))
  const nav = useNavigate()
  const act = useAction()
  const racing = !!d?.jobs.some((t) => t.asked_me)
  useEffect(() => {   // a new request shows up by itself; the timer is for when the live connection drops
    const off = ws.subscribe((ev) => { if (ev.type === 'notify') reload() })
    const t = setInterval(() => { if (!document.hidden) reload() }, racing ? 20000 : 60000)   // racing: someone else may be faster
    window.addEventListener(ANSWERED, reload)   // answered on the full screen (RequestAlert.jsx), or taken by someone else
    return () => { off(); clearInterval(t); window.removeEventListener(ANSWERED, reload) }
  }, [racing])   // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <Err>{err}</Err>
  if (!d) return <Loading />
  if (d.registration_missing?.length || (!d.approved && !d.status)) return <Navigate to="/helper-profile" replace />   // just signed up, or stopped halfway
  if (!d.approved) {
    return (
      <div className="card stack" style={{ maxWidth: 640 }}>
        <h1 style={{ margin: 0 }}>Welcome, helper!</h1>
        {d.status === 'pending' ? <ApprovalPending /> : <p style={{ margin: 0 }}>{HELPER_STATUS[d.status]}</p>}
        <AlertsCard />
        <KycReminder />
        <Link to="/helper-profile"><button className="ghost">Open my helper profile</button></Link>
      </div>
    )
  }
  const mine = d.jobs.filter((t) => t.for_me || t.asked_me)
  const others = d.jobs.filter((t) => !t.for_me && !t.asked_me)
  const accept = (t) => act.run(async () => {
    try { await post(`/tasks/${t.task_id}/take`) } catch (e) { reload(); window.dispatchEvent(new Event(ANSWERED)); throw e }   // someone was faster: it leaves the list
    nav(`/my-jobs/${t.task_id}`)
  })
  const decline = (t) => act.run(async () => { await post(`/tasks/${t.task_id}/decline`); reload(); window.dispatchEvent(new Event(ANSWERED)) })
  const card = (t) => (
    <div key={t.task_id} className="card stack">
      {(t.for_me || t.asked_me) && t.respond_by && <span><span className="tk-status">⏳ {timeLeft(t.respond_by)}</span> <span className="small">{t.for_me ? <b>The customer picked you</b> : 'The first helper to accept gets it'}</span></span>}
      <div className="spread"><b>{SERVICE_ICONS[t.service_slug]} {t.service_name}</b><b className="ok">You earn {rupees(t.my_share_paise)}</b></div>
      <div className="small muted">{when(t.starts_at)}{t.hours ? ` · ${t.hours} h` : t.duration_minutes ? ` · ${howLong(t.duration_minutes)}` : ''} · {t.area || ''} {t.city} {t.pincode}{t.kind === 'shift' ? ` · ${t.slots_left} of ${t.helpers_needed} places left` : ''}</div>
      <CustomerScore s={t.customer_score} />
      {t.pay_mode !== 'direct' && <div className="small ok">✓ The customer has already paid</div>}
      {t.details && <p style={{ margin: 0 }}>{t.details}</p>}
      <div className="row">
        <button disabled={act.busy} onClick={() => accept(t)}>Accept</button>
        {t.for_me && <button className="ghost" disabled={act.busy} onClick={() => window.confirm('Decline this request? The customer asked only you.') && decline(t)}>Decline</button>}
        {t.asked_me && !t.for_me && <button className="ghost" disabled={act.busy} onClick={() => decline(t)}>I'm not free</button>}
      </div>
    </div>
  )
  return (
    <div className="stack">
      {mine.length > 0 && (
        <section className="tk-wait stack" aria-label="Requests waiting for you">
          <div><h1>{mine.length === 1 ? '1 request is waiting for your approval' : `${mine.length} requests are waiting for your approval`}</h1>
            <p className="small">Accept to get the job. A request closes by itself when its time runs out.</p></div>
          {mine.map(card)}
        </section>
      )}
      <Err>{act.error}</Err>
      <AlertsCard />
      <PlanRequests />
      <KycReminder approved />
      <div className="tk-head"><h1 style={{ margin: 0 }}>{mine.length ? 'More tasks near you' : 'Tasks near you'}</h1><button className="ghost" onClick={reload}>Refresh</button></div>
      <div className="tk-also"><Link to="/helper-profile">Change my services and prices →</Link><Link to={FREE_TIMES}>Change my free times →</Link></div>
      {!others.length && hiring() ? <p className="muted">You are approved. Customers can't book yet: we open booking area by area, and tell you by email when it opens in yours. Until then, you can add services and regions in your <Link to="/helper-profile">helper profile</Link>.</p>
        : !others.length && <p className="muted">{mine.length ? 'No other tasks near you right now.' : 'No requests right now.'} We ask you as soon as a customer near you needs a service you offer. Add more skills in your <Link to="/helper-profile">helper profile</Link>, or check again later.</p>}
      {others.map(card)}
    </div>
  )
}

export function MyJobs() {
  const [rows, err] = useLoad(() => get('/tasks/jobs/mine'))
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>My jobs</h1>
      {!rows.length && <PendingNotice />}
      {!rows.length && <p className="muted">You haven't taken a task yet. <Link to="/">See tasks near you →</Link></p>}
      {rows.map((t) => (
        <Link key={t.task_id} to={`/my-jobs/${t.task_id}`} className="card tk-card">
          <div className="spread"><b>{t.service_name}</b><Status s={t.status} /></div>
          <div className="small muted">{when(t.starts_at)} · {t.area || t.city} · you earn {rupees(t.my_share_paise)}</div>
        </Link>
      ))}
    </div>
  )
}

export function JobDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const [t, err, reload] = useLoad(() => get(`/tasks/${id}`), [id])
  const [otp, setOtp] = useState('')
  const [note, setNote] = useState('')
  const [well, setWell] = useState({})
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!t) return <Loading />
  const st = t.my_status
  const direct = t.pay_mode === 'direct'
  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <Link to="/my-jobs" className="small">← My jobs</Link>
      <div className="card stack">
        <div className="spread"><h1 style={{ margin: 0 }}>{t.service_name}</h1><Status s={t.status} /></div>
        <p style={{ margin: 0 }}>{when(t.starts_at)}{t.hours ? ` · ${t.hours} h` : t.duration_minutes ? ` · ${howLong(t.duration_minutes)}` : ''} · for {t.customer_name || 'the customer'}{t.company_name ? ` (${t.company_name})` : ''}</p>
        <p style={{ margin: 0 }}>📍 {[t.address, t.area, t.landmark, t.city, t.pincode].filter(Boolean).join(', ') || 'Address shown once you take the task'}</p>
        {t.details && <p style={{ margin: 0 }}>{t.details}</p>}
        <b className="ok">{direct ? `The customer pays you ${rupees(t.my_share_paise)} when the service is complete` : `You earn ${rupees(t.my_share_paise)}`}</b>
        {!direct && ['assigned', 'started', 'finished'].includes(st) && ['open', 'assigned', 'in_progress', 'done', 'disputed'].includes(t.status) && <p className="small" style={{ margin: 0 }}>{t.status === 'disputed' ? '🔒 The customer reported a problem, so your pay is on hold. Our team will contact you.' : <>✓ <b>The customer has paid and the booking is confirmed.</b> 🔒 Your {rupees(t.my_share_paise)} is locked in <Link to="/wallet">your wallet</Link> until the job is done and you enter their happy code.</>}</p>}
        <CustomerScore s={t.customer_score} />
        {t.customer_phone && <CallLink name={t.customer_name || 'the customer'} phone={t.customer_phone} />}
      </div>
      <Alerts list={t.alerts} />
      <VisitFor p={t.visit_for} />
      {!st && t.for_me && t.status === 'open' && <div className="card"><b>This customer picked you.</b> <Link to="/">Accept or decline →</Link></div>}
      {st === 'assigned' && (
        <div className="card stack">
          <b>When you arrive</b>
          <p className="small muted" style={{ margin: 0 }}>Ask the customer for the 4-digit start code on their booking. Five wrong codes and the customer gets a new one.</p>
          <CheckedForm className="row" summary={false} onSubmit={() => act.run(async () => { await post(`/tasks/${id}/start`, { otp }); setOtp(''); reload() })}>
            <label className="tk-code"><input inputMode="numeric" aria-label="Start code" required pattern="[0-9]{4}" data-msg="Enter the 4 digits of the code." maxLength={4} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} placeholder="0000" style={{ width: 120, fontSize: '1.4rem', letterSpacing: '.3em' }} /></label>
            <button disabled={act.busy}>Start the task</button>
          </CheckedForm>
          <button className="ghost small" disabled={act.busy} onClick={() => window.confirm(t.for_me ? 'Cancel this job? The customer will have to find someone else.' : 'Step back from this task? It opens again for other helpers.') && act.run(async () => { await post(`/tasks/${id}/leave`); nav('/my-jobs') })}>I can't make it</button>
        </div>
      )}
      {st === 'started' && t.photos_ok && <div className="card"><PhotoUpload taskId={id} photos={t.photos} onDone={reload} /></div>}
      {st === 'started' && (
        <CheckedForm className="card stack" summary={false} onSubmit={() => act.run(async () => { await post(`/tasks/${id}/finish`, { note, wellbeing: well }); reload() })}>
          <b>Finish the task</b>
          {t.care && t.visit_for && <WellbeingForm name={t.visit_for.name} value={well} onChange={setWell} />}
          <label>Short report for the customer<textarea required minLength={3} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you did, anything they should know." /></label>
          <button disabled={act.busy}>Mark as finished</button>
          <p className="small muted" style={{ margin: 0 }}>The customer then gets a happy code by email and on their booking. Ask them for it to complete the job.</p>
        </CheckedForm>
      )}
      {st === 'finished' && t.my_code_ok && t.status !== 'completed' && <div className="card"><b className="ok">Happy code accepted.</b> <span className="muted">The job completes when every helper on it has finished and entered their code.</span></div>}
      {st === 'finished' && !t.my_code_ok && ['in_progress', 'done'].includes(t.status) && (
        <CheckedForm className="card stack" summary={false} onSubmit={() => act.run(async () => { await post(`/tasks/${id}/finish-code`, { otp }); setOtp(''); reload() })}>
          <b>Enter the customer's happy code</b>
          <p className="small muted" style={{ margin: 0 }}>{direct ? `Collect ${rupees(t.my_share_paise)} from the customer, by UPI or cash, and ask for their happy code. The job is complete only when you enter it.` : `We sent it to the customer by email, and it's on their booking. It completes the job and unlocks your ${rupees(t.my_share_paise)}.`}</p>
          <div className="row">
            <label className="tk-code"><input inputMode="numeric" autoComplete="off" aria-label="Happy code" required pattern="[0-9]{4}" data-msg="Enter the 4 digits of the code." maxLength={4} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} placeholder="0000" style={{ width: 120, fontSize: '1.4rem', letterSpacing: '.3em' }} /></label>
            <button disabled={act.busy}>Complete the job</button>
          </div>
        </CheckedForm>
      )}
      {st === 'paid' && direct && <div className="card"><b className="ok">Job completed.</b> <span className="muted">The customer pays you {rupees(t.my_share_paise)} directly.</span></div>}
      {st === 'paid' && !direct && <div className="card"><b className="ok">🔓 {rupees(t.my_share_paise)} is unlocked in your wallet.</b> <Link to="/wallet">Withdraw it to your bank →</Link></div>}
      {t.status === 'completed' && st && <div className="card">{t.customer_rated ? <>You gave {t.customer_name || 'the customer'} <Stars n={t.customer_rated} /></> : <RateCustomer taskId={id} name={t.customer_name || 'the customer'} onDone={reload} />}</div>}
      <div className="row">{['assigned', 'started'].includes(st) && <SosButton taskId={id} onSent={reload} />}<Link to="/chats"><button className="ghost">Chat with the customer</button></Link></div>
      <Err>{act.error}</Err>
    </div>
  )
}

// other helpers' ratings of this customer; the customer never sees them
function CustomerScore({ s }) {
  if (!s?.ratings) return null
  return <div className="small muted">Helpers gave this customer ⭐ {s.rating} ({s.ratings})</div>
}

function RateCustomer({ taskId, name, onDone }) {
  return <StarForm title={`How was ${name} as a customer?`} hint="The customer doesn't see this. Helpers see only the stars; our team also reads your words."
    onSend={async (rating, body) => { await post(`/tasks/${taskId}/rate-customer`, { rating, body }); onDone() }} />
}

// what customers said about me, and my ratings of them
export function HelperRatings() {
  const [d, err, reload] = useLoad(() => get('/tasks/jobs/ratings'))
  if (err) return <Err>{err}</Err>
  if (!d) return <Loading />
  const todo = d.jobs.filter((j) => j.gave_rating == null)
  const done = d.jobs.filter((j) => j.rating != null || j.gave_rating != null)
  return (
    <div className="stack">
      <h1 style={{ margin: 0 }}>Ratings</h1>
      <div className="card ac-score"><b>{d.rating ?? '–'}</b><span>{d.ratings ? <><Stars n={Math.round(d.rating)} /><br />Your rating, from {d.ratings} customer rating{d.ratings > 1 ? 's' : ''}. Customers see it when they choose a helper.</> : 'No ratings yet. Customers can rate you once a job is completed.'}</span></div>
      {todo.length > 0 && <h2 className="ac-h2">Rate your customers</h2>}
      {todo.map((j) => (
        <div key={j.task_id} className="card stack">
          <div className="small muted">{j.service_name} · {when(j.starts_at)}</div>
          <RateCustomer taskId={j.task_id} name={j.customer_name} onDone={reload} />
        </div>
      ))}
      {done.length > 0 && <h2 className="ac-h2">Your completed jobs</h2>}
      {done.map((j) => (
        <div key={j.task_id} className="card stack">
          <div className="spread"><Link to={`/my-jobs/${j.task_id}`}><b>{j.service_name}</b></Link><span className="small muted">{when(j.starts_at)}</span></div>
          <div>{j.rating != null ? <>{j.customer_name} gave you <Stars n={j.rating} /></> : <span className="muted">{j.customer_name} hasn't rated you yet.</span>}{j.review && <p style={{ margin: '.3rem 0 0' }}>“{j.review}”</p>}</div>
          {j.gave_rating != null && <div className="small muted">You gave {j.customer_name} <Stars n={j.gave_rating} />{j.gave_note && ` “${j.gave_note}”`}</div>}
        </div>
      ))}
    </div>
  )
}

export function HelperProfile() {
  const { user } = useAuth()
  const [d, err, reload] = useLoad(() => get('/helpers/me'))
  const [money] = useLoad(() => (payOnline() ? get('/wallet/me') : Promise.resolve(null)))
  const [f, setF] = useState(null)
  const act = useAction()
  const nav = useNavigate()
  const want = useSearchParams()[0].get('service')   // came from "Join for this work" on the website: already ticked
  if (err) return <Err>{err}</Err>
  if (!d) return <Loading />
  const p = d.profile
  const missing = d.registration_missing || (p ? [] : ['services'])   // not sent by the version before, while an update runs
  const v = f || { regions: d.regions.filter((r) => r.pincode !== p?.pincode), skills: [...new Set([...(p?.skills || []), ...(!p && d.services.some((s) => s.slug === want) ? [want] : [])])], pincode: p?.pincode || user.pincode || '', college: p?.college || '', about: p?.about || '', other: !!p?.other_service || (!p && want === 'other'), otherName: p?.other_service || '', phone: phoneText(d.phone), times: toForm(d.availability), rupees: Object.fromEntries(d.services.map((s) => [s.slug, String((d.prices[s.slug] ?? s.price_paise) / 100)])) }
  const prices = Object.fromEntries(d.services.filter((s) => v.skills.includes(s.slug) && !s.for_business).map((s) => [s.slug, Math.round(+v.rupees[s.slug] * 100)]))
  const toggle = (slug) => setF({ ...v, skills: v.skills.includes(slug) ? v.skills.filter((x) => x !== slug) : [...v.skills, slug] })
  const trust = (
    <div className="card stack">
      <b>Trust</b>
      <div className="tk-trust">
        <span>{d.selfie_verified ? '✅ Selfie verified' : '⚠️ Selfie not verified yet'}</span>
        <span>⭐ {d.trust.rating ?? 'No ratings yet'}</span><span>{d.trust.tasks_done} tasks done</span>
        {d.trust.trust_score != null && <span>🛡️ Trust {d.trust.trust_score}/100</span>}
        {d.trust.badges.map((b) => <span key={b}>Care-cleared: {b.replaceAll('_', ' ')}</span>)}
      </div>
      <div>{d.checks.map((c) => <div key={c.kind} className="tk-check"><span>{c.label}{c.required && <span className="small muted"> · needed for care work</span>}</span><b className="small">{{ passed: '✅ Passed', failed: 'Not passed', pending: 'In progress', out_of_date: '⚠️ Out of date', none: 'Not done yet' }[c.state]}{c.state === 'passed' && c.valid_until ? ` until ${c.valid_until}` : ''}</b></div>)}</div>
      <p className="small muted" style={{ margin: 0 }}>Our team does these checks with you. Never send ID papers in the chat. Customers see the checks you passed.</p>
      {!d.selfie_verified && p?.status === 'pending' && <p className="small" style={{ margin: 0 }}>Your selfie is waiting for review.</p>}
      {!d.selfie_verified && p?.status !== 'pending' && <p className="small" style={{ margin: 0 }}>Take the selfie check on your <Link to="/profile">Profile</Link> page. {p?.status === 'approved' ? 'We need it to check who you are.' : "It's needed for approval."}</p>}
    </div>
  )
  const form = (done) => (
    <CheckedForm className="card stack" onSubmit={() => act.run(async () => { if (v.phone !== phoneText(d.phone)) await savePhone(v.phone); await put('/helpers/me', { skills: v.skills, other_service: v.other ? v.otherName.trim() : '', pincode: v.pincode, work_pincodes: v.regions.map((r) => r.pincode), college: v.college, about: v.about, prices, ...(!p && { availability: toServer(v.times) }) }); done() })}
      check={() => [!v.skills.length && !v.other && ['.tk-offers-top', 'Tick at least one service you can do.'], ...unadded(), ...(p ? [] : timesWrong(v.times))]}>
      <Offers services={d.services} fee={d.fee_percent} chosen={v.skills} onToggle={toggle} rupeesOf={v.rupees} onPrice={(slug, r) => setF({ ...v, rupees: { ...v.rupees, [slug]: r } })}
        other={v.other} onOther={(other) => setF({ ...v, other })} otherName={v.otherName} onOtherName={(otherName) => setF({ ...v, otherName })} />
      <Regions home={v.pincode} onHome={(pincode) => setF({ ...v, pincode })} list={v.regions} onList={(change) => setF((x) => ({ ...(x || v), regions: change((x || v).regions) }))} />
      {!p && <FreeTimes value={v.times} onChange={(times) => setF({ ...v, times })} />}
      <div className="row">
        <label>College and course (if you study)<input maxLength={120} value={v.college} onChange={(e) => setF({ ...v, college: e.target.value })} /></label>
      </div>
      <PhoneField value={v.phone} onChange={(phone) => setF({ ...v, phone })} hint="Customers see it only after you accept their job." />
      <label>About you<textarea rows={3} maxLength={600} value={v.about} onChange={(e) => setF({ ...v, about: e.target.value })} placeholder="Languages you speak, and your experience." /></label>
      <button disabled={act.busy}>{act.busy ? 'Saving…' : p ? 'Save' : 'Save and continue'}</button>
      <Err>{act.error}</Err>
    </CheckedForm>
  )
  if (missing.length) return <Registration missing={missing} kycOn={partOn('helper_kyc')} policeOn={partOn('helper_police')} reload={reload} form={form} />
  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <h1 style={{ margin: 0 }}>My helper profile</h1>
      {p.status === 'pending' ? <ApprovalPending /> : <div className="card"><b>Status:</b> {HELPER_STATUS[p.status]}</div>}
      {money && <><HelperMoney w={money} /><Link to="/wallet">Open my wallet and withdraw →</Link></>}
      <FreeTimesCard a={d.availability} />
      <KycCards approved={p.status === 'approved'} />
      {partOn('helper_police') && <PoliceCard />}
      {trust}
      {partOn('helper_browse') && <PhotoChoice state={d.photo_state} photo={d.trust.photo} onDone={reload} />}
      {form(() => nav(THANKS))}
    </div>
  )
}

// a pincode typed under "Add another region" that wasn't added: without this it would be lost without a word
const unadded = () => {
  const box = document.querySelector('input[name=another-region]')
  return box?.value && box.dataset.pin === 'bad' ? [['input[name=another-region]', "This region isn't added. Correct the pincode, or empty this box."]] : []
}

// Where they can work: the area around their home, and up to 10 more, each added by its pincode.
const MOST_REGIONS = 10
function Regions({ home, onHome, list, onList }) {
  const [more, setMore] = useState('')
  const add = ({ pincode, district, state }) => {
    if (pincode !== home) onList((l) => (l.length >= MOST_REGIONS || l.some((r) => r.pincode === pincode) ? l : [...l, { pincode, district, state }]))
    setMore('')
  }
  return (
    <fieldset className="tk-regions stack">
      <legend>Regions where you can work</legend>
      <PincodeInput required label="Your home pincode" value={home} onChange={onHome} />
      <p className="small muted" style={{ margin: 0 }}>You get requests from the district around it. Can you work in other regions too? Add a pincode from each.</p>
      {list.length > 0 && <ul>{list.map((r) => <li key={r.pincode}>📍 {r.district} <span className="small muted">{r.pincode}, {r.state}</span>
        <button type="button" className="ghost" aria-label={`Remove ${r.district} ${r.pincode}`} onClick={() => onList((l) => l.filter((x) => x.pincode !== r.pincode))}>✕</button></li>)}</ul>}
      {list.length < MOST_REGIONS ? <PincodeInput name="another-region" label="Add another region (its pincode)" value={more} onChange={setMore} onFound={add} />
        : <p className="small muted" style={{ margin: 0 }}>You have added {MOST_REGIONS} regions, the most you can have.</p>}
    </fieldset>
  )
}

// "Work with us" for someone signed in as a customer: the same email becomes a helper account; then they choose services.
export function StartWorking() {
  const { user } = useAuth()
  const [f, setF] = useState({ date_of_birth: '', gender: '', pincode: user.pincode || '', phone: phoneText(user.phone) })
  const act = useAction()
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = (e) => {
    e.preventDefault()
    act.run(async () => setAuth(await post('/auth/me/become-helper', { ...f, date_of_birth: f.date_of_birth || null, gender: f.gender || null })))
  }
  return (
    <div className="stack" style={{ maxWidth: 560 }}>
      <h1 style={{ margin: 0 }}>Work with us</h1>
      <p style={{ margin: 0 }}>Earn by helping people near your home. Next, you choose your services and see what you earn for each one.</p>
      <CheckedForm className="card stack" onSubmit={save}>
        {!user.date_of_birth && <BirthDate value={f.date_of_birth} onChange={(date_of_birth) => setF((x) => ({ ...x, date_of_birth }))} />}
        {!user.gender && <label>I am<select required value={f.gender} onChange={set('gender')}><option value="" disabled>Choose</option>{GENDERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>}
        <PhoneField value={f.phone} onChange={(phone) => setF({ ...f, phone })} hint="Customers see it only after you accept their job." />
        <PincodeInput required label="Your pincode" value={f.pincode} onChange={(pincode) => setF({ ...f, pincode })} />
        <p className="small warn" style={{ margin: 0 }}><b>{user.email} becomes a helper account.</b> You can't book help with it any more. To keep booking too, sign out and register as a helper with another email.</p>
        <button disabled={act.busy}>Continue and choose services</button>
        <Err>{act.error}</Err>
      </CheckedForm>
    </div>
  )
}

// The services to choose from. The fee, the standard prices and their limits come from
// Admin → Services & prices; a helper sets their own price within the limits.
function Offers({ services, fee: percent, chosen, onToggle, rupeesOf, onPrice, other, onOther, otherName, onOtherName }) {
  const per = (s) => s.price_type === 'hourly' && <i>/hour</i>
  const fee = payOnline() ? percent : 0   // paid directly: nothing is taken
  return (
    <fieldset className="tk-offers">
      <legend>Services and what you earn</legend>
      <div className="tk-offers-top" />
      <p className="small muted" style={{ margin: 0 }}>Tick a service to set your price. You can change it any time; bookings already made keep their price.{payOnline() && ` We keep ${fee}% of what the customer pays, and the rest is yours.`}</p>
      {!payOnline() && <p className="tk-free"><b>It's free for now: you keep the full amount.</b> The customer pays you directly when the service is complete. A fee may come later, and we'll tell you before it starts.</p>}
      {services.map((s) => {
        const on = chosen.includes(s.slug)
        const edit = on && !s.for_business
        const price = Math.round(+rupeesOf[s.slug] * 100) || 0
        const cut = Math.round(price * fee / 100)
        const info = [s.price_type === 'hourly' ? s.min_hours > 1 && `at least ${s.min_hours} hours` : howLong(s.duration_minutes), s.needs_badge && 'needs care clearance', s.for_business && 'business shift'].filter(Boolean).join(' · ')
        return (
          <label key={s.slug} className={on ? 'tk-offer on' : 'tk-offer'}>
            <input type="checkbox" checked={on} onChange={() => onToggle(s.slug)} />
            <span className="tk-offer-name"><b>{SERVICE_ICONS[s.slug]} {s.name}</b>{info && <span className="small muted">{info}</span>}
              {edit && <span className="small muted">You can ask {rupees(s.min_price_paise)} to {rupees(s.max_price_paise)}</span>}</span>
            <span className="tk-offer-sum"><small>{edit ? 'Your price' : 'Price'}{edit && per(s)}</small>
              {edit ? <span className="tk-offer-in">₹<input type="number" inputMode="numeric" required step={1} min={s.min_price_paise / 100} max={s.max_price_paise / 100} aria-label={`Your price for ${s.name}`} value={rupeesOf[s.slug]} onChange={(e) => onPrice(s.slug, e.target.value)} /></span> : <>{rupees(price)}{per(s)}</>}</span>
            <span className="tk-offer-sum"><small>Our fee{fee > 0 && ` ${fee}%`}</small>{fee > 0 ? <>−{rupees(cut)}</> : 'Free for now'}</span>
            <span className="tk-offer-sum get"><small>You earn</small>{rupees(price - cut)}{per(s)}</span>
          </label>
        )
      })}
      <div className={other ? 'tk-offer tk-other on' : 'tk-offer tk-other'}>
        <input id="other-service" type="checkbox" checked={other} onChange={(e) => onOther(e.target.checked)} />
        <label htmlFor="other-service" className="tk-offer-name"><b>➕ Other</b><span className="small muted">A service that isn't in this list</span></label>
        {other && (
          <label className="tk-other-name">Which service can you provide? (required)
            <input required autoFocus={!otherName} maxLength={80} pattern=".*\S.*\S.*" title="Type the name of the service" value={otherName} onChange={(e) => onOtherName(e.target.value)} placeholder="For example: yoga teacher" />
            <span className="small muted">We send this to our team. If we add the service, you can tick it here and set your price.</span>
          </label>
        )}
      </div>
    </fieldset>
  )
}
