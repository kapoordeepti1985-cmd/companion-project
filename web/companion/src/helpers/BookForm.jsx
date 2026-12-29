// "Confirm your booking": everything that is still needed after picking a service, on one screen. The day, time, address,
// and phone are filled in when we know them; what most people don't need is under "More options".
// Shown in the "Book a helper" popup (BookPopup.jsx).
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { del, get, post, put } from '@shared/api.js'
import { Choices, useAuth } from '@shared/auth.jsx'
import { payOnline } from '@shared/brand.js'
import { Calendar } from '@shared/Calendar.jsx'
import { dayLabel, indiaDay, phoneText, rupees } from '@shared/format.js'
import { PincodeInput } from '@shared/pincode.jsx'
import { Err, Loading, useAction, useLoad } from '@shared/ui.jsx'
import { payWithRazorpay } from '@shared/razorpay.js'
import { site } from '../site.js'
import { RechargeModal } from '../Wallet.jsx'
import { Checks, DAYS, partOn } from './Care.jsx'
import { PhoneField, saveName, savePhone } from './Customer.jsx'
import './helpers.css'

function HelperRow({ h, price }) {
  return (
    <>
      {h.photo ? <img src={h.photo} alt="" className="hm-face" /> : <span className="hm-face" aria-hidden="true">{h.name[0]}</span>}
      <span className="tk-pick-main">
        <b>{h.name}</b>
        <span className="small muted">{h.rating ? <><span className="hm-stars">★ {h.rating}</span> ({h.ratings})</> : 'New'} · {h.tasks_done} jobs done</span>
        {h.checks?.length > 0 && <span className="tk-trust"><Checks list={h.checks} /></span>}
      </span>
      {price && <b className="tk-pick-price">{rupees(h.price_paise)}{h.price_type === 'hourly' && <span className="small muted">/hour</span>}</b>}
    </>
  )
}

// A normal booking: nobody chooses a helper. All suitable ones nearby are asked and the first to accept comes.
function AskAll({ near, err }) {
  if (err) return null   // only information: the server checks again when booking
  if (!near) return <Loading what="Looking for helpers near you" />
  if (!near.helpers) return <p className="bf-near none" role="status"><span aria-hidden="true">😕</span><span><b>No helper near you is free at that time.</b> Please try another day or time.</span></p>
  return <p className="bf-near" role="status"><span aria-hidden="true">🔎</span><span><b>{near.helpers === 1 ? 'We ask 1 helper near you.' : `We ask ${near.helpers} helpers near you at the same time.`}</b> {near.helpers === 1 ? 'We tell you as soon as they accept.' : 'The first to accept comes to you.'}</span></p>
}

// One helper: the one picked in Browse Helpers, or for weekly visits the best rated one nearby.
function OneHelper({ item, pincode, again, picked, wanted, onFound, onAskAll }) {
  const ok = /^\d{6}$/.test(pincode)
  const [found, err] = useLoad(() => (ok ? get(`/helpers/for/${item.slug}?pincode=${pincode}`).then((rows) => ({ pincode, rows })) : Promise.resolve(null)), [item.slug, pincode, again])
  const rows = found?.pincode === pincode ? found.rows : null   // not the ones of the pincode typed before
  useEffect(() => { if (rows) onFound((wanted ? rows.find((h) => h.helper_id === wanted) : rows[0]) || 'none') }, [rows, wanted])   // eslint-disable-line react-hooks/exhaustive-deps
  if (!ok) return wanted ? <p className="bf-note">Enter the pincode to see your helper's price there.</p> : null
  if (err) return <Err>{err}</Err>
  if (!rows || !picked) return <Loading what="Looking for your helper" />
  const askAll = wanted && <button type="button" className="tk-link bf-change" onClick={onAskAll}>Ask all helpers near you instead</button>
  if (picked === 'none') return <div><p className="bf-note">{wanted ? "The helper you picked doesn't work near this pincode." : 'There is no helper for weekly visits near this pincode yet. Please choose "Just once".'}</p>{askAll}</div>
  return (
    <fieldset className="tk-pick">
      <legend>{wanted ? 'You picked' : 'Your helper every week'}</legend>
      <div className="tk-pick-row on"><HelperRow h={picked} price /></div>
      {askAll}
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

// a random number for one booking (randomUUID is missing in old phones)
const newId = () => crypto.randomUUID?.() || '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16))
const MIN_PAY = 5000   // the smallest online payment, same as MIN_RECHARGE on the server

const START_TIMES = []
for (let h = 6; h <= 21; h++) for (const m of ['00', '30']) START_TIMES.push(`${String(h).padStart(2, '0')}:${m}`)

// the same check as services/common/phones.py
const phoneOk = (raw) => { const t = raw.replace(/[\s().-]/g, ''); return /^(?:\+?91|0)?[6-9]\d{9}$/.test(t) || /^(?:\+|00)(?!91)[1-9]\d{7,14}$/.test(t) }


const time12 = (t) => { const h = +t.slice(0, 2); return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? 'am' : 'pm'}` }

// the start times of a day that can still be booked
function freeTimes(day, cat) {
  const first = Date.now() + cat.lead_hours * 3600e3 + 10 * 60e3   // ten minutes to finish the booking
  const last = Date.now() + cat.max_days_ahead * 86400e3
  return START_TIMES.filter((t) => { const at = new Date(`${day}T${t}:00+05:30`).getTime(); return at >= first && at <= last })
}
const daysFrom = (day, n) => new Date(new Date(`${day}T00:00:00Z`).getTime() + n * 86400e3).toISOString().slice(0, 10)

// Day and time: tomorrow at 10 unless they change it. Tap a day, or open the calendar for a later one.
function When({ cat, day, start, onChange }) {
  const [calendar, setCalendar] = useState(false)
  const first = useMemo(() => { let n = 0; while (n < cat.max_days_ahead && !freeTimes(indiaDay(n), cat).length) n++; return indiaDay(n) }, [cat])
  const near = [0, 1, 2].map((n) => daysFrom(first, n))
  const name = (d) => (d === indiaDay(0) ? 'Today' : d === indiaDay(1) ? 'Tomorrow' : dayLabel(d))
  const pick = (d) => {
    const free = freeTimes(d, cat)
    setCalendar(false)
    onChange({ day: d, start: free.includes(start) ? start : free[0] })
  }
  const free = freeTimes(day, cat)
  const later = !near.includes(day)
  return (
    <div className="bf-when" role="group" aria-label="Day and time">
      <b className="bf-label">When?</b>
      <div className="bf-days">
        {near.map((d) => <button key={d} type="button" aria-pressed={d === day} className={d === day ? 'on' : ''} onClick={() => pick(d)}>{name(d)}</button>)}
        <button type="button" aria-expanded={calendar} className={later ? 'on' : ''} onClick={() => setCalendar(!calendar)}>📅 {later ? dayLabel(day) : 'Other day'}</button>
      </div>
      {calendar && <Calendar value={day} min={first} max={indiaDay(cat.max_days_ahead)} today={indiaDay(0)} onChange={pick} />}
      <label className="bf-time">Start time<select value={start} onChange={(e) => onChange({ day, start: e.target.value })}>
        {!free.includes(start) && <option value={start} disabled>Choose a time</option>}
        {free.map((t) => <option key={t} value={t}>{time12(t)}</option>)}
      </select></label>
    </div>
  )
}

function Stepper({ label, value, min, max, unit, onChange }) {
  return (
    <div className="bf-step" role="group" aria-label={label}>
      <span>{label}</span>
      <div>
        <button type="button" aria-label="Less" disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
        <b aria-live="polite">{value} {unit}{value > 1 ? 's' : ''}</b>
        <button type="button" aria-label="More" disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
      </div>
    </div>
  )
}

// slug, wanted: the service, and a helper the customer picked in Browse Helpers (nobody else is asked then)
// draft, onDraft: what has been typed so far, so that it survives a page reload
// onSignIn: a visitor pressed "Confirm": they log in now; then `confirm` is set and the booking goes ahead by itself
export default function BookForm({ slug, wanted, draft, onDraft, onSignIn, confirm, onConfirm, onBooked }) {
  const sent = useRef({})   // the number of the booking being sent, see place()
  const nav = useNavigate()
  const done = (to) => { onBooked(); nav(to) }
  const [cat, err] = useLoad(() => get('/service-catalogue'))
  const auth = useAuth()
  const user = auth.user?.role === 'seeker' ? auth.user : null   // null: a visitor
  const nameless = user?.display_name === ''   // new: signed in with only an email
  const online = payOnline()
  const [wallet, , reloadWallet] = useLoad(() => (online && user ? get('/wallet/me') : Promise.resolve(null)), [user?.user_id])
  const [people, peopleErr, reloadPeople] = useLoad(() => (user ? get('/tasks/people') : Promise.resolve([])), [user?.user_id])
  // the address of the last booking for themselves (newest first), so nobody types it twice
  const [last] = useLoad(() => (user ? get('/tasks/mine').then((rows) => rows.find((t) => !t.visit_for && t.kind === 'task') || null).catch(() => null) : Promise.resolve(null)), [user?.user_id])
  const [who, setWhoState] = useState(draft?.who || null)   // 'me', 'new' or a saved person's id
  const [person, setPerson] = useState(draft?.person || NEW_PERSON)
  const [contact, setContact] = useState({ name: '', email: '', ...draft?.contact })   // a visitor's: their account is made from these
  const [phone, setPhone] = useState(draft?.phone || phoneText(user?.phone))
  const item = cat?.services.find((s) => s.slug === slug)
  const [f, setF] = useState({ day: '', start: '10:00', hours: 0, helpers: 1, details: '', address: '', area: '', landmark: '', pincode: '', company_name: '', gstin: '', ...draft?.form })
  const [photosOk, setPhotosOk] = useState(!!draft?.photosOk)
  const [weekly, setWeekly] = useState(!!draft?.weekly)   // regular visits: the same helper on the same weekdays
  const [days, setDays] = useState(draft?.days || [])
  const [more, setMore] = useState(false)
  const [liked, setLiked] = useState(wanted || null)   // the helper they picked in Browse Helpers
  const [again, setAgain] = useState(0)   // look the helpers up once more: a price or a free time has changed
  const [topUp, setTopUp] = useState(null)
  const pinOk = /^\d{6}$/.test(f.pincode)
  const [area] = useLoad(() => (pinOk ? get(`/service-area?pincode=${f.pincode}`) : Promise.resolve(null)), [f.pincode])
  const notHere = area?.served === false && area.pincode === f.pincode
  const [pick, setPick] = useState(null)   // that helper, or the one for weekly visits; 'none' when they aren't near; null: not known yet
  const perHour = item?.price_type === 'hourly'
  const span = perHour ? Math.max(f.hours || item.min_hours || 1, item.min_hours || 1) : 0
  const query = pinOk && item && !item.for_business && f.day ? `${slug}?pincode=${f.pincode}&day=${f.day}&start=${f.start}&hours=${span}` : ''
  const [nearFound, nearErr] = useLoad(() => (query ? get(`/helpers/near/${query}`).then((r) => ({ ...r, query })) : Promise.resolve(null)), [query, again])
  const near = nearFound?.query === query ? nearFound : null
  const act = useAction()
  const home = last || (user?.address_line ? { address: user.address_line, pincode: user.pincode } : null)
  // a saved person brings their address; "Me" brings the customer's own; otherwise what was typed stays
  const setWho = (id, list = people) => {
    const saved = list.find((p) => p.person_id === id)
    const from = saved || (id === 'me' ? home : null)
    const typed = who !== 'me' || !home ? !list.some((p) => p.person_id === who) : f.address !== home.address
    setWhoState(id)
    setPerson(saved ? Object.fromEntries(PERSON_KEYS.map((k) => [k, k.endsWith('phone') ? phoneText(saved[k]) : saved[k] || ''])) : NEW_PERSON)
    if (!from && typed) return
    const place = Object.fromEntries(PLACE_KEYS.map((k) => [k, from?.[k] || '']))
    if (place.pincode !== f.pincode) setPick(null)
    setF((x) => ({ ...x, ...place }))
  }
  useEffect(() => {
    if (!people || !item || last === undefined || who) return
    // a visit to an elder is usually for the person booked for last time
    setWho(item.category === 'care' && people.length ? people[people.length - 1].person_id : 'me', people)
  }, [people, item, last])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!cat || freeTimes(f.day, cat).includes(f.start)) return
    let n = 1
    while (n < cat.max_days_ahead && !freeTimes(indiaDay(n), cat).length) n++
    const free = freeTimes(indiaDay(n), cat)
    setF((x) => ({ ...x, day: indiaDay(n), start: free.includes('10:00') ? '10:00' : free[0] }))
  }, [cat])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onDraft({ form: f, contact, who, person, phone, photosOk, weekly, days }, liked) }, [f, contact, who, person, phone, photosOk, weekly, days, liked])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!confirm || !user) return
    onConfirm()
    if (!problem()) book()
  }, [confirm, user?.user_id])   // eslint-disable-line react-hooks/exhaustive-deps
  if (err || peopleErr) return <Err>{err || peopleErr}</Err>
  if (!cat || !people || !who || !f.day) return item || !cat ? <Loading /> : <p>This service isn't available. Please go back and pick another one.</p>
  if (!item) return <p>This service isn't available. Please go back and pick another one.</p>
  const hours = Math.max(f.hours || item.min_hours || 1, item.min_hours || 1)
  const helpers = item.for_business ? f.helpers : 1
  const choose = !item.for_business
  const canRepeat = choose && !online && partOn('visit_plans')
  const repeat = canRepeat && weekly
  const one = choose && (!!liked || repeat)   // a certain helper; otherwise everyone nearby is asked
  const priced = one && pick?.helper_id ? { ...item, price_paise: pick.price_paise } : item   // each helper has their own price
  const total = money(priced, hours, helpers)
  const missing = online ? total - (wallet?.available_paise || 0) : 0
  const toPay = missing > 0 ? Math.max(missing, MIN_PAY) : 0
  const set = (k) => (e) => setF({ ...f, [k]: e.target ? e.target.value : e })
  const setPin = (pincode) => { if (pincode !== f.pincode) setPick(null); setF({ ...f, pincode }) }
  const forName = who !== 'me' && person.name.trim()
  // what still stops the booking, in words, or null
  const problem = () => (
    nameless && !contact.name.trim() ? 'Enter your name.' : !freeTimes(f.day, cat).includes(f.start) ? 'That start time has just gone. Please choose another one.'
      : !phoneOk(phone) ? "Enter a 10-digit mobile number, or a number with its country code (like +1…) if it's outside India."
        : notHere ? `We don't work at ${f.pincode} yet.`
          : one && !pick ? 'Please check the pincode, then try again.'
            : one && !pick.helper_id ? (liked ? "The helper you picked doesn't work near this pincode. You can ask all helpers near you instead." : 'There is no helper for weekly visits near this pincode yet. Please choose "Just once".')
              : choose && !one && near?.helpers === 0 ? 'No helper near you is free at that time. Please try another day or time.'
              : repeat && !days.length ? 'Choose the days of the week.' : null)
  const submit = (e) => {
    e.preventDefault()
    const wrong = problem()
    act.setError(wrong)
    if (wrong) return
    if (user) book(); else onSignIn()
  }
  const book = () => {
    act.run(async () => {
      if (phone !== phoneText(user?.phone)) await savePhone(phone)
      if (nameless) await saveName(contact.name)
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
      const order = { ...f, photos_ok: photosOk, person_id: personId, hours, helpers, service_slug: slug, unit_price_paise: priced.price_paise, helper_id: one ? pick.helper_id : null }
      try {
        await place(order)
      } catch (e) {   // 402: everything about the booking is fine, it only needs to be paid
        if (e.status === 409) setAgain((n) => n + 1)   // the price changed, or nobody is free any more
        if (!online || e.status !== 402) throw e
        const w = await get('/wallet/me')
        const due = Math.max(total - w.available_paise, MIN_PAY)
        if (w.razorpay) { await pay(due); await placePaid(order) } else setTopUp({ due, order })
      }
    })
  }
  // The same booking keeps the same number, so sending it again (a busy server, a second tap) never books twice.
  // Not with online payment: there the money is set aside first, and that step can't be repeated safely yet.
  const place = async (order) => {
    const key = JSON.stringify(order)
    if (sent.current.key !== key) sent.current = { key, id: newId() }
    const t = await (online ? post('/tasks', order) : post('/tasks', { ...order, request_id: sent.current.id }, { again: true }))
    done(`/my-tasks/${t.task_id}`)
  }
  const pay = async (paise) => {
    const o = await post('/wallet/recharge', { amount_paise: paise })
    const res = await payWithRazorpay({ ...o.razorpay, name: site.brand, description: item.name })
    await post('/wallet/recharge/verify', { order_id: o.order_id, ...res })
  }
  const placePaid = async (order) => {
    try { await place(order) } catch (e) { reloadWallet(); throw new Error(`${e.message} Your payment is safe in your wallet and will be used when you book again.`) }
  }
  const payNote = online
    ? <><b>We hold your money until the job is done.</b> The helper is paid only when you give them your happy code. {toPay === MIN_PAY && toPay > missing ? `The smallest online payment is ${rupees(MIN_PAY)}; what is left stays in your wallet. ` : ''}Free cancellation until {cat.cancel_free_hours} hours before the start, or any time before the helper accepts.{total > 0 && wallet?.available_paise > 0 ? ` ${rupees(Math.min(wallet.available_paise, total))} comes from your wallet.` : ''}</>
    : repeat ? <>Pay {pick?.name || 'the helper'} when each visit is complete, then give them your code. Skip, pause or stop at any time.</>
      : <><b>Pay {total > 0 && !(one && !pick?.helper_id) ? rupees(total) : ''} when the service is complete.</b> Nothing to pay now. Pay the helper by UPI or cash, then give them your code to complete the job. Cancelling is free until it starts.</>
  return (
    <>
    <form className="bf" onSubmit={submit} onInvalidCapture={(e) => { if (e.target.closest(".bf-more")) setMore(true) }}>
      <When cat={cat} day={f.day} start={f.start} onChange={(v) => setF({ ...f, ...v })} />
      {item.price_type === 'hourly' && <Stepper label="For how long?" value={hours} min={item.min_hours || 1} max={12} unit="hour" onChange={(h) => setF({ ...f, hours: h })} />}
      {item.for_business && <Stepper label="How many helpers?" value={f.helpers} min={1} max={25} unit="helper" onChange={(n) => setF({ ...f, helpers: n })} />}
      {item.for_business && <label>Company name<input required maxLength={120} autoComplete="organization" value={f.company_name} onChange={set('company_name')} /></label>}
      <label>{forName ? `${forName}'s address` : 'Address'}<input required minLength={5} maxLength={300} autoComplete="street-address" value={f.address} onChange={set('address')} placeholder="House / flat, building, street" /></label>
      <div className="hm-two">
        <PincodeInput required value={f.pincode} onChange={setPin} />
        <PhoneField value={phone} onChange={setPhone} />
        {(!user || nameless) && <label>Your name<input required maxLength={40} autoComplete="name" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} /></label>}
        {!user && <label>Your email<input type="email" required maxLength={200} autoComplete="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} placeholder="you@example.com" /></label>}
      </div>
      {notHere && <NotHere pincode={f.pincode} slug={slug} canAsk={!!user} />}
      {one && !notHere && <OneHelper again={again} item={item} pincode={f.pincode} picked={pick} wanted={liked} onFound={setPick} onAskAll={() => { setLiked(null); setPick(null) }} />}
      {choose && !one && pinOk && !notHere && <AskAll near={near} err={nearErr} />}

      <details className="bf-more" open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
        <summary>{forName ? `For ${forName}${repeat ? ', every week' : ''}. More options` : item.for_business ? 'More options: instructions, GSTIN' : `More options: for a parent, instructions${canRepeat ? ', every week' : ''}`}</summary>
        <div className="stack">
          {!item.for_business && <WhoFor people={people} who={who} person={person} onWho={setWho} onPerson={setPerson}
            onRemove={() => window.confirm(`Remove ${person.name} from your list? Bookings already made stay as they are.`) && act.run(async () => { await del(`/tasks/people/${who}`); setWho('me'); reloadPeople() })} />}
          {canRepeat && <Choices label="How often?" name="often" value={weekly ? 'weekly' : 'once'} onChange={(v) => { setWeekly(v === 'weekly'); if (!days.length) setDays([(new Date(f.day).getUTCDay() + 6) % 7]) }}
            options={[['once', 'Just once', '1️⃣'], ['weekly', 'Every week, same helper', '🔁']]} />}
          {repeat && <div className="tk-days" role="group" aria-label="Days of the week">{DAYS.map((d, i) => <button key={d} type="button" aria-pressed={days.includes(i)} className={days.includes(i) ? 'chip on' : 'chip'} onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i])}>{d}</button>)}</div>}
          <label>What should the helper do?<textarea rows={2} maxLength={1000} value={f.details} onChange={set('details')} placeholder={slug === 'hospital_visit' ? 'Hospital or clinic, department and appointment time' : 'Anything the helper should know'} /></label>
          <label>Landmark<input maxLength={120} value={f.landmark} onChange={set('landmark')} placeholder="Near…" /></label>
          {item.for_business && <label>GSTIN<input maxLength={15} value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></label>}
          {!item.for_business && partOn('visit_photos') && <label className="row bf-check"><input type="checkbox" checked={photosOk} onChange={(e) => setPhotosOk(e.target.checked)} />
            <span>Send me photos from the visit<span className="small muted">{who === 'me' ? 'Only you and our team can see them.' : `Please ask ${forName || 'them'} first. Only you, family you share the visits with and our team can see them.`}</span></span></label>}
        </div>
      </details>
      <p className="bf-note">{payNote}</p>
      {!user && <p className="bf-note small">By confirming you say that you are 18 or older and agree to the <a href="/legal/terms" target="_blank" rel="noopener">terms</a> and <a href="/legal/privacy" target="_blank" rel="noopener">privacy policy</a>.</p>}

      <div className="bp-foot">
        <Err>{act.error}</Err>
        <span className="bf-total">{one && !pick?.helper_id ? <small>{notHere || pick ? '' : 'Enter your pincode to see the price'}</small> : <><b>{rupees(total)}</b><small>{repeat ? 'for each visit' : item.price_type === 'hourly' ? `${rupees(priced.price_paise)} × ${hours} h${helpers > 1 ? ` × ${helpers}` : ''}` : helpers > 1 ? `${rupees(priced.price_paise)} × ${helpers}` : 'full price'}</small></>}</span>
        <button disabled={act.busy || notHere}>{act.busy ? 'Booking…' : notHere ? 'Not available here' : online && toPay ? `Pay ${one && !pick?.helper_id ? '' : `${rupees(toPay)} `}and book` : 'Confirm booking'}</button>
      </div>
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

