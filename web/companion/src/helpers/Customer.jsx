// Customers: pick a service and a helper (each has their own price and rating), book (the price is held in the wallet), follow the task, share the start code,
// confirm the job (only then the helper is paid), rate the helper.
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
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

export function Status({ s, asked }) { return <span className={`tk-status ${s}`}>{asked && s === 'open' ? 'Waiting for the helper' : asked && s === 'expired' ? 'No answer in time' : TASK_STATUS[s] || s}</span> }

const unrated = (t) => t.status === 'completed' && t.helpers.some((h) => h.my_rating == null)

// signed-in home for customers: all services
export function BookHome() {
  const [cat, err] = useCatalogue()
  const [mine] = useLoad(() => get('/tasks/mine'))
  if (err) return <Err>{err}</Err>
  if (!cat) return <Loading />
  const rate = (mine || []).find(unrated)
  return (
    <div className="stack">
      {rate && <Link to={`/my-tasks/${rate.task_id}`} className="card tk-card"><b>★ How was {rate.service_name}?</b> <span className="muted">Rate {rate.helpers.find((h) => h.my_rating == null).name}. It takes a few seconds and helps others choose.</span></Link>}
      <div className="tk-head"><h1 style={{ margin: 0 }}>What do you need help with?</h1><Link to="/my-tasks"><button className="ghost">My tasks</button></Link></div>
      {Object.entries(cat.categories).map(([key, name]) => {
        const list = cat.services.filter((s) => s.category === key)
        if (!list.length) return null
        return <div key={key}><h2 className="small muted" style={{ margin: '1rem 0 0' }}>{CATEGORY_ICONS[key]} {name}</h2><div className="hm-grid">{list.map((s) => <ServiceCard key={s.slug} s={s} />)}</div></div>
      })}
    </div>
  )
}

// helpers near the pincode who do this service, best rated first
function PickHelper({ item, pincode, picked, wanted, onPick }) {
  const ok = /^\d{6}$/.test(pincode)
  const [rows, err] = useLoad(() => (ok ? get(`/helpers/for/${item.slug}?pincode=${pincode}`) : Promise.resolve(null)), [item.slug, pincode])
  useEffect(() => {
    if (ok && rows) onPick(rows.length ? rows.find((h) => h.helper_id === wanted) || null : 'any')
  }, [rows])   // eslint-disable-line react-hooks/exhaustive-deps
  if (!ok) return <p className="small muted" style={{ margin: 0 }}>Enter your pincode to see helpers near you and what they charge.</p>
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  if (!rows.length) {
    return <p className="small" style={{ margin: 0 }}>No helper near this pincode offers this yet. You can still book at the standard price: if nobody takes it by the start time, the full amount comes back.</p>
  }
  return (
    <fieldset className="tk-pick">
      <legend>Choose your helper</legend>
      {wanted && !rows.some((h) => h.helper_id === wanted) && <p className="small warn" style={{ margin: 0 }}>The helper you picked doesn't work near this pincode. These helpers do:</p>}
      {rows.map((h) => (
        <label key={h.helper_id} className={picked?.helper_id === h.helper_id ? 'tk-pick-row on' : 'tk-pick-row'}>
          <input type="radio" name="helper" required checked={picked?.helper_id === h.helper_id} onChange={() => onPick(h)} />
          {h.photo ? <img src={h.photo} alt="" className="hm-face" /> : <span className="hm-face" aria-hidden="true">{h.name[0]}</span>}
          <span className="tk-pick-main">
            <b>{h.name}</b>
            <span className="small muted">{h.rating ? <><span className="hm-stars">★ {h.rating}</span> ({h.ratings})</> : 'New'} · {h.tasks_done} jobs done{h.selfie_verified ? ' · Selfie verified' : ''}</span>
            {h.about && <span className="small muted">{h.about}</span>}
          </span>
          <b className="tk-pick-price">{rupees(h.price_paise)}{h.price_type === 'hourly' && <span className="small muted">/hour</span>}</b>
        </label>
      ))}
    </fieldset>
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
  const [params] = useSearchParams()
  const [pick, setPick] = useState(null)   // a helper, 'any' when nobody near offers it, or null
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!cat) return <Loading />
  if (!item) return <p>This service isn't available. <Link to="/">See all services</Link></p>
  const hours = Math.max(f.hours || item.min_hours || 1, item.min_hours || 1)
  const helpers = item.for_business ? f.helpers : 1
  const choose = !item.for_business
  const priced = choose && pick?.price_paise ? { ...item, price_paise: pick.price_paise } : item
  const ready = !choose || !!pick
  const total = money(priced, hours, helpers)
  const set = (k) => (e) => setF({ ...f, [k]: e.target ? e.target.value : e })
  const setPin = (pincode) => { if (pincode !== f.pincode) setPick(null); setF({ ...f, pincode }) }
  const submit = (e) => {
    e.preventDefault()
    if (!ready) return
    if (wallet && wallet.available_paise < total) { setTopUp(total - wallet.available_paise); return }
    act.run(async () => {
      const t = await post('/tasks', { ...f, hours, helpers, service_slug: slug, unit_price_paise: priced.price_paise, helper_id: pick?.helper_id || null })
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
        <PincodeInput required value={f.pincode} onChange={setPin} />
      </div>
      {choose && <PickHelper item={item} pincode={f.pincode} picked={pick} wanted={params.get('helper')} onPick={setPick} />}
      {item.for_business && (
        <div className="row">
          <label>Company name<input required maxLength={120} value={f.company_name} onChange={set('company_name')} /></label>
          <label>GSTIN (optional)<input maxLength={15} value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></label>
        </div>
      )}
      {ready && <div className="card" style={{ background: 'var(--bg)' }}>
        <div className="tk-price">
          <span>{item.price_type === 'hourly' ? `${rupees(priced.price_paise)} × ${hours} h${helpers > 1 ? ` × ${helpers} helpers` : ''}` : `${rupees(priced.price_paise)}${helpers > 1 ? ` × ${helpers}` : ''}`}</span><b>{rupees(total)}</b>
          <span className="small muted">Your wallet</span><span className="small muted">{wallet ? rupees(wallet.available_paise) : '…'}</span>
        </div>
        <p className="small muted" style={{ margin: '.6rem 0 0' }}>The amount is <b>held</b> in your wallet, not paid. The helper is paid only after the job is done and you confirm it. Free cancellation until {cat.cancel_free_hours} hours before the start, or any time before the helper accepts. {pick?.name ? `${pick.name} has 24 hours to accept, or until the start if that is sooner. If ${pick.name} can't do it, the full amount comes back.` : 'If no helper takes it, the full amount comes back.'}</p>
      </div>}
      <button disabled={act.busy || !ready}>{act.busy ? 'Booking…' : !ready ? 'Choose a helper to book' : pick?.name ? `Book ${pick.name} for ${rupees(total)}` : `Book for ${rupees(total)}`}</button>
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
          <div className="spread"><b>{t.service_name}</b><Status s={t.status} asked={t.chosen_name} /></div>
          <div className="small muted">{when(t.starts_at)} · {t.area || t.city} · {rupees(t.amount_paise)}{t.kind === 'shift' && ` · ${t.helpers_needed} helpers`}{t.chosen_name && ` · ${t.chosen_name}`}</div>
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
  const hrsLeft = (new Date(t.starts_at) - Date.now()) / 3600000
  return (
    <div className="stack" style={{ maxWidth: 720 }}>
      <Link to="/my-tasks" className="small">← My tasks</Link>
      <div className="card stack">
        <div className="spread"><h1 style={{ margin: 0 }}>{t.service_name}</h1><Status s={t.status} asked={t.chosen_name} /></div>
        <p style={{ margin: 0 }}>{when(t.starts_at)}{t.hours ? ` · ${t.hours} h` : ''}{t.kind === 'shift' ? ` · ${t.helpers_needed} helpers` : ''}</p>
        <p className="muted" style={{ margin: 0 }}>{[t.address, t.area, t.landmark, t.city, t.pincode].filter(Boolean).join(', ')}</p>
        {t.details && <p style={{ margin: 0 }}>{t.details}</p>}
        <div className="tk-price">
          <span>Price (held in your wallet until you confirm)</span><b>{rupees(t.amount_paise)}</b>
          {t.refund_paise > 0 && <><span>Returned to your wallet</span><b>{rupees(t.refund_paise)}</b></>}
        </div>
        {t.company_name && <p className="small muted" style={{ margin: 0 }}>{t.company_name}{t.gstin && ` · GSTIN ${t.gstin}`}</p>}
      </div>

      {t.status === 'open' && t.chosen_name && <div className="card"><b>Waiting for {t.chosen_name} to accept…</b><p className="small muted" style={{ marginBottom: 0 }}>{t.chosen_name} has until {when(t.respond_by)}. If they decline or don't answer, the full amount comes back to your wallet.</p></div>}
      {['cancelled', 'expired'].includes(t.status) && t.chosen_name && !t.helpers.length && <div className="card"><b>Need someone else?</b> <Link to={`/book/${t.service_slug}`}>Pick another helper →</Link></div>}
      {t.status === 'open' && !t.chosen_name && <div className="card"><b>Finding a helper near you…</b><p className="small muted" style={{ marginBottom: 0 }}>We'll tell you as soon as a verified helper takes it{t.slots_left < t.helpers_needed ? ` (${t.helpers_needed - t.slots_left} of ${t.helpers_needed} places filled)` : ''}. If nobody takes it by the start time, the full amount comes back to your wallet.</p></div>}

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
          {t.status === 'completed' && (h.my_rating != null ? <p className="small muted" style={{ margin: 0 }}>You gave {h.name} {h.my_rating} ★. Thank you!</p> : <RateHelper taskId={id} h={h} onDone={reload} />)}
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
