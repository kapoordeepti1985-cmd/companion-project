// The customer's account: the dashboard (welcome, numbers, latest bookings), all bookings, every payment, ratings and the
// profile. Every number comes from the customer's own bookings and payments. One booking is TaskDetail in Customer.jsx.
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { del, get, getAuth, put, setAuth, upload } from '@shared/api.js'
import { PasswordCard, useAuth } from '@shared/auth.jsx'
import { hiring, payOnline } from '@shared/brand.js'
import DeleteAccount from '@shared/DeleteAccount.jsx'
import { howLong, phoneText, rupees, when } from '@shared/format.js'
import { CheckedForm } from '@shared/form.jsx'
import { PincodeInput } from '@shared/pincode.jsx'
import { Avatar, Err, Loading, useAction, useLoad } from '@shared/ui.jsx'
import GuidedCamera from '../camera/GuidedCamera.jsx'
import { partOn } from './Care.jsx'
import { servicePhoto } from './content.js'
import { PhoneField, RateHelper, savePhone, Stars, Status } from './Customer.jsx'
import { useCatalogue } from './HelperSite.jsx'
import { Icon } from './icons.jsx'
import ServicePicker from './ServicePicker.jsx'
import './account.css'

const MAX = 200   // GET /tasks/mine sends the latest 200
const LIVE = ['open', 'assigned', 'in_progress', 'done', 'disputed']
const GROUPS = [['all', 'All', () => true], ['active', 'Active', (t) => LIVE.includes(t.status)], ['completed', 'Completed', (t) => t.status === 'completed'],
  ['cancelled', 'Cancelled', (t) => ['cancelled', 'expired'].includes(t.status)]]
const countOf = (rows, key) => rows.filter(GROUPS.find(([k]) => k === key)[2]).length
const total = (rows) => (rows.length >= MAX ? `${MAX}+` : rows.length)
const toRate = (rows) => rows.filter((t) => t.status === 'completed').flatMap((t) => t.helpers.filter((h) => h.my_rating == null).map((h) => ({ t, h })))
const helperNames = (t) => t.helpers.map((h) => h.name).join(', ') || (t.status === 'open' ? t.chosen_name : '')

function BookingRow({ t, full }) {
  const who = helperNames(t)
  return (
    <Link to={`/my-tasks/${t.task_id}`} className="ac-row">
      <img src={servicePhoto({ slug: t.service_slug }, 160, 160)} alt="" />
      <span className="ac-main">
        <b>{t.service_name}</b>
        <span>{when(t.starts_at)}{full && (t.hours ? ` · ${t.hours} h` : t.duration_minutes ? ` · ${howLong(t.duration_minutes)}` : '')}</span>
        {full && <span>{[t.address, t.area, t.city, t.pincode].filter(Boolean).join(', ')}</span>}
        {(who || t.visit_for) && <span>{who && `Helper: ${who}`}{who && t.visit_for && ' · '}{t.visit_for && `For ${t.visit_for.name}`}</span>}
      </span>
      <span className="ac-end"><Status s={t.status} asked={t.chosen_name} /><b>{rupees(t.amount_paise)}</b>{full && <span className="ac-see">See details ›</span>}</span>
    </Link>
  )
}

export function CustomerHome({ more = [] }) {
  const { user } = useAuth()
  const [cat, catErr] = useCatalogue()
  const [rows, err] = useLoad(() => get('/tasks/mine'))
  const [me] = useLoad(() => get('/profiles/me').catch(() => ({})))
  const [history, historyErr] = useLoad(() => get('/payments/history'))
  if (err) return <Err>{err}</Err>
  if (!rows || !me) return <Loading />
  const rate = toRate(rows)
  const code = rows.find((t) => t.status === 'done')
  const next = rows.filter((t) => ['open', 'assigned', 'in_progress'].includes(t.status)).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0]
  const recent = rows.filter((t) => t !== next).slice(0, 3)
  const spent = history && spentOf(paymentsOf(rows, history.items))
  const tiles = [
    ['/my-tasks', 'calendar-days', total(rows), 'Total bookings'], ['/my-tasks?show=active', 'zap', countOf(rows, 'active'), 'Active'],
    ['/my-tasks?show=completed', 'circle-check', countOf(rows, 'completed'), 'Completed'], ['/payments', 'receipt-indian-rupee', historyErr ? '–' : spent == null ? '…' : rupees(spent), 'Total spent'],
  ]
  return (
    <div className="ac">
      <div className="ac-hello">
        <Link to="/profile" aria-label="My profile"><Avatar src={me.photos?.[0]?.url} name={me.display_name || user.email} size={60} /></Link>
        <div><h1>Welcome{me.display_name ? `, ${me.display_name}` : ''}!</h1><p>{rows.length ? 'Here is everything you have booked with us.' : hiring() ? 'Booking opens soon, area by area. You can join as a helper today.' : 'Choose a service below to book your first helper.'}</p></div>
        {hiring() ? <Link to="/helper-profile" className="ac-book">Join as a helper</Link> : <Link to="/book" className="ac-book">Book a helper</Link>}
      </div>
      {code && <Link to={`/my-tasks/${code.task_id}`} className="ac-note"><b>Your helper finished: {code.service_name}</b><span>{code.pay_mode === 'direct' ? `Pay them ${rupees(code.amount_paise)}, then give them your happy code ›` : 'Happy with the work? Give them your happy code ›'}</span></Link>}
      {rate.length > 0 && <Link to="/ratings" className="ac-note"><b>★ How was {rate[0].t.service_name}?</b><span>Rate {rate[0].h.name}{rate.length > 1 ? ` and ${rate.length - 1} more` : ''} ›</span></Link>}
      <div className="ac-tiles">
        {tiles.map(([to, icon, value, label]) => <Link key={label} to={to}><Icon name={icon} /><b>{value}</b><span>{label}</span></Link>)}
      </div>
      {next && <section><h2 className="ac-h2">Next booking</h2><div className="ac-list"><BookingRow t={next} full /></div></section>}
      {recent.length > 0 && (
        <section>
          <div className="spread"><h2 className="ac-h2">Recent bookings</h2><Link to="/my-tasks">View all ›</Link></div>
          <div className="ac-list">{recent.map((t) => <BookingRow key={t.task_id} t={t} />)}</div>
        </section>
      )}
      {!hiring() && <section>
        <h2 className="ac-h2">What do you need help with?</h2>
        {catErr ? <Err>{catErr}</Err> : cat ? <ServicePicker cat={cat} /> : <Loading />}
      </section>}
      <nav className="ac-more" aria-label="More">{more.map(([to, label, icon]) => <Link key={to} to={to}><Icon name={icon} />{label}</Link>)}</nav>
    </div>
  )
}

export function MyTasks() {
  const [rows, err] = useLoad(() => get('/tasks/mine'))
  const [params, setParams] = useSearchParams()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  const show = GROUPS.find(([k]) => k === params.get('show')) || GROUPS[0]
  const list = rows.filter(show[2])
  return (
    <div className="ac">
      <div className="tk-head"><h1>My bookings</h1>{!hiring() && <Link to="/book" className="ac-book">Book a helper</Link>}</div>
      {(partOn('visit_plans') || partOn('family_sharing')) && <p className="tk-also">{partOn('visit_plans') && <Link to="/regular-visits">🔁 Weekly visits</Link>}{partOn('family_sharing') && <Link to="/family">👪 Share visits with family</Link>}</p>}
      {rows.length > 0 && (
        <div className="ac-tabs" role="group" aria-label="Which bookings">
          {GROUPS.map(([k, label]) => <button key={k} type="button" aria-pressed={k === show[0]} onClick={() => setParams(k === 'all' ? {} : { show: k }, { replace: true })}>{label} <i>{k === 'all' ? total(rows) : countOf(rows, k)}</i></button>)}
        </div>
      )}
      {!rows.length ? <p className="muted">No bookings yet. <Link to="/book">{hiring() ? 'Tell me when booking opens ›' : 'Book your first helper ›'}</Link></p>
        : !list.length ? <p className="muted">No {show[1].toLowerCase()} bookings.</p>
          : <div className="ac-list">{list.map((t) => <BookingRow key={t.task_id} t={t} full />)}</div>}
      {rows.length >= MAX && <p className="small muted">These are your latest {MAX} bookings.</p>}
    </div>
  )
}

// ---------------- payments ----------------
// Online: what was paid for each booking, what came back, and money added to the wallet. Paid to the helper by hand: the
// price of each completed job, because that money never passes through the website.
function paymentsOf(tasks, items) {
  const out = []
  for (const t of tasks) {
    const row = { key: t.task_id, to: `/my-tasks/${t.task_id}`, title: t.service_name, amount: t.amount_paise }
    const who = helperNames(t) || 'your helper'
    if (t.pay_mode === 'direct') {
      if (t.status === 'completed') out.push({ ...row, at: t.completed_at || t.updated_at, how: `Paid directly to ${who}`, status: 'Completed', tone: 'ok', spent: t.amount_paise })
      else if (t.status === 'done') out.push({ ...row, at: t.done_at || t.updated_at, how: `Pay ${who} by UPI or cash`, status: 'To pay', tone: 'warn', spent: 0 })
      continue
    }
    out.push({ ...row, at: t.created_at, how: 'Paid online when booking', status: LIVE.includes(t.status) ? 'Held until the job is done' : 'Paid', tone: LIVE.includes(t.status) ? 'warn' : 'ok', spent: t.amount_paise })
    if (t.refund_paise > 0) out.push({ ...row, key: `${t.task_id}-back`, title: `Refund: ${t.service_name}`, amount: t.refund_paise, back: true, at: t.settled_at || t.updated_at, how: 'To your wallet', status: t.settled_at ? 'Returned' : 'On its way', tone: t.settled_at ? 'ok' : 'warn', spent: -t.refund_paise })
  }
  items.forEach((i, n) => {
    const wallet = i.kind === 'recharge'
    const back = i.kind === 'refund'
    out.push({ key: `h${n}`, title: wallet ? 'Money added to your wallet' : i.title, amount: i.amount_paise, back: back || wallet, at: i.at, how: i.method, ref: i.reference,
      status: i.status[0].toUpperCase() + i.status.slice(1), tone: i.status === 'failed' ? 'bad' : 'ok', spent: wallet ? 0 : back ? (i.status === 'refunded' ? -i.amount_paise : 0) : i.status === 'paid' ? i.amount_paise : 0 })
  })
  return out.sort((a, b) => new Date(b.at) - new Date(a.at))
}
const spentOf = (list) => list.reduce((n, p) => n + p.spent, 0)

export function Payments() {
  const [rows, err] = useLoad(() => get('/tasks/mine'))
  const [history, err2] = useLoad(() => get('/payments/history'))
  const [w] = useLoad(() => (payOnline() ? get('/wallet/me') : Promise.resolve(null)))
  if (err || err2) return <Err>{err || err2}</Err>
  if (!rows || !history) return <Loading />
  const list = paymentsOf(rows, history.items)
  const back = list.filter((p) => p.spent < 0).reduce((n, p) => n - p.spent, 0)
  return (
    <div className="ac">
      <h1>Payments</h1>
      <div className="ac-tiles ac-few">
        <div><Icon name="receipt-indian-rupee" /><b>{rupees(spentOf(list))}</b><span>Total spent{back > 0 ? ', after refunds' : ''}</span></div>
        {back > 0 && <div><Icon name="circle-check" /><b>{rupees(back)}</b><span>Refunded to you</span></div>}
        {w && <Link to="/wallet"><Icon name="wallet" /><b>{rupees(w.available_paise)}</b><span>In your wallet ›</span></Link>}
      </div>
      <p className="muted">{payOnline() ? 'You pay online when you book. We hold the money until the job is done.' : 'You pay your helper directly after each job, by UPI or cash. The amounts here are the prices of your completed bookings.'}</p>
      {!list.length ? <p className="muted">No payments yet. They show here once a job is {payOnline() ? 'booked' : 'completed'}.</p> : (
        <ul className="ac-list ac-pays">
          {list.map((p) => (
            <li key={p.key}>
              <span className="ac-main">{p.to ? <Link to={p.to}><b>{p.title}</b></Link> : <b>{p.title}</b>}<span>{when(p.at)}{p.how && ` · ${p.how}`}</span>{p.ref && <span>Ref {p.ref}</span>}</span>
              <span className="ac-end"><b className={p.back ? 'ok' : ''}>{p.back ? '+' : ''}{rupees(p.amount)}</b><span className={`tx-status ${p.tone}`}>{p.status}</span></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ---------------- ratings ----------------
export function CustomerRatings() {
  const [rows, err, reload] = useLoad(() => get('/tasks/mine'))
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  const todo = toRate(rows)
  const given = rows.flatMap((t) => t.helpers.filter((h) => h.my_rating != null).map((h) => ({ t, h })))
  return (
    <div className="ac">
      <h1>Ratings</h1>
      <p className="muted">Rate the services you have taken. It helps other customers choose a good helper.</p>
      {!todo.length && !given.length && <p className="muted">Nothing to rate yet. A service shows here once it is completed.</p>}
      {todo.length > 0 && <h2 className="ac-h2">Waiting for your rating ({todo.length})</h2>}
      {todo.map(({ t, h }) => (
        <div key={t.task_id + h.helper_id} className="ac-rate">
          <BookingRow t={t} />
          <RateHelper taskId={t.task_id} h={h} onDone={reload} />
        </div>
      ))}
      {given.length > 0 && <h2 className="ac-h2">Your ratings</h2>}
      {given.length > 0 && (
        <ul className="ac-list ac-pays">
          {given.map(({ t, h }) => (
            <li key={t.task_id + h.helper_id}>
              <span className="ac-main"><Link to={`/my-tasks/${t.task_id}`}><b>{t.service_name}</b></Link><span>{h.name} · {when(t.starts_at)}</span>{h.my_review && <span>“{h.my_review}”</span>}</span>
              <span className="ac-end"><Stars n={h.my_rating} /></span>
            </li>
          ))}
        </ul>
      )}
      <p className="small muted">Helpers can rate customers too. Only helpers and our team see those ratings.</p>
    </div>
  )
}

// ---------------- profile ----------------
export function CustomerProfile() {
  const { user } = useAuth()
  const [me, err, reload] = useLoad(() => get('/profiles/me'))
  const [f, setF] = useState(null)
  const [saved, setSaved] = useState(false)
  const act = useAction()
  const photo = useAction()
  const [camera, setCamera] = useState(false)
  if (err) return <Err>{err}</Err>
  if (!me) return <Loading />
  const base = { name: me.display_name || '', phone: phoneText(user.phone), pincode: user.pincode || '', address: user.address_line || '' }
  const v = f || base
  const set = (k, x) => { setSaved(false); setF({ ...v, [k]: x }) }
  const save = () => {
    act.run(async () => {
      if (v.phone !== base.phone) await savePhone(v.phone)
      if (v.pincode && (v.pincode !== base.pincode || v.address !== base.address)) {
        const u = await put('/auth/me/address', { pincode: v.pincode, address_line: v.address })
        const a = getAuth()
        if (a) setAuth({ ...a, user: { ...a.user, ...u } })
      }
      if (v.name.trim() !== base.name) await put('/profiles/me', { display_name: v.name.trim() })
      await reload(); setF(null); setSaved(true)
    })
  }
  const pic = me.photos?.[0]
  const change = (file) => photo.run(async () => { await upload('/profiles/me/photos', { position: pic?.position ?? 0, file }); setCamera(false); reload() })
  return (
    <div className="ac ac-narrow">
      <h1>My profile</h1>
      <div className="card ac-photo">
        <Avatar src={pic?.url} name={me.display_name} size={84} />
        <div><b>{me.display_name}</b><span className="muted">{user.email}</span>
          <div className="row">
            <button type="button" className="ghost small" disabled={photo.busy} onClick={() => setCamera(true)}>{photo.busy ? 'Please wait…' : pic ? 'Change photo' : 'Add a photo'}</button>
            {pic && <button type="button" className="ghost small" disabled={photo.busy} onClick={() => photo.run(async () => { await del(`/profiles/me/photos/${pic.position}`); reload() })}>Remove</button>}
          </div>
          <Err>{photo.error}</Err>
        </div>
        {camera && <GuidedCamera shape="face" title="Your photo" busy={photo.busy} error={photo.error} onPhoto={change} onClose={() => setCamera(false)} />}
      </div>
      <CheckedForm className="card stack" onSubmit={save}>
        <h2>Edit profile</h2>
        <label>Name<input required maxLength={40} autoComplete="name" value={v.name} onChange={(e) => set('name', e.target.value)} /></label>
        <PhoneField value={v.phone} required={!!base.phone} onChange={(x) => set('phone', x)} hint="A helper sees it only after they accept your booking." />
        <PincodeInput value={v.pincode} required={!!(base.pincode || v.address)} onChange={(x) => set('pincode', x)} />
        <label>Address<input maxLength={200} autoComplete="street-address" value={v.address} onChange={(e) => set('address', e.target.value)} placeholder="House, street, area" /></label>
        <div className="row"><button disabled={act.busy}>{act.busy ? 'Saving…' : 'Save changes'}</button>{saved && <span className="ok" role="status">✓ Saved</span>}</div>
        <Err>{act.error}</Err>
      </CheckedForm>
      <PasswordCard />
      <DeleteAccount />
    </div>
  )
}
