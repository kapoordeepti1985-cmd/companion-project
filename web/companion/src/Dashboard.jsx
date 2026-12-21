import { useState } from 'react'
import { Link } from 'react-router-dom'
import { del, get, post, put } from '@shared/api.js'
import { dayLabel, indiaDay, rupees, statusText, when } from '@shared/format.js'
import { Chips, Err, Loading, useAction, useLoad } from '@shared/ui.jsx'

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export default function Dashboard() {
  const [me, meErr, reloadMe] = useLoad(() => get('/companions/me'))
  const [profile] = useLoad(() => get('/profiles/me'))
  const [bookings] = useLoad(() => get('/bookings'))
  const [payout, , reloadPayout] = useLoad(() => get('/payments/payout-account'))
  const [avail, , reloadAvail] = useLoad(() => get('/companions/me/availability'))
  if (meErr) return <Err>{meErr}</Err>
  if (!me || !profile) return <Loading />

  const steps = [
    ['Add at least one photo', profile.photos?.length > 0, '/profile'],
    ['Get your selfie verified', profile.is_verified, '/profile'],
    ['Set your rate and services', me.exists, '#settings'],
    ['Set the hours you are free', avail?.rules?.length > 0, '#hours'],
    ['Add the UPI ID you want to be paid on', !!payout?.upi_id, '#payout'],
  ]
  const requests = (bookings || []).filter((b) => b.status === 'requested')
  const upcoming = (bookings || []).filter((b) => ['accepted', 'paid', 'in_progress'].includes(b.status))
  const earned = (bookings || []).filter((b) => b.status === 'completed').reduce((n, b) => n + b.payout_paise, 0)

  return (
    <div className="stack">
      <h1>Your companion dashboard</h1>
      <div className="card">
        <div className="spread">
          <h2>Status: {me.exists ? { pending: 'Waiting for approval', approved: 'Approved and listed', rejected: 'Not approved' }[me.kyc_status] : 'Not set up yet'}</h2>
          {me.exists && <span className="tag">{me.accepting ? 'Taking bookings' : 'Paused'}</span>}
        </div>
        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {steps.map(([label, ok, to]) => (
            <li key={label} style={{ padding: '.25rem 0' }}>
              <span className={ok ? 'ok' : 'muted'}>{ok ? '✓' : '○'}</span>{' '}
              {ok ? label : (to.startsWith('#') ? <a href={to}>{label}</a> : <Link to={to}>{label}</Link>)}
            </li>
          ))}
        </ul>
        {me.kyc_status === 'pending' && <p className="small muted">Our team approves companions after the selfie check. You'll get a message when you're listed.</p>}
        <p className="small muted">Completed so far: {rupees(earned)} earned.</p>
      </div>

      {requests.length > 0 && (
        <div className="card">
          <h2>New requests</h2>
          {requests.map((b) => <BookingLine key={b.booking_id} b={b} />)}
        </div>
      )}
      {upcoming.length > 0 && (
        <div className="card">
          <h2>Coming up</h2>
          {upcoming.map((b) => <BookingLine key={b.booking_id} b={b} />)}
        </div>
      )}

      <Settings me={me} profile={profile} onSaved={reloadMe} />
      {avail && <Availability avail={avail} onSaved={reloadAvail} />}
      <Payout current={payout?.upi_id} onSaved={reloadPayout} />
    </div>
  )
}

function BookingLine({ b }) {
  return (
    <Link to={`/my-bookings/${b.booking_id}`} className="spread" style={{ textDecoration: 'none', color: 'inherit', padding: '.4rem 0', borderBottom: '1px solid var(--line)' }}>
      <span><b>{b.activity_name}</b> with {b.other?.display_name} · {when(b.starts_at)}</span>
      <span className="muted small">{statusText[b.status]}</span>
    </Link>
  )
}

function Settings({ me, profile, onSaved }) {
  const [services] = useLoad(() => get('/services'))
  const [cities] = useLoad(() => get('/cities'))
  const [form, setForm] = useState(null)
  const [saved, setSaved] = useState(false)
  const act = useAction()
  if (!services || !cities) return <div className="card"><Loading /></div>
  const f = form || {
    rupees: me.exists ? me.hourly_rate_paise / 100 : 500, min_hours: me.min_hours || 1, max_hours: me.max_hours || 4,
    accepting: me.exists ? me.accepting : true, city_id: me.city_id || profile.city_id || cities[0].city_id,
    activity_slugs: me.activity_slugs || [],
  }
  const set = (k, v) => { setSaved(false); setForm({ ...f, [k]: v }) }
  const submit = (e) => {
    e.preventDefault()
    act.run(async () => {
      await put('/companions/me', {
        hourly_rate_paise: Math.round(Number(f.rupees) * 100), min_hours: +f.min_hours, max_hours: +f.max_hours,
        accepting: f.accepting, city_id: +f.city_id, activity_slugs: f.activity_slugs,
      })
      setForm(null); setSaved(true); onSaved()
    })
  }
  const pendingCare = Object.entries(me.service_approvals || {}).filter(([, s]) => s !== 'approved')
  const chosen = services.filter((s) => f.activity_slugs.includes(s.slug) && s.note)
  return (
    <form id="settings" className="card stack" onSubmit={submit}>
      <h2>Rate and services</h2>
      <div className="row">
        <label>₹ an hour<input type="number" min={100} max={50000} step={50} required value={f.rupees} onChange={(e) => set('rupees', e.target.value)} style={{ width: 130 }} /></label>
        <label>Min hours<input type="number" min={1} max={12} value={f.min_hours} onChange={(e) => set('min_hours', e.target.value)} style={{ width: 90 }} /></label>
        <label>Max hours<input type="number" min={1} max={12} value={f.max_hours} onChange={(e) => set('max_hours', e.target.value)} style={{ width: 90 }} /></label>
        <label>City
          <select value={f.city_id} onChange={(e) => set('city_id', e.target.value)}>
            {cities.map((c) => <option key={c.city_id} value={c.city_id}>{c.name}</option>)}
          </select>
        </label>
      </div>
      <label style={{ fontWeight: 400 }}><input type="checkbox" checked={f.accepting} onChange={(e) => set('accepting', e.target.checked)} />Taking new bookings</label>
      <div>
        <b>Services you offer</b>
        <Chips options={services} value={f.activity_slugs} onChange={(v) => set('activity_slugs', v)} />
      </div>
      {chosen.length > 0 && (
        <ul className="small muted">{chosen.map((s) => <li key={s.slug}><b>{s.name}:</b> {s.note}</li>)}</ul>
      )}
      {pendingCare.length > 0 && (
        <p className="small warn">Waiting for our team to approve: {pendingCare.map(([slug, st]) => `${services.find((s) => s.slug === slug)?.name || slug} (${st})`).join(', ')}.
          Customers can't book these until they're approved.</p>
      )}
      <div className="row"><button disabled={act.busy || (!form && me.exists)}>{me.exists ? 'Save' : 'Apply to be listed'}</button>{saved && <span className="ok">Saved</span>}</div>
      <Err>{act.error}</Err>
    </form>
  )
}

function Availability({ avail, onSaved }) {
  const [rules, setRules] = useState(null)
  const [off, setOff] = useState(indiaDay(1))
  const act = useAction()
  const r = rules || avail.rules
  const update = (i, k, v) => setRules(r.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
  return (
    <div id="hours" className="card stack">
      <h2>When you're free each week</h2>
      <p className="small muted">India time. Customers can book any free 30-minute start inside these hours, at least 2 hours ahead.</p>
      {r.length === 0 && <p className="muted">No hours yet.</p>}
      {r.map((x, i) => (
        <div className="row" key={i}>
          <select value={x.weekday} onChange={(e) => update(i, 'weekday', Number(e.target.value))}>
            {WEEKDAYS.map((d, n) => <option key={d} value={n}>{d}</option>)}
          </select>
          <input type="time" step={1800} value={x.start} onChange={(e) => update(i, 'start', e.target.value)} />
          <span>to</span>
          <input type="time" step={1800} value={x.end === '24:00' ? '23:59' : x.end} onChange={(e) => update(i, 'end', e.target.value === '23:59' ? '24:00' : e.target.value)} />
          <button type="button" className="ghost small" onClick={() => setRules(r.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <div className="row">
        <button type="button" className="ghost" onClick={() => setRules([...r, { weekday: 5, start: '11:00', end: '19:00' }])}>Add hours</button>
        <button type="button" disabled={act.busy || !rules} onClick={() => act.run(async () => { await put('/companions/me/availability', { rules: r }); setRules(null); onSaved() })}>Save hours</button>
      </div>
      <h3>Days off</h3>
      {avail.exceptions.filter((x) => !x.available).map((x) => (
        <div className="row" key={x.day + x.start}>
          <span>{dayLabel(x.day)} {x.start === '00:00' && x.end === '23:59' ? '(whole day)' : `${x.start} to ${x.end}`}</span>
          <button type="button" className="ghost small" onClick={() => act.run(async () => { await del(`/companions/me/availability/exceptions/${x.day}/${x.start}`); onSaved() })}>Remove</button>
        </div>
      ))}
      <div className="row">
        <input type="date" min={indiaDay(0)} value={off} onChange={(e) => setOff(e.target.value)} />
        <button type="button" className="ghost" disabled={act.busy} onClick={() => act.run(async () => { await post('/companions/me/availability/exceptions', { day: off, available: false }); onSaved() })}>Take this day off</button>
      </div>
      <Err>{act.error}</Err>
    </div>
  )
}

function Payout({ current, onSaved }) {
  const [upi, setUpi] = useState(null)
  const act = useAction()
  const v = upi ?? current ?? ''
  return (
    <form id="payout" className="card stack" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await put('/payments/payout-account', { upi_id: v.trim() }); setUpi(null); onSaved() }) }}>
      <h2>Where we pay you</h2>
      <p className="small muted">Your earnings go to this UPI ID about 24 hours after each booking ends, after the platform's share.</p>
      <label>UPI ID<input required value={v} onChange={(e) => setUpi(e.target.value)} placeholder="name@okaxis" /></label>
      <div className="row"><button disabled={act.busy || upi === null}>Save UPI ID</button>{current && upi === null && <span className="ok">Saved</span>}</div>
      <Err>{act.error}</Err>
    </form>
  )
}
