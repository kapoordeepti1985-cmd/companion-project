// Customers: pick a service, book it (the price is held in the wallet), follow the task, share the start code,
// confirm the job (only then the helper is paid), rate the helper.
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { get, post } from '@shared/api.js'
import { indiaDay, rupees, when } from '@shared/format.js'
import { PincodeInput } from '@shared/pincode.jsx'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import { RechargeModal } from '../Wallet.jsx'
import { CATEGORY_ICONS } from './content.js'
import { priceLine, ServiceCard, useCatalogue } from './HelperSite.jsx'
import './helpers.css'

export const TASK_STATUS = {
  open: 'Looking for a helper', assigned: 'Helper on the way', in_progress: 'In progress', done: 'Done: please confirm',
  completed: 'Completed', cancelled: 'Cancelled', expired: 'No helper was free', disputed: 'Problem reported',
}

export function Status({ s }) { return <span className={`tk-status ${s}`}>{TASK_STATUS[s] || s}</span> }

// signed-in home for customers: all services
export function BookHome() {
  const [cat, err] = useCatalogue()
  if (err) return <Err>{err}</Err>
  if (!cat) return <Loading />
  return (
    <div className="stack">
      <div className="tk-head"><h1 style={{ margin: 0 }}>What do you need help with?</h1><Link to="/my-tasks"><button className="ghost">My tasks</button></Link></div>
      {Object.entries(cat.categories).map(([key, name]) => {
        const list = cat.services.filter((s) => s.category === key)
        if (!list.length) return null
        return <div key={key}><h2 className="small muted" style={{ margin: '1rem 0 0' }}>{CATEGORY_ICONS[key]} {name}</h2><div className="hm-grid">{list.map((s) => <ServiceCard key={s.slug} s={s} />)}</div></div>
      })}
    </div>
  )
}

function money(item, hours, helpers) {
  if (!item) return 0
  return item.price_type === 'hourly' ? item.price_paise * hours * helpers : item.price_paise * helpers
}

export function BookTask() {
  const { slug } = useParams()
  const nav = useNavigate()
  const [cat, err] = useCatalogue()
  const [wallet, , reloadWallet] = useLoad(() => get('/wallet/me'))
  const item = cat?.services.find((s) => s.slug === slug)
  const [f, setF] = useState({ day: indiaDay(1), start: '10:00', hours: 0, helpers: 1, details: '', address: '', area: '', landmark: '', pincode: '', company_name: '', gstin: '' })
  const [topUp, setTopUp] = useState(null)
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!cat) return <Loading />
  if (!item) return <p>This service isn't available. <Link to="/">See all services</Link></p>
  const hours = Math.max(f.hours || item.min_hours || 1, item.min_hours || 1)
  const helpers = item.for_business ? f.helpers : 1
  const total = money(item, hours, helpers)
  const set = (k) => (e) => setF({ ...f, [k]: e.target ? e.target.value : e })
  const submit = (e) => {
    e.preventDefault()
    if (wallet && wallet.available_paise < total) { setTopUp(total - wallet.available_paise); return }
    act.run(async () => {
      const t = await post('/tasks', { ...f, hours, helpers, service_slug: slug })
      nav(`/my-tasks/${t.task_id}`)
    })
  }
  const times = []
  for (let h = 6; h <= 21; h++) for (const m of ['00', '30']) times.push(`${String(h).padStart(2, '0')}:${m}`)
  return (
    <form className="card stack" onSubmit={submit} style={{ maxWidth: 640 }}>
      <Link to="/" className="small">← All services</Link>
      <h1 style={{ margin: 0 }}>{item.name}</h1>
      <p className="muted" style={{ margin: 0 }}>{item.description} <b>{priceLine(item)}</b></p>
      {item.needs_badge && <p className="small muted" style={{ margin: 0 }}>🛡️ Only helpers our team has cleared for care work can take this task.</p>}
      <div className="row">
        <label>Day<input type="date" required min={indiaDay(0)} max={indiaDay(cat.max_days_ahead)} value={f.day} onChange={set('day')} /></label>
        <label>Start<select value={f.start} onChange={set('start')}>{times.map((t) => <option key={t}>{t}</option>)}</select></label>
        {item.price_type === 'hourly' && (
          <label>Hours<select value={hours} onChange={(e) => setF({ ...f, hours: +e.target.value })}>
            {Array.from({ length: 12 - (item.min_hours || 1) + 1 }, (_, i) => i + (item.min_hours || 1)).map((h) => <option key={h} value={h}>{h}</option>)}
          </select></label>
        )}
        {item.for_business && <label>Helpers<input type="number" min={1} max={25} value={f.helpers} onChange={(e) => setF({ ...f, helpers: Math.max(1, Math.min(25, +e.target.value || 1)) })} style={{ width: 90 }} /></label>}
      </div>
      <label>What should the helper do?<textarea rows={3} maxLength={1000} value={f.details} onChange={set('details')} placeholder="The more you tell, the better the help. Don't share phone numbers here; use the chat after a helper takes the task." /></label>
      <label>Address<input required minLength={5} maxLength={300} value={f.address} onChange={set('address')} placeholder="House / flat, building, street" /></label>
      <div className="row">
        <label>Area<input maxLength={120} value={f.area} onChange={set('area')} placeholder="Sector / locality" /></label>
        <label>Landmark<input maxLength={120} value={f.landmark} onChange={set('landmark')} /></label>
        <PincodeInput required value={f.pincode} onChange={set('pincode')} />
      </div>
      {item.for_business && (
        <div className="row">
          <label>Company name<input required maxLength={120} value={f.company_name} onChange={set('company_name')} /></label>
          <label>GSTIN (optional)<input maxLength={15} value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></label>
        </div>
      )}
      <div className="card" style={{ background: 'var(--bg)' }}>
        <div className="tk-price">
          <span>{item.price_type === 'hourly' ? `${rupees(item.price_paise)} × ${hours} h${helpers > 1 ? ` × ${helpers} helpers` : ''}` : `${rupees(item.price_paise)}${helpers > 1 ? ` × ${helpers}` : ''}`}</span><b>{rupees(total)}</b>
          <span className="small muted">Your wallet</span><span className="small muted">{wallet ? rupees(wallet.available_paise) : '…'}</span>
        </div>
        <p className="small muted" style={{ margin: '.6rem 0 0' }}>The amount is <b>held</b> in your wallet, not paid. The helper is paid only after the job is done and you confirm it. Free cancellation until {cat.cancel_free_hours} hours before the start, or any time before a helper takes the task. If no helper takes it, the full amount comes back.</p>
      </div>
      <button disabled={act.busy}>{act.busy ? 'Booking…' : `Book for ${rupees(total)}`}</button>
      <Err>{act.error}</Err>
      {topUp && (
        <RechargeModal title={`Add ${rupees(topUp)} to book`} amounts={[topUp]}
          intro={<p style={{ margin: 0 }}>This booking is <b>{rupees(total)}</b>. Your wallet has {rupees(wallet?.available_paise) || '₹0'}, so you need <b>{rupees(topUp)}</b> more.</p>}
          onClose={() => setTopUp(null)} onDone={() => { setTopUp(null); reloadWallet() }} />
      )}
    </form>
  )
}

export function MyTasks() {
  const [rows, err] = useLoad(() => get('/tasks/mine'))
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  return (
    <div className="stack">
      <div className="tk-head"><h1 style={{ margin: 0 }}>My tasks</h1><Link to="/"><button>Book a helper</button></Link></div>
      {!rows.length && <p className="muted">No tasks yet. <Link to="/">Book your first helper →</Link></p>}
      {rows.map((t) => (
        <Link key={t.task_id} to={`/my-tasks/${t.task_id}`} className="card tk-card">
          <div className="spread"><b>{t.service_name}</b><Status s={t.status} /></div>
          <div className="small muted">{when(t.starts_at)} · {t.area || t.city} · {rupees(t.amount_paise)}{t.kind === 'shift' && ` · ${t.helpers_needed} helpers`}</div>
        </Link>
      ))}
    </div>
  )
}

export function TaskDetail() {
  const { id } = useParams()
  const [t, err, reload] = useLoad(() => get(`/tasks/${id}`), [id])
  const act = useAction()
  const [ask, setAsk] = useState(null)   // 'cancel' | 'dispute' | {review helper}
  const [text, setText] = useState('')
  const [stars, setStars] = useState(5)
  if (err) return <Err>{err}</Err>
  if (!t) return <Loading />
  const run = (fn) => act.run(async () => { await fn(); setAsk(null); setText(''); reload() })
  const hrsLeft = (new Date(t.starts_at) - Date.now()) / 3600000
  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <Link to="/my-tasks" className="small">← My tasks</Link>
      <div className="card stack">
        <div className="spread"><h1 style={{ margin: 0 }}>{t.service_name}</h1><Status s={t.status} /></div>
        <p style={{ margin: 0 }}>{when(t.starts_at)}{t.hours ? ` · ${t.hours} h` : ''}{t.kind === 'shift' ? ` · ${t.helpers_needed} helpers` : ''}</p>
        <p className="muted" style={{ margin: 0 }}>{[t.address, t.area, t.landmark, t.city, t.pincode].filter(Boolean).join(', ')}</p>
        {t.details && <p style={{ margin: 0 }}>{t.details}</p>}
        <div className="tk-price">
          <span>Price (held in your wallet until you confirm)</span><b>{rupees(t.amount_paise)}</b>
          {t.refund_paise > 0 && <><span>Returned to your wallet</span><b>{rupees(t.refund_paise)}</b></>}
        </div>
        {t.company_name && <p className="small muted" style={{ margin: 0 }}>{t.company_name}{t.gstin && ` · GSTIN ${t.gstin}`}</p>}
      </div>

      {t.status === 'open' && <div className="card"><b>Finding a helper near you…</b><p className="small muted" style={{ marginBottom: 0 }}>We'll tell you as soon as a verified helper takes it{t.slots_left < t.helpers_needed ? ` (${t.helpers_needed - t.slots_left} of ${t.helpers_needed} places filled)` : ''}. If nobody takes it by the start time, the full amount comes back to your wallet.</p></div>}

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
          </div>
          {h.start_otp && <div><span className="small muted">Start code: read it out when {h.name} arrives</span><div className="tk-otp">{h.start_otp}</div></div>}
          {h.finish_note && <p style={{ margin: 0 }}><b>Report:</b> {h.finish_note}</p>}
          {t.status === 'completed' && <button className="ghost small" onClick={() => setAsk({ review: h })}>Rate {h.name}</button>}
        </div>
      ))}

      {t.status === 'done' && (
        <div className="card stack">
          <b>Is the job done?</b>
          <p className="small muted" style={{ margin: 0 }}>Confirm to pay the helper. If you don't, it confirms by itself 24 hours after the helper finished. Not happy? Report a problem and we hold the payment while we look into it.</p>
          <div className="row">
            <button disabled={act.busy} onClick={() => run(() => post(`/tasks/${id}/confirm`))}>Yes, confirm and pay</button>
            <button className="ghost" onClick={() => setAsk('dispute')}>Report a problem</button>
          </div>
        </div>
      )}
      <div className="row">
        {t.helpers.length > 0 && <Link to="/chats"><button className="ghost">Chat with your helper</button></Link>}
        {['open', 'assigned'].includes(t.status) && <button className="ghost" onClick={() => setAsk('cancel')}>Cancel task</button>}
        {['assigned', 'in_progress'].includes(t.status) && <button className="ghost" onClick={() => setAsk('dispute')}>Report a problem</button>}
      </div>
      <Err>{act.error}</Err>

      {ask === 'cancel' && (
        <Modal title="Cancel this task?" onClose={() => setAsk(null)}>
          <div className="stack">
            <p style={{ margin: 0 }}>{t.status === 'open' || hrsLeft >= 24 ? `The full ${rupees(t.amount_paise)} comes back to your wallet.` : 'It\'s less than 24 hours to the start and a helper has kept the time free, so half comes back to your wallet and the helper gets a share of the rest.'}</p>
            <label>Reason (optional)<input maxLength={300} value={text} onChange={(e) => setText(e.target.value)} /></label>
            <button disabled={act.busy} onClick={() => run(() => post(`/tasks/${id}/cancel`, { reason: text }))}>Cancel the task</button>
            <Err>{act.error}</Err>
          </div>
        </Modal>
      )}
      {ask === 'dispute' && (
        <Modal title="Report a problem" onClose={() => setAsk(null)}>
          <div className="stack">
            <p style={{ margin: 0 }}>The payment stays on hold while our team looks into it. We'll contact you and the helper.</p>
            <label>What went wrong?<textarea rows={3} maxLength={300} required value={text} onChange={(e) => setText(e.target.value)} /></label>
            <button disabled={act.busy || !text.trim()} onClick={() => run(() => post(`/tasks/${id}/dispute`, { reason: text }))}>Send to support</button>
            <p className="small muted" style={{ margin: 0 }}>In danger? Call 112.</p>
            <Err>{act.error}</Err>
          </div>
        </Modal>
      )}
      {ask?.review && (
        <Modal title={`Rate ${ask.review.name}`} onClose={() => setAsk(null)}>
          <div className="stack">
            <div className="row">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" className={n <= stars ? '' : 'ghost'} onClick={() => setStars(n)}>{n}★</button>)}</div>
            <label>A few words (optional)<textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></label>
            <button disabled={act.busy} onClick={() => run(() => post(`/tasks/${id}/review`, { helper_id: ask.review.helper_id, rating: stars, body: text }))}>Send rating</button>
            <Err>{act.error}</Err>
          </div>
        </Modal>
      )}
    </div>
  )
}
