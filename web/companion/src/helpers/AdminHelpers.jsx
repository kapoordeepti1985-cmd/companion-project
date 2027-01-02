// Admin for the helper marketplace: feature switches, services and prices with the platform margin,
// helper approvals (with care badges), and every task (refund or pay out a reported problem).
import { useState } from 'react'
import { get, post, put } from '@shared/api.js'
import { approvalChecks, hiring, payOnline } from '@shared/brand.js'
import { phoneText, rupees, when } from '@shared/format.js'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import { indiaDay } from '@shared/format.js'
import { Alerts, Photos, Wellbeing } from './Care.jsx'
import { TimesText } from './FreeTimes.jsx'
import { KycCheck } from './Kyc.jsx'
import { AskAll, AskOne } from './AskByEmail.jsx'
import { PoliceDetails } from './Police.jsx'
import { PhotoCheck } from './Browse.jsx'
import { CATEGORY_ICONS } from './icons.jsx'
import { Status, VisitFor } from './Customer.jsx'
import './helpers.css'

const GROUPS = [['new', 'New: helper marketplace (on)'], ['old', 'Old: companion site (off, nothing deleted; parts marked ⚠️ carry a legal risk)'], ['core', 'Used by both (always on)']]

export function FeaturesTab() {
  const [rows, err, reload] = useLoad(() => get('/admin/features'))
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>Switch any part of the website on or off. Nothing is deleted: a switched-off part is hidden from the website and its actions are refused, and it comes back as it was when you switch it on. Changes show within a minute.</p>
      {GROUPS.map(([g, title]) => (
        <div key={g} className="card">
          <b>{title}</b>
          {rows.filter((r) => r.group === g).map((r) => (
            <div key={r.key} className="tk-feat-row">
              <div><b>{r.label}</b>{r.risk && <span className="tk-status disputed" style={{ marginLeft: '.5rem' }}>⚠️ Legal risk</span>}
                <p className="small muted">{r.about}</p>
                {r.risk && <p className="small" style={{ color: 'var(--bad)' }}>{r.risk}</p>}</div>
              <label className="row" style={{ gap: '.4rem' }}>
                <input type="checkbox" checked={r.enabled} disabled={r.locked || act.busy}
                  onChange={(e) => {
                    const on = e.target.checked
                    if (on && r.risk && !window.confirm(`Legal risk: ${r.risk}\n\nGet legal advice before switching this on. Switch it on anyway?`)) return
                    act.run(async () => { await put('/admin/features', { key: r.key, enabled: on, confirm_risk: on && !!r.risk }); reload() })
                  }} />
                <span className="small">{r.locked ? 'Always on' : r.enabled ? 'On' : 'Off'}</span>
              </label>
            </div>
          ))}
        </div>
      ))}
      <Err>{act.error}</Err>
    </div>
  )
}

const BLANK = { slug: '', name: '', category: 'home', description: '', price_type: 'hourly', price_paise: 19900, min_hours: 1, duration_minutes: 60, needs_badge: false, for_business: false, active: true, sort: 1000 }

export function ServicesTab() {
  const [d, err, reload] = useLoad(() => get('/admin/service-catalogue'))
  const [margin, setMargin] = useState(null)
  const [edit, setEdit] = useState(null)
  const [typed, setTyped] = useState({})   // {service: rupees}, prices changed here and not saved yet
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!d) return <Loading />
  const m = margin ?? d.margin_percent
  const cats = Object.entries(d.categories)
  const save = (change) => act.run(async () => { await put('/admin/service-catalogue', change); reload() })
  const paise = (s) => (typed[s.slug] === undefined ? s.price_paise : Math.round(+typed[s.slug] * 100))
  const changed = Object.fromEntries(d.services.filter((s) => paise(s) !== s.price_paise).map((s) => [s.slug, paise(s)]))
  // the lowest and highest price a helper can set; until you type them, half and double the price
  const limit = (s, k) => {
    const t = typed[`${s.slug}.${k}`]
    if (t !== undefined) return Math.round(+t * 100)
    return s.limits_set ? s[`${k}_price_paise`] : k === 'min' ? Math.max(1000, Math.ceil(paise(s) / 200) * 100) : Math.min(10_000_000, paise(s) * 2)
  }
  const limits = Object.fromEntries(d.services.filter((s) => ['min', 'max'].some((k) => typed[`${s.slug}.${k}`] !== undefined)).map((s) => [s.slug, [limit(s, 'min'), limit(s, 'max')]]))
  const count = new Set([...Object.keys(changed), ...Object.keys(limits)]).size
  const wrong = d.services.some((s) => (changed[s.slug] !== undefined || limits[s.slug]) && !(paise(s) >= 1000 && paise(s) <= 10_000_000 && (s.for_business || (limit(s, 'min') >= 1000 && limit(s, 'min') <= paise(s) && limit(s, 'max') >= paise(s) && limit(s, 'max') <= 10_000_000))))
  // the list with one entry moved a place up (-1) or down (1)
  const moved = (list, n, by) => { const out = [...list]; [out[n], out[n + by]] = [out[n + by], out[n]]; return out }
  return (
    <div className="stack">
      <div className="card stack">
        <b>Our margin</b>
        {!payOnline() && <p className="small warn" style={{ margin: 0 }}>Not taken right now: online payment is off (Admin → Features), so customers pay helpers directly and helpers keep the full price.</p>}
        <p className="small muted" style={{ margin: 0 }}>Our commission: the share of every task price the platform keeps when a job is completed. The helper gets the rest. A change applies to new bookings; bookings already made keep the margin they were booked with.</p>
        <div className="row">
          <input type="number" min={0} max={60} value={m} onChange={(e) => setMargin(Math.max(0, Math.min(60, +e.target.value)))} style={{ width: 90 }} /> %
          <button disabled={act.busy || m === d.margin_percent} onClick={() => act.run(async () => { await put('/admin/task-settings', { margin_percent: m }); setMargin(null); reload() })}>Save margin</button>
          <span className="small muted">On a ₹500 task: platform {rupees(500 * m)}, helper {rupees(500 * (100 - m))}</span>
        </div>
      </div>
      <AreaCard />
      <div className="card">
        <div className="spread"><b>Services and prices</b><button className="small" onClick={() => setEdit({ ...BLANK, isNew: true })}>Add a service</button></div>
        <p className="small muted">The standard price is what every helper starts with. Helpers can set their own price between your lowest and highest price. Customers see the price once they have chosen a service and a helper, not under the services. The standard price is charged when no helper is near yet, and for business shifts. A new price counts for new bookings; bookings already made keep theirs.</p>
        <p className="small muted">The homepage slider, the Services menu and the services page show everything in the order you set here. Use ▲ and ▼ to move a category or a service. Hiding deletes nothing: a hidden one can't be booked, and bookings already made go on as normal.</p>
        <Err>{act.error}</Err>
      </div>
      {cats.map(([key, name], n) => {
        const list = d.services.filter((s) => s.category === key)
        const shown = !d.hidden_categories.includes(key)
        return (
          <div key={key} className="card tk-cat">
            <div className="tk-cat-head">
              <Move name={name} first={n === 0} last={n === cats.length - 1} busy={act.busy} onMove={(by) => save({ category_order: moved(cats.map(([k]) => k), n, by) })} />
              <b>{CATEGORY_ICONS[key]} {name}</b>
              <Shown name={name} on={shown} busy={act.busy} onChange={(on) => save({ show_categories: { [key]: on } })} />
            </div>
            {!shown && <p className="small warn">The whole category is hidden from the website.</p>}
            {!list.length && <p className="small muted">No services yet, so the website doesn't show this category.</p>}
            {list.length > 0 && (
              <table><thead><tr><th>Order</th><th>Service</th><th>Standard price</th><th>Lowest to highest</th><th>Helper gets</th><th>On the website</th><th /></tr></thead>
                <tbody>{list.map((s, k) => (
                  <tr key={s.slug} className={s.active && shown ? undefined : 'tk-off'}>
                    <td><Move name={s.name} first={k === 0} last={k === list.length - 1} busy={act.busy} onMove={(by) => save({ service_order: moved(list.map((x) => x.slug), k, by) })} /></td>
                    <td><b>{s.name}</b>{s.needs_badge && <div className="small muted">care clearance needed</div>}{s.for_business && <div className="small muted">for businesses</div>}</td>
                    <td><span className="tk-price-in">₹<input type="number" min={10} max={100000} step={1} aria-label={`Price of ${s.name}`} value={typed[s.slug] ?? s.price_paise / 100} onChange={(e) => setTyped({ ...typed, [s.slug]: e.target.value })} /></span>
                      <span className="small muted">{s.price_type === 'hourly' ? `per hour, min ${s.min_hours || 1} h` : 'per task'}</span></td>
                    <td>{s.for_business ? <span className="small muted">same for everyone</span> : <span className="tk-price-in">₹{['min', 'max'].map((k) => <input key={k} type="number" min={10} max={100000} step={1} aria-label={`${k === 'min' ? 'Lowest' : 'Highest'} price of ${s.name}`} value={typed[`${s.slug}.${k}`] ?? limit(s, k) / 100} onChange={(e) => setTyped({ ...typed, [`${s.slug}.${k}`]: e.target.value })} />)}</span>}</td>
                    <td className="small">{rupees(paise(s) - Math.round(paise(s) * d.margin_percent / 100))}{s.price_type === 'hourly' ? '/h' : ''}</td>
                    <td><Shown name={s.name} on={!!s.active} busy={act.busy} onChange={(on) => save({ show_services: { [s.slug]: on } })} /></td>
                    <td><button className="ghost small" onClick={() => setEdit(s)}>Edit</button></td>
                  </tr>
                ))}</tbody></table>
            )}
          </div>
        )
      })}
      {count > 0 && (
        <div className="card tk-save" role="status">
          <b>{count} {count > 1 ? 'prices' : 'price'} changed</b>
          <button disabled={act.busy || wrong} onClick={() => act.run(async () => { await put('/admin/service-catalogue', { prices: changed, price_limits: limits }); setTyped({}); reload() })}>Save prices</button>
          <button className="ghost" disabled={act.busy} onClick={() => setTyped({})}>Undo</button>
          {wrong && <span className="small warn">Each price must be between its lowest and highest price, and all of them between ₹10 and ₹1,00,000.</span>}
          <Err>{act.error}</Err>
        </div>
      )}
      {edit && <ServiceEdit s={edit} categories={d.categories} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload() }} />}
    </div>
  )
}

function Move({ name, first, last, busy, onMove }) {
  return (
    <span className="tk-move">
      <button type="button" className="ghost" aria-label={`Move ${name} up`} title="Move up" disabled={first || busy} onClick={() => onMove(-1)}>▲</button>
      <button type="button" className="ghost" aria-label={`Move ${name} down`} title="Move down" disabled={last || busy} onClick={() => onMove(1)}>▼</button>
    </span>
  )
}

function Shown({ name, on, busy, onChange }) {
  return (
    <label className="tk-shown">
      <input type="checkbox" role="switch" aria-label={`Show ${name} on the website`} checked={on} disabled={busy} onChange={(e) => onChange(e.target.checked)} />
      <span className="small" aria-hidden="true">{on ? 'Shown' : 'Hidden'}</span>
    </label>
  )
}

function AreaCard() {
  const [d, err, reload] = useLoad(() => get('/admin/service-area'))
  const [text, setText] = useState(null)
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!d) return <Loading />
  const now = d.pincodes.join(' ')
  const waiting = d.waiting.filter((w) => !w.served)
  const save = () => {
    if (!text.trim() && !window.confirm('Leave it empty? Customers can then book everywhere in India.')) return
    act.run(async () => { await put('/admin/service-area', { pincodes: text }); setText(null); reload() })
  }
  return (
    <div className="card stack">
      <b>Where we work</b>
      {hiring() && <p className="small warn" style={{ margin: 0 }}>Booking is closed everywhere while you are hiring helpers. Open it in Admin → Helpers by area; that fills in this list.</p>}
      {!now && !hiring() && <p className="small warn" style={{ margin: 0 }}>No list yet: customers can book everywhere, also where you have no helpers.</p>}
      <label>Pincodes, or their first 3 to 5 digits, with a space between<textarea rows={2} maxLength={4000} value={text ?? now} onChange={(e) => setText(e.target.value)} placeholder="201301 201304 2013" /></label>
      <p className="small muted" style={{ margin: 0 }}>201301 is one pincode; 2013 is every pincode that starts with 2013. Bookings already made are not touched.</p>
      <div><button disabled={act.busy || text === null || text.trim() === now} onClick={save}>Save area</button></div>
      <Err>{act.error}</Err>
      {waiting.length > 0 && <div><b className="small">People waiting for you to come</b>{waiting.slice(0, 20).map((w) => <div key={w.pincode} className="small">{w.pincode} {w.city}: {w.people}</div>)}<p className="small muted" style={{ margin: 0 }}>They get a message when you add their pincode.</p></div>}
    </div>
  )
}

function ServiceEdit({ s, categories, onClose, onSaved }) {
  const [f, setF] = useState({ ...BLANK, ...s, price_rupees: (s.price_paise || 0) / 100 })
  const act = useAction()
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const save = (e) => {
    e.preventDefault()
    act.run(async () => {
      const body = {
        name: f.name, name_hi: f.name_hi || '', category: f.category, description: f.description, price_type: f.price_type,
        price_paise: Math.round(+f.price_rupees * 100), min_hours: f.price_type === 'hourly' ? +f.min_hours || 1 : null,
        duration_minutes: f.price_type === 'fixed' ? +f.duration_minutes || null : null,
        needs_badge: !!f.needs_badge, for_business: !!f.for_business, active: !!f.active, sort: +f.sort || 0,
      }
      await put(`/admin/service-catalogue/${f.slug}`, body)
      onSaved()
    })
  }
  return (
    <Modal title={s.isNew ? 'Add a service' : `Edit ${s.name}`} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        {s.isNew && <label>Short name (small letters and _)<input required pattern="[a-z0-9_]{2,40}" value={f.slug} onChange={set('slug')} placeholder="e.g. plant_care" /></label>}
        <label>Name<input required minLength={2} maxLength={80} value={f.name} onChange={set('name')} /></label>
        <label>Name in Hindi (for the Hindi website)<input lang="hi" maxLength={80} value={f.name_hi || ''} onChange={set('name_hi')} placeholder="e.g. पौधों की देखभाल" /></label>
        <label>Category<select value={f.category} onChange={set('category')}>{Object.entries(categories).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>Description<textarea rows={2} maxLength={400} value={f.description} onChange={set('description')} /></label>
        <div className="row">
          <label>Price type<select value={f.price_type} onChange={set('price_type')}><option value="hourly">Per hour</option><option value="fixed">Fixed per task</option></select></label>
          <label>Price (₹, customer pays)<input type="number" min={10} step={1} required value={f.price_rupees} onChange={set('price_rupees')} style={{ width: 120 }} /></label>
          {f.price_type === 'hourly'
            ? <label>Minimum hours<input type="number" min={1} max={12} value={f.min_hours || 1} onChange={set('min_hours')} style={{ width: 90 }} /></label>
            : <label>About how long (min)<input type="number" min={10} max={720} value={f.duration_minutes || 60} onChange={set('duration_minutes')} style={{ width: 110 }} /></label>}
        </div>
        <label className="row"><input type="checkbox" checked={!!f.needs_badge} onChange={set('needs_badge')} /> Needs care clearance (elders, children, pets)</label>
        <label className="row"><input type="checkbox" checked={!!f.for_business} onChange={set('for_business')} /> For businesses (several helpers, company name and GSTIN)</label>
        <label className="row"><input type="checkbox" checked={!!f.active} onChange={set('active')} /> Shown on the website</label>
        <button disabled={act.busy}>Save</button>
        <Err>{act.error}</Err>
      </form>
    </Modal>
  )
}

export function HelpersTab() {
  const [status, setStatus] = useState('pending')
  const [rows, err, reload] = useLoad(() => get(`/admin/helpers?status=${status}`), [status])
  const [cat] = useLoad(() => get('/admin/service-catalogue'))
  const act = useAction()
  const badgeable = (cat?.services || []).filter((s) => s.needs_badge)
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>{approvalChecks() ? 'Before approving: the selfie check should be done, and check' : 'You can approve any helper now. What isn\'t checked yet is listed above the button. Please still check'} their {payOnline() ? 'ID, PAN and bank account' : 'ID and PAN'} below (approving these also records the ID check). Call the helper if something is unclear. Record each other background check with its date; don't write ID numbers in the notes. Care tasks (elders, children, pets) need a passed ID check and police check, and then your care clearance. When a check runs out, the helper gets no more care tasks until you renew it.</p>
      <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ maxWidth: 300 }}>
        <option value="pending">Waiting for approval</option><option value="kyc">{payOnline() ? 'ID and bank details to check' : 'ID and PAN to check'}</option><option value="photo">Photos to look at</option><option value="approved">Approved</option><option value="paused">Paused</option><option value="rejected">Rejected</option><option value="all">Everyone</option>
      </select>
      {err && <Err>{err}</Err>}
      {rows?.length > 0 && <AskAll rows={rows} reload={reload} />}
      {!rows ? <Loading /> : !rows.length ? <p className="muted">Nobody here.</p> : rows.map((h) => <HelperRow key={h.user_id} h={h} badgeable={badgeable} act={act} reload={reload} />)}
      <Err>{act.error}</Err>
    </div>
  )
}

// What isn't checked yet, in words. While Admin → Features → "Checks before approving a helper" is on, "Approve" waits for it
// (decide_helper in services/booking_service/tasks.py); while it is off, the admin can approve anyway.
function unchecked(h) {
  const papers = payOnline() ? 'ID, PAN and bank account' : 'ID and PAN'
  const out = []
  if (!h.selfie_verified) out.push('Selfie check: the helper takes it in the app under Profile, then you approve it in Admin → Selfie checks.')
  if (h.kyc && h.kyc.status !== 'approved') {
    out.push(h.kyc.status === 'submitted' && !h.kyc.missing.length
      ? `${papers}: press "Check now" above, then "Approve these details".`
      : `${papers}: waiting for the helper to add ${h.kyc.status === 'submitted' ? h.kyc.missing.join(', ') : 'them'}.`)
  }
  return out
}

function HelperRow({ h, badgeable, act, reload }) {
  const [badges, setBadges] = useState(h.badges || [])
  const todo = unchecked(h)
  const wait = approvalChecks() && h.status !== 'approved' && todo.length > 0
  const approve = () => {
    const what = todo.map((x) => x.split(':')[0]).join(', ')
    if (h.status === 'approved' || !what || window.confirm(`Approve ${h.name || 'this helper'}? Not checked yet: ${what}.`)) decide('approved')
  }
  const decide = (st) => act.run(async () => { await post(`/admin/helpers/${h.user_id}/decide`, { status: st, badges }); reload() })
  return (
    <div className="card stack">
      <div className="spread"><b>{h.name || 'Helper'}</b><span className="small muted">Applied {when(h.applied_at)} · {h.status}</span></div>
      <div className="tk-trust">
        <span>{h.selfie_verified ? '✅ Selfie verified' : '⚠️ Selfie not done'}</span>
        <span>📍 {h.city} {h.pincode}</span>{h.regions?.filter((r) => r.pincode !== h.pincode).map((r) => <span key={r.pincode}>Also works in {r.district} {r.pincode}</span>)}{h.college && <span>🎓 {h.college}</span>}
        <span>{h.tasks_done || 0} tasks · ⭐ {h.trust?.rating ?? '–'}</span>{h.no_shows > 0 && <span>⚠️ Didn't come: {h.no_shows}</span>}
      </div>
      {h.registration_missing?.length > 0 && <p className="small warn" style={{ margin: 0 }}>📝 <b>Registration not finished.</b> The helper still has to send: {h.registration_missing.map((x) => ({ papers: payOnline() ? 'ID, PAN and bank account' : 'ID and PAN', police: 'police check details', selfie: 'selfie' }[x])).join(', ')}.{!approvalChecks() && ' You can still approve them.'}</p>}
      <p className="small" style={{ margin: 0 }}>Skills: {(h.skills || []).join(', ').replaceAll('_', ' ') || 'none from our list'}</p>
      {h.other_service && <p className="small warn" style={{ margin: 0 }}>Other service they can do: <b>{h.other_service}</b>. To offer it, add it in Services &amp; prices; then the helper can tick it.{!(h.skills || []).length && ' They picked none of our services, so they get no jobs until then.'}</p>}
      {h.about && <p className="small muted" style={{ margin: 0 }}>{h.about}</p>}
      {h.availability && <div className="small">When they can work: <TimesText a={h.availability} /></div>}
      <PhotoCheck h={h} reload={reload} />
      <KycCheck h={h} reload={reload} />
      <PoliceDetails h={h} reload={reload} />
      <CheckList h={h} reload={reload} />
      <AskOne h={h} reload={reload} />
      {badgeable.length > 0 && (
        <div className="row small">Care clearance:{badgeable.filter((s) => (h.skills || []).includes(s.slug)).map((s) => (
          <label key={s.slug} className="row" style={{ gap: '.25rem' }}><input type="checkbox" checked={badges.includes(s.slug)}
            onChange={(e) => setBadges(e.target.checked ? [...badges, s.slug] : badges.filter((b) => b !== s.slug))} />{s.name}</label>
        ))}</div>
      )}
      {todo.length > 0 && <div id={`todo-${h.user_id}`} className="small warn"><b>{wait ? 'You can approve once this is done:' : h.status === 'approved' ? 'Approved, but not checked yet:' : 'You can approve now. Not checked yet:'}</b><ul style={{ margin: '.25rem 0 0', paddingLeft: '1.2rem' }}>{todo.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      <div className="row">
        <button disabled={act.busy || wait} aria-describedby={todo.length ? `todo-${h.user_id}` : undefined} onClick={approve}>{h.status === 'approved' ? 'Save badges' : 'Approve'}</button>
        {h.status !== 'paused' && h.status !== 'pending' && <button className="ghost" disabled={act.busy} onClick={() => decide('paused')}>Pause</button>}
        {h.status !== 'rejected' && <button className="ghost" disabled={act.busy} onClick={() => decide('rejected')}>Reject</button>}
      </div>
    </div>
  )
}

const CHECK_STATE = { passed: '✅ Passed', failed: '❌ Not passed', pending: '⏳ In progress', out_of_date: '⚠️ Out of date', none: 'Not done' }

function CheckList({ h, reload }) {
  const [edit, setEdit] = useState(null)
  const [warn, setWarn] = useState('')
  const act = useAction()
  const open = (c) => setEdit({ kind: c.kind, status: c.state === 'none' || c.state === 'out_of_date' ? 'passed' : c.state, checked_on: indiaDay(0), valid_until: c.kind === 'police' ? indiaDay(365) : '', note: c.note || '' })
  const save = (e) => {
    e.preventDefault()
    act.run(async () => {
      const r = await put(`/admin/helpers/${h.user_id}/checks/${edit.kind}`, { status: edit.status, checked_on: edit.checked_on || null, valid_until: edit.valid_until || null, note: edit.note })
      setWarn(edit.status === 'failed' && r.upcoming ? `This helper still has ${r.upcoming} coming job${r.upcoming > 1 ? 's' : ''}. Look at them in Helper tasks and tell the customers.` : '')
      setEdit(null); reload()
    })
  }
  return (
    <div>
      <b className="small">Background checks</b>
      {h.checks.map((c) => (
        <div key={c.kind} className="tk-check">
          <span>{c.label}{c.required && <span className="small muted"> · needed for care</span>}<br /><span className="small muted">{CHECK_STATE[c.state]}{c.checked_on ? `, checked ${c.checked_on}` : ''}{c.valid_until ? `, valid until ${c.valid_until}` : ''}{c.note ? ` · ${c.note}` : ''}</span></span>
          <button type="button" className="ghost small" aria-label={`Record ${c.label}`} onClick={() => (edit?.kind === c.kind ? setEdit(null) : open(c))}>{c.state === 'none' ? 'Record' : 'Change'}</button>
          {edit?.kind === c.kind && (
            <form className="tk-check-form stack" onSubmit={save}>
              <div className="row">
                <label>Result<select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}><option value="passed">Passed</option><option value="pending">In progress</option><option value="failed">Not passed</option></select></label>
                <label>Checked on<input type="date" max={indiaDay(0)} value={edit.checked_on} onChange={(e) => setEdit({ ...edit, checked_on: e.target.value })} /></label>
                <label>Valid until<input type="date" min={edit.checked_on} required={c.kind === 'police' && edit.status === 'passed'} value={edit.valid_until} onChange={(e) => setEdit({ ...edit, valid_until: e.target.value })} /></label>
              </div>
              <label>Note for our team (no ID numbers)<input maxLength={300} value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} placeholder="Who checked it and how" /></label>
              <div><button className="small" disabled={act.busy}>Save check</button></div>
              <Err>{act.error}</Err>
            </form>
          )}
        </div>
      ))}
      {warn && <p className="warn small">{warn}</p>}
    </div>
  )
}

export function TasksTab() {
  const [status, setStatus] = useState('live')
  const [rows, err, reload] = useLoad(() => get(`/admin/tasks?status=${status}`), [status])
  const [open, setOpen] = useState(null)
  const act = useAction()
  return (
    <div className="stack">
      <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ maxWidth: 240 }}>
        <option value="live">Live (open to done)</option><option value="attention">Needs attention (late, no answer or a problem)</option><option value="disputed">Problem reported</option><option value="completed">Completed</option>
        <option value="cancelled">Cancelled</option><option value="expired">No helper</option><option value="all">All</option>
      </select>
      {err && <Err>{err}</Err>}
      {!rows ? <Loading /> : !rows.length ? <p className="muted">No tasks.</p> : (
        <table><thead><tr><th>Task</th><th>When</th><th>Customer</th><th>Price</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((t) => (
            <tr key={t.task_id}>
              <td><b>{t.service_name}</b><div className="small muted">{t.kind === 'shift' ? `${t.helpers_needed} helpers · ` : ''}{t.city} {t.pincode}</div></td>
              <td className="small">{when(t.starts_at)}</td>
              <td className="small">{t.customer_name}{t.company_name && <div className="muted">{t.company_name}</div>}</td>
              <td className="small">{rupees(t.amount_paise)}<div className="muted">{t.pay_mode === 'direct' ? 'paid to the helper' : `margin ${rupees(t.fee_paise)} (${t.margin_percent}%)`}</div></td>
              <td><Status s={t.status} />{t.behind && <div className="small warn">{{ no_answer: 'Nobody accepted yet: phone a helper', late: 'Not started on time', overdue: 'Never finished', no_code: 'Finished, happy code missing' }[t.behind]}</div>}</td>
              <td><button className="ghost small" onClick={() => setOpen(t)}>Open</button></td>
            </tr>
          ))}</tbody></table>
      )}
      {open && (
        <Modal title={open.service_name} onClose={() => setOpen(null)}>
          <div className="stack">
            <p style={{ margin: 0 }}>{when(open.starts_at)} · {[open.address, open.area, open.city, open.pincode].filter(Boolean).join(', ')}</p>
            {open.details && <p style={{ margin: 0 }}>{open.details}</p>}
            <p style={{ margin: 0 }}>Customer: {open.customer_name}{open.customer_phone && <> · <a href={`tel:${open.customer_phone}`}>{phoneText(open.customer_phone)}</a></>}{open.customer_score?.ratings > 0 && ` · ⭐ ${open.customer_score.rating} from helpers (${open.customer_score.ratings})`}</p>
            {open.helpers.filter((h) => h.rated_customer).map((h) => <p key={h.helper_id} className="small muted" style={{ margin: 0 }}>{h.name} rated the customer {h.rated_customer} ★{h.rated_customer_note && `: “${h.rated_customer_note}”`}</p>)}
            {open.helpers.filter((h) => h.phone).map((h) => <p key={h.helper_id} style={{ margin: 0 }}>{h.name}: <a href={`tel:${h.phone}`}>{phoneText(h.phone)}</a></p>)}
            {open.asked?.length > 0 && <div><b className="small">Asked, answer by {when(open.respond_by)}</b>{open.asked.map((h) => <p key={h.helper_id} style={{ margin: 0 }}>{h.name}{h.said_no ? ' (not free)' : h.phone && <>: <a href={`tel:${h.phone}`}>{phoneText(h.phone)}</a></>}</p>)}</div>}
            <Alerts list={open.alerts} />
            <VisitFor p={open.visit_for} />
            {open.helpers.map((h) => <Wellbeing key={h.helper_id} w={h.wellbeing} />)}
            <Photos list={open.photos} />
            {open.dispute_reason && <p className="warn" style={{ margin: 0 }}>Problem: {open.dispute_reason}</p>}
            <p style={{ margin: 0 }}>{open.chosen_name && !open.helpers.length && `Asked: ${open.chosen_name}. `}Helpers: {open.helpers.length ? open.helpers.map((h) => `${h.name} (${h.status}${h.finish_note ? `: ${h.finish_note}` : ''})`).join('; ') : 'none yet'}</p>
            <div className="row">
              {['done', 'disputed'].includes(open.status) && <button disabled={act.busy} onClick={() => window.confirm(open.pay_mode === 'direct' ? 'Mark this job as completed?' : 'Pay the helpers without the customer\'s happy code?') && act.run(async () => { await post(`/admin/tasks/${open.task_id}/resolve`, { outcome: 'pay_helpers' }); setOpen(null); reload() })}>{open.pay_mode === 'direct' ? 'Mark as completed' : 'Pay the helpers'}</button>}
              {['assigned', 'in_progress', 'done', 'disputed'].includes(open.status) && <button className="ghost" disabled={act.busy} onClick={() => window.confirm(open.pay_mode === 'direct' ? 'Close this booking as cancelled? No money was collected here, so there is nothing to refund.' : `Refund the full ${rupees(open.amount_paise)} to the customer? The helpers get nothing.`) && act.run(async () => { await post(`/admin/tasks/${open.task_id}/resolve`, { outcome: 'refund_customer' }); setOpen(null); reload() })}>{open.pay_mode === 'direct' ? 'Close as cancelled' : 'Refund the customer'}</button>}
              {open.status === 'open' && <button className="ghost" disabled={act.busy} onClick={() => window.confirm(open.pay_mode === 'direct' ? 'Cancel this booking?' : 'Cancel and refund in full?') && act.run(async () => { await post(`/admin/tasks/${open.task_id}/resolve`, { outcome: 'cancel' }); setOpen(null); reload() })}>{open.pay_mode === 'direct' ? 'Cancel the booking' : 'Cancel and refund'}</button>}
            </div>
            <Err>{act.error}</Err>
          </div>
        </Modal>
      )}
    </div>
  )
}
