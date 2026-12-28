// Customers: pick a service, who it is for (themselves or, say, a parent) and a helper (each has their own price and
// rating), book, follow the task, share the start code, confirm the job, rate the helper.
// Online payment on (Admin → Features): the customer pays when booking, and the happy code they give the helper at the end
// completes the job and pays the helper.
// Off: nothing is paid when booking; the customer pays the helper directly after the job (task.pay_mode 'direct').
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { del, get, getAuth, post, put, setAuth } from '@shared/api.js'
import { Choices, useAuth } from '@shared/auth.jsx'
import { payOnline } from '@shared/brand.js'
import { howLong, indiaDay, phoneText, rupees, when } from '@shared/format.js'
import { PincodeInput } from '@shared/pincode.jsx'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import { payWithRazorpay } from '@shared/razorpay.js'
import { site } from '../site.js'
import { RechargeModal } from '../Wallet.jsx'
import { Alerts, Checks, DAYS, partOn, Photos, SosButton, Wellbeing } from './Care.jsx'
import { CATEGORY_ICONS } from './content.js'
import { priceLine, ServiceCard, useCatalogue } from './HelperSite.jsx'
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
  const u = await put('/auth/me/phone', { phone })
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
      <div className="tk-head"><h1 style={{ margin: 0 }}>What do you need help with?</h1><Link to="/my-tasks"><button className="ghost">My bookings</button></Link></div>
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
    return <p className="small" style={{ margin: 0 }}>No helper near this pincode offers this yet. You can still book at the standard price and we'll ask helpers who can do it. {payOnline() ? 'If nobody takes it by the start time, the full amount comes back.' : "If nobody takes it by the start time, the booking is cancelled and you pay nothing."}</p>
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
            {h.checks?.length > 0 && <span className="tk-trust"><Checks list={h.checks} /></span>}
            {h.about && <span className="small muted">{h.about}</span>}
          </span>
          <b className="tk-pick-price">{rupees(h.price_paise)}{h.price_type === 'hourly' && <span className="small muted">/hour</span>}</b>
        </label>
      ))}
    </fieldset>
  )
}

const NEW_PERSON = { name: '', relation: '', phone: '', language: '', notes: '', emergency_name: '', emergency_phone: '' }
const PERSON_KEYS = Object.keys(NEW_PERSON)
const PLACE_KEYS = ['address', 'area', 'landmark', 'pincode']
const RELATIONS = ['Mother', 'Father', 'Mother-in-law', 'Father-in-law', 'Grandparent', 'Relative', 'Friend', 'Neighbour']

// "Who is it for?": the customer, someone they booked for before, or someone new
function WhoFor({ people, who, person, onWho, onPerson, onRemove }) {
  const set = (k) => (e) => onPerson({ ...person, [k]: e.target.value })
  const name = person.name.trim() || 'them'
  const [more] = useState(() => PERSON_KEYS.slice(2).some((k) => person[k]))
  return (
    <div className="stack">
      <Choices label="Who is it for?" name="who" value={who} onChange={onWho}
        options={[['me', 'Me', '🙋'], ...people.map((p) => [p.person_id, p.name, '🧓']), ['new', people.length ? 'Someone new' : 'Someone else, like a parent', '➕']]} />
      {who !== 'me' && (
        <div className="card stack tk-person">
          <div className="hm-two">
            <label>Their name<input required maxLength={60} value={person.name} onChange={set('name')} /></label>
            <label>They are your<input list="relations" maxLength={30} value={person.relation} onChange={set('relation')} placeholder="Mother, father…" /></label>
          </div>
          <details className="tk-more" open={more}><summary>More about {name} (optional): phone, language, health, emergency contact</summary>
          <div className="stack">
          <div className="hm-two">
            <PhoneField label="Their phone (optional)" required={false} value={person.phone} onChange={(phone) => onPerson({ ...person, phone })} />
            <label>Language they speak<input maxLength={60} value={person.language} onChange={set('language')} placeholder="Hindi, Punjabi…" /></label>
          </div>
          <datalist id="relations">{RELATIONS.map((r) => <option key={r} value={r} />)}</datalist>
          <label>Anything the helper should know? (optional)<textarea rows={2} maxLength={600} value={person.notes} onChange={set('notes')} placeholder="Hard of hearing, uses a walking stick, likes to talk about cricket…" /></label>
          <div className="hm-two">
            <label>Emergency contact (optional)<input maxLength={60} value={person.emergency_name} onChange={set('emergency_name')} placeholder="Name" /></label>
            <PhoneField label="Emergency phone (optional)" required={false} value={person.emergency_phone} onChange={(emergency_phone) => onPerson({ ...person, emergency_phone })} />
          </div>
          </div></details>
          <p className="small muted" style={{ margin: 0 }}>Please tell {name} you're sharing this. Only the helper who accepts sees it, until the job is over. We save it for your next booking.
            {who !== 'new' && <> <button type="button" className="tk-link" onClick={onRemove}>Remove {name} from my list</button></>}</p>
        </div>
      )}
    </div>
  )
}

function money(item, hours, helpers) {
  if (!item) return 0
  return item.price_type === 'hourly' ? item.price_paise * hours * helpers : item.price_paise * helpers
}

// a pincode outside Admin → Services & prices → Where we work
function NotHere({ pincode, slug, canAsk }) {
  const [asked, setAsked] = useState(null)
  const act = useAction()
  if (asked === pincode) return <p className="ok" role="status" style={{ margin: 0 }}>Thank you. We'll send you a message when we work at {pincode}.</p>
  return (
    <div className="card stack">
      <div><b>We don't work at {pincode} yet.</b><p className="small muted" style={{ margin: 0 }}>{canAsk ? "Ask for your area and we'll tell you as soon as you can book here." : 'We are adding new areas. Please try another pincode, or write to us through the Contact page.'}</p></div>
      {canAsk && <button type="button" disabled={act.busy} onClick={() => act.run(async () => { await post('/service-area/requests', { pincode, service_slug: slug }); setAsked(pincode) })}>Tell me when you do</button>}
      <Err>{act.error}</Err>
    </div>
  )
}

const MIN_PAY = 5000   // the smallest online payment, same as MIN_RECHARGE on the server

export const START_TIMES = []
for (let h = 6; h <= 21; h++) for (const m of ['00', '30']) START_TIMES.push(`${String(h).padStart(2, '0')}:${m}`)

// the same check as services/common/phones.py
const phoneOk = (raw) => { const t = raw.replace(/[\s().-]/g, ''); return /^(?:\+?91|0)?[6-9]\d{9}$/.test(t) || /^(?:\+|00)(?!91)[1-9]\d{7,14}$/.test(t) }

export function BookTask() {
  const { slug } = useParams()
  const [params] = useSearchParams()
  return <BookForm slug={slug} wanted={params.get('helper')} />
}

// Used on its own page and in the "Book a helper" popup. In the popup:
//   slot: the day and start time already chosen; the popup shows them and the service itself
//   draft, onDraft: what has been typed so far, so that it survives a page reload
//   onSignIn: a visitor can fill in everything; pressing the button calls this instead of booking
//   confirm, onConfirm: they have signed in after pressing it, so the booking goes ahead
export function BookForm({ slug, wanted, slot, draft, onDraft, onSignIn, confirm, onConfirm, onBooked }) {
  const nav = useNavigate()
  const done = (to) => { onBooked?.(); nav(to) }
  const [cat, err] = useCatalogue()
  const auth = useAuth()
  const user = auth.user?.role === 'seeker' ? auth.user : null   // null: a visitor
  const online = payOnline()
  const [wallet, , reloadWallet] = useLoad(() => (online && user ? get('/wallet/me') : Promise.resolve(null)), [user?.user_id])
  const [people, peopleErr, reloadPeople] = useLoad(() => (user ? get('/tasks/people') : Promise.resolve([])), [user?.user_id])
  const [who, setWhoState] = useState(draft?.who || null)   // 'me', 'new' or a saved person's id
  const [person, setPerson] = useState(draft?.person || NEW_PERSON)
  const [phone, setPhone] = useState(draft?.phone || phoneText(user?.phone))
  const item = cat?.services.find((s) => s.slug === slug)
  const [form, setF] = useState({ day: indiaDay(1), start: '10:00', hours: 0, helpers: 1, details: '', address: '', area: '', landmark: '', pincode: '', company_name: '', gstin: '', ...draft?.form })
  const f = slot ? { ...form, ...slot } : form
  const [photosOk, setPhotosOk] = useState(!!draft?.photosOk)
  const [weekly, setWeekly] = useState(false)   // regular visits: the same helper on the same weekdays
  const [days, setDays] = useState([])
  const [topUp, setTopUp] = useState(null)
  const pinOk = /^\d{6}$/.test(f.pincode)
  const [area] = useLoad(() => (pinOk ? get(`/service-area?pincode=${f.pincode}`) : Promise.resolve(null)), [f.pincode])
  const notHere = area?.served === false && area.pincode === f.pincode
  const [pick, setPick] = useState(null)   // a helper, 'any' when nobody near offers it, or null
  const act = useAction()
  // choosing a person fills in their address; care visits start with the person booked for last time
  const setWho = (id, list = people) => {
    const saved = list.find((p) => p.person_id === id)
    const from = saved || {}
    setWhoState(id)
    setPerson(saved ? Object.fromEntries(PERSON_KEYS.map((k) => [k, k.endsWith('phone') ? phoneText(saved[k]) : saved[k] || ''])) : NEW_PERSON)
    const place = Object.fromEntries(PLACE_KEYS.map((k) => [k, from[k] || '']))
    if (id === 'me') { place.address = user?.address_line || ''; place.pincode = user?.pincode || '' }
    if (place.pincode !== f.pincode) setPick(null)
    setF((x) => ({ ...x, ...place }))
  }
  useEffect(() => {
    if (!people || !item || who) return
    setWho(item.category !== 'care' ? 'me' : people.length ? people[people.length - 1].person_id : 'new', people)
  }, [people, item])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onDraft?.({ form, who, person, phone, photosOk }, pick?.helper_id) }, [form, who, person, phone, photosOk, pick])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!confirm || !user) return
    onConfirm()
    if (ready) book()
  }, [confirm, user?.user_id])   // eslint-disable-line react-hooks/exhaustive-deps
  if (err || peopleErr) return <Err>{err || peopleErr}</Err>
  if (!cat || !people) return <Loading />
  if (!item) return <p>This service isn't available. <Link to="/">See all services</Link></p>
  const hours = Math.max(f.hours || item.min_hours || 1, item.min_hours || 1)
  const helpers = item.for_business ? f.helpers : 1
  const choose = !item.for_business
  const priced = choose && pick?.price_paise ? { ...item, price_paise: pick.price_paise } : item
  const canRepeat = choose && !online && partOn('visit_plans')
  const repeat = canRepeat && weekly
  const ready = !notHere && (!choose || (repeat ? !!pick?.helper_id && days.length > 0 : !!pick))
  const total = money(priced, hours, helpers)
  const missing = online ? total - (wallet?.available_paise || 0) : 0
  const toPay = missing > 0 ? Math.max(missing, MIN_PAY) : 0
  const set = (k) => (e) => setF({ ...f, [k]: e.target ? e.target.value : e })
  const setPin = (pincode) => { if (pincode !== f.pincode) setPick(null); setF({ ...f, pincode }) }
  const submit = (e) => {
    e.preventDefault()
    if (!ready) return
    if (!phoneOk(phone)) { act.setError("Enter a 10-digit mobile number, or a number with its country code (like +1…) if it's outside India"); return }
    if (user) book(); else { act.setError(null); onSignIn() }
  }
  const book = () => {
    act.run(async () => {
      if (phone !== phoneText(user?.phone)) await savePhone(phone)
      let personId = null
      if (!item.for_business && who !== 'me') {
        const details = { ...person, ...Object.fromEntries(PLACE_KEYS.map((k) => [k, f[k]])) }
        const saved = who === 'new' ? await post('/tasks/people', details) : await put(`/tasks/people/${who}`, details)
        personId = saved.person_id
        if (who === 'new') { setWhoState(personId); reloadPeople() }   // if the booking fails, don't save them twice
      }
      if (repeat) {
        const { address, area, landmark, pincode, details, start } = f
        await post('/tasks/plans', { service_slug: slug, helper_id: pick.helper_id, person_id: personId, weekdays: days, start, hours, starts_on: f.day, details, address, area, landmark, pincode, photos_ok: photosOk, unit_price_paise: priced.price_paise })
        done('/regular-visits')
        return
      }
      const order = { ...f, photos_ok: photosOk, person_id: personId, hours, helpers, service_slug: slug, unit_price_paise: priced.price_paise, helper_id: pick?.helper_id || null }
      try {
        await place(order)
      } catch (e) {   // 402: everything about the booking is fine, it only needs to be paid
        if (!online || e.status !== 402) throw e
        const w = await get('/wallet/me')
        const due = Math.max(total - w.available_paise, MIN_PAY)
        if (w.razorpay) { await pay(due); await placePaid(order) } else setTopUp({ due, order })
      }
    })
  }
  const place = async (order) => { const t = await post('/tasks', order); done(`/my-tasks/${t.task_id}`) }
  const pay = async (paise) => {
    const o = await post('/wallet/recharge', { amount_paise: paise })
    const res = await payWithRazorpay({ ...o.razorpay, name: site.brand, description: item.name })
    await post('/wallet/recharge/verify', { order_id: o.order_id, ...res })
  }
  const placePaid = async (order) => {
    try { await place(order) } catch (e) { reloadWallet(); throw new Error(`${e.message} Your payment is safe in your wallet and will be used when you book again.`) }
  }
  return (
    <>
    <form className="card stack" onSubmit={submit} style={{ maxWidth: 640 }}>
      {!slot && <>
        <Link to="/" className="small">← All services</Link>
        <h1 style={{ margin: 0 }}>{item.name}</h1>
        <p className="muted" style={{ margin: 0 }}>{item.description} <b>{priceLine(item)}</b></p>
      </>}
      {item.needs_badge && <p className="small muted" style={{ margin: 0 }}>🛡️ Only helpers our team has cleared for care work can take this task.</p>}
      {!item.for_business && who && <WhoFor people={people} who={who} person={person} onWho={setWho} onPerson={setPerson}
        onRemove={() => window.confirm(`Remove ${person.name} from your list? Bookings already made stay as they are.`) && act.run(async () => { await del(`/tasks/people/${who}`); setWho('new'); reloadPeople() })} />}
      {canRepeat && <Choices label="How often?" name="often" value={weekly ? 'weekly' : 'once'} onChange={(v) => { setWeekly(v === 'weekly'); if (!days.length) setDays([(new Date(f.day).getUTCDay() + 6) % 7]) }}
        options={[['once', 'Just once', '1️⃣'], ['weekly', 'Every week, same helper', '🔁']]} />}
      {repeat && <div className="tk-days" role="group" aria-label="Days of the week">{DAYS.map((d, i) => <button key={d} type="button" aria-pressed={days.includes(i)} className={days.includes(i) ? 'chip on' : 'chip'} onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i])}>{d}</button>)}</div>}
      <div className="row">
        {!slot && <><label>{repeat ? 'Starting from' : 'Day'}<input type="date" required min={indiaDay(0)} max={indiaDay(cat.max_days_ahead)} value={f.day} onChange={set('day')} /></label>
        <label>Start<select value={f.start} onChange={set('start')}>{START_TIMES.map((t) => <option key={t}>{t}</option>)}</select></label></>}
        {item.price_type === 'hourly' && (
          <label>Hours<select value={hours} onChange={(e) => setF({ ...f, hours: +e.target.value })}>
            {Array.from({ length: 12 - (item.min_hours || 1) + 1 }, (_, i) => i + (item.min_hours || 1)).map((h) => <option key={h} value={h}>{h}</option>)}
          </select></label>
        )}
        {item.for_business && <label>Helpers<input type="number" min={1} max={25} value={f.helpers} onChange={(e) => setF({ ...f, helpers: Math.max(1, Math.min(25, +e.target.value || 1)) })} style={{ width: 90 }} /></label>}
      </div>
      <label>What should the helper do? (optional)<textarea rows={3} maxLength={1000} value={f.details} onChange={set('details')} placeholder={`${slug === 'hospital_visit' ? 'Hospital or clinic, department and appointment time. ' : ''}The more you tell, the better the help. Don't put phone numbers here; the helper gets yours after accepting.`} /></label>
      <label>{who === 'me' || item.for_business ? 'Address' : 'Their address'}<input required minLength={5} maxLength={300} value={f.address} onChange={set('address')} placeholder="House / flat, building, street" /></label>
      <div className="row">
        <PincodeInput required value={f.pincode} onChange={setPin} />
        <label>Area (optional)<input maxLength={120} value={f.area} onChange={set('area')} placeholder="Sector / locality" /></label>
        <label>Landmark (optional)<input maxLength={120} value={f.landmark} onChange={set('landmark')} placeholder="Near…" /></label>
      </div>
      {!item.for_business && partOn('visit_photos') && <label className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}><input type="checkbox" checked={photosOk} onChange={(e) => setPhotosOk(e.target.checked)} style={{ marginTop: '.2rem' }} />
        <span>Send me photos from the visit<span className="small muted" style={{ display: 'block', fontWeight: 400 }}>{who === 'me' ? 'Only you and our team can see them.' : `Please ask ${person.name.trim() || 'them'} first. Only you, family you share the visits with and our team can see them.`}</span></span></label>}
      <PhoneField value={phone} onChange={setPhone} hint="The helper sees it only after accepting, so they can call you on the day." />
      {notHere && <NotHere pincode={f.pincode} slug={slug} canAsk={!!user} />}
      {choose && !notHere && <PickHelper item={item} pincode={f.pincode} picked={pick} wanted={wanted} onPick={setPick} />}
      {item.for_business && (
        <div className="row">
          <label>Company name<input required maxLength={120} value={f.company_name} onChange={set('company_name')} /></label>
          <label>GSTIN (optional)<input maxLength={15} value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></label>
        </div>
      )}
      {ready && <div className="card" style={{ background: 'var(--bg)' }}>
        <div className="tk-price">
          <span>{item.price_type === 'hourly' ? `${rupees(priced.price_paise)} × ${hours} h${helpers > 1 ? ` × ${helpers} helpers` : ''}` : `${rupees(priced.price_paise)}${helpers > 1 ? ` × ${helpers}` : ''}`}</span><b>{rupees(total)}</b>
          {online && wallet?.available_paise > 0 && <><span className="small muted">From your wallet</span><span className="small muted">−{rupees(Math.min(wallet.available_paise, total))}</span><span>To pay now</span><b>{rupees(toPay) || '₹0'}</b></>}
        </div>
        {repeat && <p className="small muted" style={{ margin: '.6rem 0 0' }}><b>For each visit, {days.length} a week.</b> Nothing to pay now: pay {pick.name} after each visit by UPI or cash. {pick.name} has 24 hours to accept. You can skip a visit, pause or end at any time.</p>}
        {!online && !repeat && <p className="small muted" style={{ margin: '.6rem 0 0' }}><b>Nothing to pay now.</b> Pay {pick?.name || 'the helper'} {rupees(total)} by UPI or cash after the job is done. {pick?.name ? `${pick.name} has ${cat.accept_hours} daytime hours to accept, or until the start if that is sooner.` : "We'll tell you as soon as a helper takes it."} Cancelling is free until the job starts.</p>}
        {online && <p className="small muted" style={{ margin: '.6rem 0 0' }}><b>You pay online now and we hold the money.</b> The helper is paid only after the job is done and you give them your happy code. {toPay === MIN_PAY && toPay > missing ? `The smallest online payment is ${rupees(MIN_PAY)}; what is left stays in your wallet. ` : ''}Free cancellation until {cat.cancel_free_hours} hours before the start, or any time before the helper accepts. {pick?.name ? `${pick.name} has ${cat.accept_hours} daytime hours to accept, or until the start if that is sooner. If ${pick.name} can't do it, the full amount comes back.` : 'If no helper takes it, the full amount comes back.'}</p>}
      </div>}
      <button disabled={act.busy || !ready}>{act.busy ? 'Booking…' : !ready ? notHere ? 'Not available at this pincode' : (repeat && !days.length ? 'Choose the days' : 'Choose a helper to book') : repeat ? `Ask ${pick.name} to come every week` : online ? (toPay ? `Pay ${rupees(toPay)} and book${pick?.name ? ` ${pick.name}` : ''}` : `Book${pick?.name ? ` ${pick.name}` : ''} with your wallet`) : pick?.name ? `Book ${pick.name} for ${rupees(total)}` : `Book for ${rupees(total)}`}</button>
      <Err>{act.error}</Err>
    </form>
    {/* outside the form: its buttons must not submit the booking */}
    {topUp && (
      <RechargeModal title={`Pay ${rupees(topUp.due)} to book`} amounts={[topUp.due]}
        intro={<p style={{ margin: 0 }}>This booking is <b>{rupees(total)}</b>. We hold the money until the job is done.</p>}
        onClose={() => setTopUp(null)} onDone={() => { const { order } = topUp; setTopUp(null); act.run(() => placePaid(order)) }} />
    )}
    </>
  )
}

export function MyTasks() {
  const [rows, err] = useLoad(() => get('/tasks/mine'))
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  return (
    <div className="stack">
      <div className="tk-head"><h1 style={{ margin: 0 }}>My bookings</h1><Link to="/book"><button>Book a helper</button></Link></div>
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
