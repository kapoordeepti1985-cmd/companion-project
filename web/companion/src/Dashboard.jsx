import { useState } from 'react'
import { Link } from 'react-router-dom'
import { del, get, post, put } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { dayLabel, indiaDay, rupees, when } from '@shared/format.js'
import { Err, Loading, useAction, useLoad } from '@shared/ui.jsx'
import { site } from './site.js'
import './dashboard.css'
import { TransactionList } from './Transactions.jsx'

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const TABS = [['services', 'Rate & services'], ['hours', 'Free hours'], ['payout', 'Payments']]

export default function Dashboard() {
  const { user } = useAuth()
  const [me, meErr, reloadMe] = useLoad(() => get('/companions/me'))
  const [profile] = useLoad(() => get('/profiles/me'))
  const [bookings, , reloadBookings] = useLoad(() => get('/bookings'))
  const [payout, , reloadPayout] = useLoad(() => get('/payments/payout-account'))
  const [avail, , reloadAvail] = useLoad(() => get('/companions/me/availability'))
  const [tab, setTab] = useState('services')
  if (meErr) return <Err>{meErr}</Err>
  if (!me || !profile) return <Loading />

  const goTab = (k) => { setTab(k); setTimeout(() => document.getElementById('dash-settings')?.scrollIntoView({ behavior: 'smooth' }), 0) }
  const steps = [
    { label: 'Add at least one photo', hint: 'Clear, recent, face visible.', done: profile.photos?.length > 0, to: '/profile' },
    { label: 'Get your selfie verified', hint: 'A quick selfie so customers know it is really you.', done: profile.is_verified, to: '/profile' },
    { label: 'Set your rate and services', hint: 'Your hourly rate and what you are happy to do.', done: me.exists, tab: 'services' },
    { label: 'Set the hours you are free', hint: 'Customers can only book inside these hours.', done: avail?.rules?.length > 0, tab: 'hours' },
    { label: 'Add your bank account', hint: 'Razorpay sends your earnings here.', done: !!payout?.bank_added, tab: 'payout' },
  ]
  const doneCount = steps.filter((s) => s.done).length
  const next = steps.find((s) => !s.done)
  const list = bookings || []
  const requests = list.filter((b) => b.status === 'requested')
  const upcoming = list.filter((b) => ['accepted', 'paid', 'in_progress'].includes(b.status))
  const completed = list.filter((b) => b.status === 'completed')
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0)
  const earned = completed.reduce((n, b) => n + (b.payout_paise || 0), 0)
  const earnedMonth = completed.filter((b) => new Date(b.starts_at) >= monthStart).reduce((n, b) => n + (b.payout_paise || 0), 0)
  const status = !me.exists ? ['Not set up yet', 'off'] : me.kyc_status === 'approved'
    ? (me.accepting ? ['Listed · taking bookings', 'ok'] : ['Listed · paused', 'warn'])
    : me.kyc_status === 'pending' ? ['Waiting for approval', 'warn'] : ['Not approved', 'bad']

  return (
    <div className="dash">
      <div className="dash-head">
        <div>
          <p className="muted small dash-eyebrow">Companion dashboard</p>
          <h1>Namaste, {profile.display_name || user?.email?.split('@')[0]} 👋</h1>
        </div>
        <span className={`dash-status ${status[1]}`}>{status[0]}</span>
      </div>

      {next && (
        <section className="dash-card dash-setup">
          <h2>Finish setting up <span className="muted">· {doneCount} of {steps.length} done</span></h2>
          <div className="dash-bar" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={doneCount}>
            <span style={{ width: `${(doneCount / steps.length) * 100}%` }} />
          </div>
          <ol className="dash-steps">
            {steps.map((s, i) => (
              <li key={s.label} className={s.done ? 'done' : s === next ? 'next' : ''}>
                <span className="dash-step-ico" aria-hidden="true">{s.done ? '✓' : i + 1}</span>
                <div className="grow"><b>{s.label}</b><div className="muted small">{s.hint}</div></div>
                {!s.done && (s.to
                  ? <Link to={s.to} className={s === next ? 'dash-btn' : 'dash-btn ghost'}>{s === next ? 'Do this next' : 'Open'}</Link>
                  : <button type="button" className={s === next ? 'dash-btn' : 'dash-btn ghost'} onClick={() => goTab(s.tab)}>{s === next ? 'Do this next' : 'Open'}</button>)}
              </li>
            ))}
          </ol>
          {me.kyc_status === 'pending' && <p className="small muted">Our team approves companions after the selfie check. You'll get a notification when you're listed.</p>}
        </section>
      )}

      <div className="dash-stats">
        <Stat label="Earned this month" value={rupees(earnedMonth) || '₹0'} />
        <Stat label="Earned in total" value={rupees(earned) || '₹0'} />
        <Stat label="Coming up" value={upcoming.length} />
        <Stat label="New requests" value={requests.length} hot={requests.length > 0} />
      </div>

      {requests.length > 0 && (
        <section className="dash-card">
          <h2>New booking requests</h2>
          {requests.map((b) => <RequestRow key={b.booking_id} b={b} onDone={reloadBookings} />)}
        </section>
      )}

      <section className="dash-card">
        <div className="spread"><h2>Coming up</h2><Link to="/my-bookings" className="small">All bookings →</Link></div>
        {upcoming.length === 0
          ? <p className="muted small">No upcoming bookings yet. {me.exists && me.kyc_status === 'approved' ? 'Keep your hours open and your profile fresh.' : 'Finish setting up to get listed.'}</p>
          : upcoming.map((b) => <BookingRow key={b.booking_id} b={b} />)}
      </section>

      <section className="dash-card" id="dash-settings">
        <div className="dash-tabs" role="tablist">
          {TABS.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
        {tab === 'services' && <Settings me={me} profile={profile} onSaved={reloadMe} />}
        {tab === 'hours' && (avail ? <Availability avail={avail} onSaved={reloadAvail} /> : <Loading />)}
        {tab === 'payout' && <Payout current={payout} onSaved={reloadPayout} />}
      </section>
    </div>
  )
}

function Stat({ label, value, hot }) {
  return <div className={hot ? 'dash-stat hot' : 'dash-stat'}><span className="muted small">{label}</span><b>{value}</b></div>
}

function RequestRow({ b, onDone }) {
  const act = useAction()
  return (
    <div className="dash-row">
      <div className="grow">
        <b>{b.activity_name}</b> with {b.other?.display_name || 'a customer'}
        <div className="muted small">{when(b.starts_at)} · {b.place_name}{b.place_city ? `, ${b.place_city}` : ''} · you get {rupees(b.payout_paise)}</div>
        <Err>{act.error}</Err>
      </div>
      <div className="dash-actions">
        <Link to={`/my-bookings/${b.booking_id}`} className="dash-btn ghost">Details</Link>
        <button type="button" className="dash-btn ghost" disabled={act.busy}
          onClick={() => window.confirm('Decline this request?') && act.run(async () => { await post(`/bookings/${b.booking_id}/decline`, {}); onDone() })}>Decline</button>
        <button type="button" className="dash-btn" disabled={act.busy}
          onClick={() => act.run(async () => { await post(`/bookings/${b.booking_id}/accept`, {}); onDone() })}>Accept</button>
      </div>
    </div>
  )
}

function BookingRow({ b }) {
  const label = { accepted: 'Waiting for payment', paid: 'Confirmed', in_progress: 'Happening now' }[b.status] || b.status
  return (
    <Link to={`/my-bookings/${b.booking_id}`} className="dash-row link">
      <div className="grow"><b>{b.activity_name}</b> with {b.other?.display_name}
        <div className="muted small">{when(b.starts_at)} · {b.place_name}</div></div>
      <span className={b.status === 'paid' || b.status === 'in_progress' ? 'dash-pill ok' : 'dash-pill'}>{label}</span>
    </Link>
  )
}

// ---------------- rate and services ----------------

function Settings({ me, profile, onSaved }) {
  const [services] = useLoad(() => get('/services'))
  const [cities] = useLoad(() => get('/cities'))
  const [form, setForm] = useState(null)
  const [saved, setSaved] = useState(false)
  const act = useAction()
  if (!services || !cities) return <Loading />
  const f = form || {
    rupees: me.exists ? me.hourly_rate_paise / 100 : 500, min_hours: me.min_hours || 1, max_hours: me.max_hours || 4,
    accepting: me.exists ? me.accepting : true, city_id: me.city_id || profile.city_id || cities[0].city_id,
    activity_slugs: me.activity_slugs || [],
    chat_rupees: (me.chat_rate_paise || me.chat_rates?.chat_rate_default_paise || 1000) / 100,
  }
  const cr = me.chat_rates || { chat_rate_min_paise: 500, chat_rate_max_paise: 5000 }
  const set = (k, v) => { setSaved(false); setForm({ ...f, [k]: v }) }
  const toggle = (slug) => set('activity_slugs', f.activity_slugs.includes(slug) ? f.activity_slugs.filter((x) => x !== slug) : [...f.activity_slugs, slug])
  const submit = (e) => {
    e.preventDefault()
    act.run(async () => {
      await put('/companions/me', {
        hourly_rate_paise: Math.round(Number(f.rupees) * 100), min_hours: +f.min_hours, max_hours: +f.max_hours,
        accepting: f.accepting, city_id: +f.city_id, activity_slugs: f.activity_slugs,
        chat_rate_paise: Math.round(Number(f.chat_rupees) * 100),
      })
      setForm(null); setSaved(true); onSaved()
    })
  }
  const groups = services.reduce((m, s) => { (m[s.group || 'Other'] ||= []).push(s); return m }, {})
  const pendingCare = Object.entries(me.service_approvals || {}).filter(([, s]) => s !== 'approved')
  const chosen = services.filter((s) => f.activity_slugs.includes(s.slug) && s.note)
  const hourOpts = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
  return (
    <form className="stack dash-form" onSubmit={submit}>
      <div className="dash-grid4">
        <label>Rate (₹ an hour)<input type="number" min={100} max={50000} step={50} required value={f.rupees} onChange={(e) => set('rupees', e.target.value)} /></label>
        <label>Shortest booking<select value={f.min_hours} onChange={(e) => set('min_hours', e.target.value)}>{hourOpts(1, 12).map((h) => <option key={h} value={h}>{h} hour{h > 1 ? 's' : ''}</option>)}</select></label>
        <label>Longest booking<select value={f.max_hours} onChange={(e) => set('max_hours', e.target.value)}>{hourOpts(1, 12).map((h) => <option key={h} value={h}>{h} hour{h > 1 ? 's' : ''}</option>)}</select></label>
        <label>City<select value={f.city_id} onChange={(e) => set('city_id', e.target.value)}>{cities.map((c) => <option key={c.city_id} value={c.city_id}>{c.name}</option>)}</select></label>
      </div>
      <label className="dash-chat-rate">Chat rate (₹ a minute)
        <input type="number" min={cr.chat_rate_min_paise / 100} max={cr.chat_rate_max_paise / 100} step={1} required value={f.chat_rupees} onChange={(e) => set('chat_rupees', e.target.value)} />
        <span className="muted small">Between {rupees(cr.chat_rate_min_paise)} and {rupees(cr.chat_rate_max_paise)}. People pay this per minute of chat; you get it minus the platform's share.</span>
      </label>
      <label className="dash-switch">
        <input type="checkbox" checked={f.accepting} onChange={(e) => set('accepting', e.target.checked)} />
        <span><b>Taking new bookings</b><span className="muted small"> Turn off to pause. Your profile stays, but no one can book you.</span></span>
      </label>
      <div>
        <div className="spread"><b>Services you offer</b><span className="muted small">{f.activity_slugs.length} chosen</span></div>
        {Object.entries(groups).map(([g, items]) => (
          <div key={g} className="dash-group">
            <span className="dash-group-name">{g}</span>
            <div className="chips">
              {items.map((s) => (
                <button type="button" key={s.slug} className={f.activity_slugs.includes(s.slug) ? 'chip on' : 'chip'} onClick={() => toggle(s.slug)}>
                  {f.activity_slugs.includes(s.slug) && '✓ '}{s.name}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {chosen.length > 0 && <ul className="small muted">{chosen.map((s) => <li key={s.slug}><b>{s.name}:</b> {s.note}</li>)}</ul>}
      {pendingCare.length > 0 && (
        <p className="small warn">Waiting for our team to approve: {pendingCare.map(([slug, st]) => `${services.find((s) => s.slug === slug)?.name || slug} (${st})`).join(', ')}.
          Customers can't book these until they're approved.</p>
      )}
      {Number(f.min_hours) > Number(f.max_hours) && <p className="small warn">The shortest booking can't be longer than the longest.</p>}
      <div className="row">
        <button className="dash-btn" disabled={act.busy || (!form && me.exists) || f.activity_slugs.length === 0 || Number(f.min_hours) > Number(f.max_hours)}>{me.exists ? 'Save changes' : 'Apply to be listed'}</button>
        {saved && <span className="ok">Saved ✓</span>}
        {f.activity_slugs.length === 0 && <span className="muted small">Pick at least one service.</span>}
      </div>
      <Err>{act.error}</Err>
    </form>
  )
}

// ---------------- weekly hours ----------------

function toWeek(rules) {
  const week = WEEKDAYS.map(() => ({ on: false, start: '10:00', end: '20:00' }))
  for (const r of rules) week[r.weekday] = { on: true, start: r.start, end: r.end }
  return week
}

function Availability({ avail, onSaved }) {
  const multi = WEEKDAYS.some((_, d) => avail.rules.filter((r) => r.weekday === d).length > 1)
  const [week, setWeek] = useState(null)
  const [saved, setSaved] = useState(false)
  const [off, setOff] = useState(indiaDay(1))
  const act = useAction()
  const w = week || toWeek(avail.rules)
  const change = (i, patch) => { setSaved(false); setWeek(w.map((x, j) => (j === i ? { ...x, ...patch } : x))) }
  const copyAll = (i) => { setSaved(false); setWeek(w.map((x) => ({ ...x, on: true, start: w[i].start, end: w[i].end }))) }
  const bad = w.some((x) => x.on && x.end !== '24:00' && x.end <= x.start)
  const save = () => act.run(async () => {
    const rules = w.flatMap((x, d) => (x.on ? [{ weekday: d, start: x.start, end: x.end }] : []))
    await put('/companions/me/availability', { rules }); setWeek(null); setSaved(true); onSaved()
  })
  return (
    <div className="stack dash-form">
      <p className="muted small">India time. Customers can book any free 30-minute start inside these hours, at least 2 hours ahead.</p>
      {multi && <p className="small warn">Some days had more than one time slot. Saving here keeps one slot per day.</p>}
      <div className="dash-week">
        {w.map((x, i) => (
          <div key={WEEKDAYS[i]} className={x.on ? 'dash-day on' : 'dash-day'}>
            <label className="dash-day-name"><input type="checkbox" checked={x.on} onChange={(e) => change(i, { on: e.target.checked })} /> {WEEKDAYS[i]}</label>
            {x.on ? (
              <div className="dash-day-times">
                <input type="time" step={1800} value={x.start} onChange={(e) => change(i, { start: e.target.value })} aria-label={`${WEEKDAYS[i]} from`} />
                <span className="muted">to</span>
                <input type="time" step={1800} value={x.end === '24:00' ? '23:59' : x.end} onChange={(e) => change(i, { end: e.target.value === '23:59' ? '24:00' : e.target.value })} aria-label={`${WEEKDAYS[i]} until`} />
                <button type="button" className="dash-link" onClick={() => copyAll(i)}>Use for every day</button>
              </div>
            ) : <span className="muted small">Not available</span>}
          </div>
        ))}
      </div>
      {bad && <p className="small warn">An end time is before its start time.</p>}
      <div className="row">
        <button type="button" className="dash-btn" disabled={act.busy || !week || bad} onClick={save}>Save hours</button>
        {saved && <span className="ok">Saved ✓</span>}
      </div>

      <h3 style={{ marginBottom: 0 }}>Days off</h3>
      <p className="muted small" style={{ marginTop: 0 }}>Block a date when you're not free (holiday, exam, function at home).</p>
      {avail.exceptions.filter((x) => !x.available).map((x) => (
        <div className="dash-row" key={x.day + x.start}>
          <span className="grow">🌴 {dayLabel(x.day)} {x.start === '00:00' && x.end === '23:59' ? '(whole day)' : `${x.start} to ${x.end}`}</span>
          <button type="button" className="dash-btn ghost" onClick={() => act.run(async () => { await del(`/companions/me/availability/exceptions/${x.day}/${x.start}`); onSaved() })}>Remove</button>
        </div>
      ))}
      <div className="row">
        <input type="date" min={indiaDay(0)} value={off} onChange={(e) => setOff(e.target.value)} style={{ maxWidth: 200 }} />
        <button type="button" className="dash-btn ghost" disabled={act.busy} onClick={() => act.run(async () => { await post('/companions/me/availability/exceptions', { day: off, available: false }); onSaved() })}>Take this day off</button>
      </div>
      <Err>{act.error}</Err>
    </div>
  )
}

// ---------------- payments ----------------

// Her bank account: Razorpay sends her share (the booking or chat amount minus the platform fee) straight to it.
function Payout({ current, onSaved }) {
  const empty = { holder_name: '', account_number: '', confirm: '', ifsc: '' }
  const [f, setF] = useState(null)
  const act = useAction()
  const has = current?.bank_added
  const v = f || empty
  const set = (k, val) => setF({ ...v, [k]: val })
  const mismatch = v.confirm && v.account_number.replace(/\s/g, '') !== v.confirm.replace(/\s/g, '')
  const save = (e) => {
    e.preventDefault()
    if (mismatch) return
    act.run(async () => {
      await put('/payments/payout-account', { holder_name: v.holder_name, account_number: v.account_number, ifsc: v.ifsc })
      setF(null); onSaved()
    })
  }
  return (
    <div className="stack dash-form">
      <div className="dash-info">🏦 You keep <b>{100 - site.commissionPct}%</b> of every booking and paid chat minute; the platform fee is {site.commissionPct}%. Razorpay sends your share straight to your bank account, about 24 hours after each booking ends.</div>
      {has && !f ? (
        <div className="card row" style={{ justifyContent: 'space-between' }}>
          <div><b>{current.holder_name}</b><div className="muted small">Account ending {current.account_last4} · IFSC {current.ifsc}</div></div>
          <button type="button" className="ghost" onClick={() => setF(empty)}>Change bank account</button>
        </div>
      ) : (
        <form className="stack" onSubmit={save} autoComplete="off">
          <label>Name on the bank account<input required minLength={3} value={v.holder_name} onChange={(e) => set('holder_name', e.target.value)} placeholder="As written in your passbook" style={{ maxWidth: 360 }} /></label>
          <label>Account number<input required inputMode="numeric" autoComplete="off" value={v.account_number} onChange={(e) => set('account_number', e.target.value.replace(/[^\d ]/g, ''))} style={{ maxWidth: 360 }} /></label>
          <label>Account number again<input required inputMode="numeric" autoComplete="off" value={v.confirm} onChange={(e) => set('confirm', e.target.value.replace(/[^\d ]/g, ''))} style={{ maxWidth: 360 }} onPaste={(e) => e.preventDefault()} />
            {mismatch && <span className="small warn">The two account numbers don't match.</span>}</label>
          <label>IFSC code<input required maxLength={11} value={v.ifsc} onChange={(e) => set('ifsc', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder="e.g. HDFC0001234" style={{ maxWidth: 200 }} /></label>
          <p className="small muted" style={{ margin: 0 }}>Your account number is stored encrypted. Only the last 4 digits are shown, to you and to our team.</p>
          <div className="row">
            <button className="dash-btn" disabled={act.busy || mismatch}>Save bank account</button>
            {has && <button type="button" className="ghost" onClick={() => setF(null)}>Cancel</button>}
          </div>
          <Err>{act.error}</Err>
        </form>
      )}
      <h3 style={{ marginBottom: 0 }}>Earnings from paid chat</h3>
      <p className="small muted" style={{ marginTop: 0 }}>Your share of every chat minute is added to your wallet, and you can withdraw it to your bank account. <Link to="/wallet">See every entry →</Link></p>
      <h3 style={{ marginBottom: 0 }}>Booking earnings</h3>
      <TransactionList />
    </div>
  )
}
