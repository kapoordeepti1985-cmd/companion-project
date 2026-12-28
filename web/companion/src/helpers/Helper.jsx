// Helpers: profile (skills, their own charges, area, college, bank account), requests from customers who picked
// them, job board near them, start with the customer's code, finish with a report, then the customer's happy code
// completes the job. Their share is locked in the wallet until then; after it they withdraw it to the bank.
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { get, post, put } from '@shared/api.js'
import { payOnline } from '@shared/brand.js'
import { howLong, phoneText, rupees, when } from '@shared/format.js'
import { PincodeInput } from '@shared/pincode.jsx'
import { Err, Loading, useAction, useLoad } from '@shared/ui.jsx'
import { Alerts, PhotoUpload, PlanRequests, SosButton, WellbeingForm } from './Care.jsx'
import { SERVICE_ICONS } from './content.js'
import { CallLink, PhoneField, savePhone, Status, VisitFor } from './Customer.jsx'
import { HelperMoney } from '../Wallet.jsx'
import './helpers.css'

const HELPER_STATUS = {
  pending: 'Waiting for approval. Our team will call you to check your ID; then you can take tasks.',
  approved: 'Approved. You can take tasks.',
  rejected: 'Not approved. Write to us through the Contact page if you think this is a mistake.',
  paused: 'Paused by our team. Write to us through the Contact page.',
}

export function Jobs() {
  const [d, err, reload] = useLoad(() => get('/tasks/jobs/open'))
  const nav = useNavigate()
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!d) return <Loading />
  if (!d.approved) {
    return (
      <div className="card stack" style={{ maxWidth: 640 }}>
        <h1 style={{ margin: 0 }}>Welcome, helper!</h1>
        <p style={{ margin: 0 }}>{d.status ? HELPER_STATUS[d.status] : 'Fill your helper profile to get started: what you can do, what you charge and where you live.'}</p>
        <Link to="/helper-profile"><button>{d.status ? 'Open my helper profile' : 'Fill my helper profile'}</button></Link>
      </div>
    )
  }
  return (
    <div className="stack">
      <div className="tk-head"><h1 style={{ margin: 0 }}>Tasks near you</h1><button className="ghost" onClick={reload}>Refresh</button></div>
      <PlanRequests />
      {!d.jobs.length && <p className="muted">No requests right now. Customers can pick you from the list of helpers near them. Add more skills in your <Link to="/helper-profile">helper profile</Link>, or check again later.</p>}
      {d.jobs.map((t) => (
        <div key={t.task_id} className="card stack">
          {t.for_me && <span><span className="tk-status">Asked for you</span> <span className="small muted">Answer by {when(t.respond_by)}</span></span>}
          <div className="spread"><b>{SERVICE_ICONS[t.service_slug]} {t.service_name}</b><b className="ok">You earn {rupees(t.my_share_paise)}</b></div>
          <div className="small muted">{when(t.starts_at)}{t.hours ? ` · ${t.hours} h` : t.duration_minutes ? ` · ${howLong(t.duration_minutes)}` : ''} · {t.area || ''} {t.city} {t.pincode}{t.kind === 'shift' ? ` · ${t.slots_left} of ${t.helpers_needed} places left` : ''}</div>
          {t.pay_mode !== 'direct' && <div className="small ok">✓ The customer has already paid</div>}
          {t.details && <p style={{ margin: 0 }}>{t.details}</p>}
          <div className="row">
            <button disabled={act.busy} onClick={() => act.run(async () => { await post(`/tasks/${t.task_id}/take`); nav(`/my-jobs/${t.task_id}`) })}>{t.for_me ? 'Accept' : 'Take this task'}</button>
            {t.for_me && <button className="ghost" disabled={act.busy} onClick={() => window.confirm('Decline this request? The customer will pick someone else.') && act.run(async () => { await post(`/tasks/${t.task_id}/decline`); reload() })}>Decline</button>}
          </div>
        </div>
      ))}
      <Err>{act.error}</Err>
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
        <b className="ok">{direct ? `The customer pays you ${rupees(t.my_share_paise)} after the job` : `You earn ${rupees(t.my_share_paise)}`}</b>
        {!direct && ['assigned', 'started', 'finished'].includes(st) && ['open', 'assigned', 'in_progress', 'done', 'disputed'].includes(t.status) && <p className="small" style={{ margin: 0 }}>{t.status === 'disputed' ? '🔒 The customer reported a problem, so your pay is on hold. Our team will contact you.' : <>✓ <b>The customer has paid and the booking is confirmed.</b> 🔒 Your {rupees(t.my_share_paise)} is locked in <Link to="/wallet">your wallet</Link> until the job is done and you enter their happy code.</>}</p>}
        {t.customer_phone && <CallLink name={t.customer_name || 'the customer'} phone={t.customer_phone} />}
      </div>
      <Alerts list={t.alerts} />
      <VisitFor p={t.visit_for} />
      {!st && t.for_me && t.status === 'open' && <div className="card"><b>This customer picked you.</b> <Link to="/">Accept or decline →</Link></div>}
      {st === 'assigned' && (
        <div className="card stack">
          <b>When you arrive</b>
          <p className="small muted" style={{ margin: 0 }}>Ask the customer for the 4-digit start code on their booking. Five wrong codes and the customer gets a new one.</p>
          <div className="row">
            <input inputMode="numeric" maxLength={4} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} placeholder="0000" style={{ width: 120, fontSize: '1.4rem', letterSpacing: '.3em' }} />
            <button disabled={act.busy || otp.length !== 4} onClick={() => act.run(async () => { await post(`/tasks/${id}/start`, { otp }); setOtp(''); reload() })}>Start the task</button>
          </div>
          <button className="ghost small" disabled={act.busy} onClick={() => window.confirm(t.for_me ? 'Cancel this job? The customer will have to find someone else.' : 'Step back from this task? It opens again for other helpers.') && act.run(async () => { await post(`/tasks/${id}/leave`); nav('/my-jobs') })}>I can't make it</button>
        </div>
      )}
      {st === 'started' && t.photos_ok && <div className="card"><PhotoUpload taskId={id} photos={t.photos} onDone={reload} /></div>}
      {st === 'started' && (
        <div className="card stack">
          <b>Finish the task</b>
          {t.care && t.visit_for && <WellbeingForm name={t.visit_for.name} value={well} onChange={setWell} />}
          <label>Short report for the customer<textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you did, anything they should know." /></label>
          <button disabled={act.busy || note.trim().length < 3} onClick={() => act.run(async () => { await post(`/tasks/${id}/finish`, { note, wellbeing: well }); reload() })}>Mark as finished</button>
          <p className="small muted" style={{ margin: 0 }}>The customer then gets a happy code by email and on their booking. Ask them for it to complete the job.</p>
        </div>
      )}
      {st === 'finished' && t.my_code_ok && t.status !== 'completed' && <div className="card"><b className="ok">Happy code accepted.</b> <span className="muted">The job completes when every helper on it has finished and entered their code.</span></div>}
      {st === 'finished' && !t.my_code_ok && ['in_progress', 'done'].includes(t.status) && (
        <form className="card stack" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await post(`/tasks/${id}/finish-code`, { otp }); setOtp(''); reload() }) }}>
          <b>Enter the customer's happy code</b>
          <p className="small muted" style={{ margin: 0 }}>{direct ? `Collect ${rupees(t.my_share_paise)} from the customer, by UPI or cash, and ask for their happy code.` : `We sent it to the customer by email, and it's on their booking. It completes the job and unlocks your ${rupees(t.my_share_paise)}.`}</p>
          <div className="row">
            <input inputMode="numeric" autoComplete="off" aria-label="Happy code" maxLength={4} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} placeholder="0000" style={{ width: 120, fontSize: '1.4rem', letterSpacing: '.3em' }} />
            <button disabled={act.busy || otp.length !== 4}>Complete the job</button>
          </div>
        </form>
      )}
      {st === 'paid' && direct && <div className="card"><b className="ok">Job completed.</b> <span className="muted">The customer pays you {rupees(t.my_share_paise)} directly.</span></div>}
      {st === 'paid' && !direct && <div className="card"><b className="ok">🔓 {rupees(t.my_share_paise)} is unlocked in your wallet.</b> <Link to="/wallet">Withdraw it to your bank →</Link></div>}
      <div className="row">{['assigned', 'started'].includes(st) && <SosButton taskId={id} onSent={reload} />}<Link to="/chats"><button className="ghost">Chat with the customer</button></Link></div>
      <Err>{act.error}</Err>
    </div>
  )
}

export function HelperProfile() {
  const [d, err, reload] = useLoad(() => get('/helpers/me'))
  const [bank, , reloadBank] = useLoad(() => get('/payments/payout-account'))
  const [money] = useLoad(() => (payOnline() ? get('/wallet/me') : Promise.resolve(null)))
  const [f, setF] = useState(null)
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!d) return <Loading />
  const p = d.profile
  const v = f || { skills: [...(p?.skills || [])], pincode: p?.pincode || '', college: p?.college || '', about: p?.about || '', phone: phoneText(d.phone), rupees: Object.fromEntries(d.services.filter((s) => !s.for_business).map((s) => [s.slug, String((d.prices[s.slug] || s.price_paise) / 100)])) }
  const prices = Object.fromEntries(v.skills.filter((k) => v.rupees[k] != null).map((k) => [k, Math.round(Number(v.rupees[k]) * 100)]))
  const toggle = (slug) => setF({ ...v, skills: v.skills.includes(slug) ? v.skills.filter((x) => x !== slug) : [...v.skills, slug] })
  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <h1 style={{ margin: 0 }}>My helper profile</h1>
      {p && <div className="card"><b>Status:</b> {HELPER_STATUS[p.status]}</div>}
      {money && <><HelperMoney w={money} /><Link to="/wallet">Open my wallet and withdraw →</Link></>}
      <div className="card stack">
        <b>Trust</b>
        <div className="tk-trust">
          <span>{d.selfie_verified ? '✅ Selfie verified' : '⚠️ Selfie not verified yet'}</span>
          <span>⭐ {d.trust.rating ?? 'No ratings yet'}</span><span>{d.trust.tasks_done} tasks done</span>
          {d.trust.trust_score != null && <span>🛡️ Trust {d.trust.trust_score}/100</span>}
          {d.trust.badges.map((b) => <span key={b}>Care-cleared: {b.replaceAll('_', ' ')}</span>)}
        </div>
        <div>{d.checks.map((c) => <div key={c.kind} className="tk-check"><span>{c.label}{c.required && <span className="small muted"> · needed for care work</span>}</span><b className="small">{{ passed: '✅ Passed', failed: 'Not passed', pending: 'In progress', out_of_date: '⚠️ Out of date', none: 'Not done yet' }[c.state]}{c.state === 'passed' && c.valid_until ? ` until ${c.valid_until}` : ''}</b></div>)}</div>
        <p className="small muted" style={{ margin: 0 }}>Our team does these checks with you. Don't send ID papers in the chat. Customers see the checks you passed.</p>
        {!d.selfie_verified && <p className="small" style={{ margin: 0 }}>Take the selfie check on your <Link to="/profile">Profile</Link> page. It's needed for approval.</p>}
      </div>
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); act.run(async () => { if (v.phone !== phoneText(d.phone)) await savePhone(v.phone); await put('/helpers/me', { skills: v.skills, pincode: v.pincode, college: v.college, about: v.about, prices }); setF(null); reload() }) }}>
        <b>What can you do?</b>
        <div className="hm-grid" style={{ marginTop: 0 }}>
          {d.services.map((s) => (
            <label key={s.slug} className="card row" style={{ cursor: 'pointer', margin: 0, flexWrap: 'nowrap' }}>
              <input type="checkbox" checked={v.skills.includes(s.slug)} onChange={() => toggle(s.slug)} />
              <span>{SERVICE_ICONS[s.slug]} {s.name}{s.needs_badge && <span className="small muted"> · needs care clearance</span>}</span>
            </label>
          ))}
        </div>
        {v.skills.some((k) => v.rupees[k] != null) && (
          <div className="stack">
            <b>What do you charge?</b>
            <p className="small muted" style={{ margin: 0 }}>This is what the customer pays. {payOnline() ? `Our ${d.margin_percent}% fee is taken only when you complete a job.` : 'They pay you directly after the job, and you keep all of it.'} You can change it any time; bookings already made keep their price.</p>
            {d.services.filter((s) => v.skills.includes(s.slug) && !s.for_business).map((s) => (
              <label key={s.slug} className="tk-charge">
                <span>{s.name}<span className="small muted"> · {s.price_type === 'hourly' ? 'per hour' : `per task${s.duration_minutes ? ` (${howLong(s.duration_minutes)})` : ''}`}, usually {rupees(s.price_paise)}</span></span>
                <span className="tk-charge-in">₹ <input type="number" required min={10} max={100000} step={1} value={v.rupees[s.slug]} onChange={(e) => setF({ ...v, rupees: { ...v.rupees, [s.slug]: e.target.value } })} /></span>
                <span className="small muted">You get {rupees(prices[s.slug] - Math.round(prices[s.slug] * d.margin_percent / 100)) || '₹0'}</span>
              </label>
            ))}
          </div>
        )}
        {d.services.some((s) => s.for_business && v.skills.includes(s.slug)) && <p className="small muted" style={{ margin: 0 }}>Business shifts pay the same rate to every helper, so there's no charge to set.</p>}
        <div className="row">
          <PincodeInput required label="Your pincode (tasks near it)" value={v.pincode} onChange={(pincode) => setF({ ...v, pincode })} />
          <label>College and course (if you study)<input maxLength={120} value={v.college} onChange={(e) => setF({ ...v, college: e.target.value })} /></label>
        </div>
        <PhoneField value={v.phone} onChange={(phone) => setF({ ...v, phone })} hint="Customers see it only after you accept their job." />
        <label>About you<textarea rows={3} maxLength={600} value={v.about} onChange={(e) => setF({ ...v, about: e.target.value })} placeholder="Languages, experience, the hours you're usually free." /></label>
        <button disabled={act.busy || !v.skills.length}>{p ? 'Save' : 'Send for approval'}</button>
        <Err>{act.error}</Err>
      </form>
      {payOnline() && <BankAccount current={bank} onSaved={reloadBank} />}
    </div>
  )
}

function BankAccount({ current, onSaved }) {
  const empty = { holder_name: '', account_number: '', confirm: '', ifsc: '' }
  const [f, setF] = useState(null)
  const act = useAction()
  const v = f || empty
  const mismatch = v.confirm && v.account_number.replace(/\s/g, '') !== v.confirm.replace(/\s/g, '')
  return (
    <div className="card stack">
      <b>Bank account for payouts</b>
      <p className="small muted" style={{ margin: 0 }}>Your share of each task is locked in your wallet until you enter the customer's happy code. When you withdraw, Razorpay sends it to this account. The account number is stored encrypted; only the last 4 digits are shown.</p>
      {current?.bank_added && !f ? (
        <div className="spread"><span><b>{current.holder_name}</b> · ••••{current.account_last4} · {current.ifsc}</span><button className="ghost small" onClick={() => setF(empty)}>Change</button></div>
      ) : (
        <form className="stack" autoComplete="off" onSubmit={(e) => { e.preventDefault(); if (!mismatch) act.run(async () => { await put('/payments/payout-account', { holder_name: v.holder_name, account_number: v.account_number, ifsc: v.ifsc }); setF(null); onSaved() }) }}>
          <label>Name on the account<input required minLength={3} value={v.holder_name} onChange={(e) => setF({ ...v, holder_name: e.target.value })} /></label>
          <label>Account number<input required inputMode="numeric" value={v.account_number} onChange={(e) => setF({ ...v, account_number: e.target.value.replace(/[^\d ]/g, '') })} /></label>
          <label>Account number again<input required inputMode="numeric" value={v.confirm} onPaste={(e) => e.preventDefault()} onChange={(e) => setF({ ...v, confirm: e.target.value.replace(/[^\d ]/g, '') })} />
            {mismatch && <span className="small warn">The two numbers don't match.</span>}</label>
          <label>IFSC<input required maxLength={11} value={v.ifsc} onChange={(e) => setF({ ...v, ifsc: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="e.g. HDFC0001234" /></label>
          <button disabled={act.busy || mismatch}>Save bank account</button>
          <Err>{act.error}</Err>
        </form>
      )}
    </div>
  )
}
