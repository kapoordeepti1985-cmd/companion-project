// Care for elders: family sharing, regular visits, and the parts of a visit both sides see (photos, how the person
// was, background checks, SOS).
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { del, get, post, upload } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { brandSettings } from '@shared/brand.js'
import { rupees, when } from '@shared/format.js'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import { SERVICE_ICONS } from './icons.jsx'
import { CallLink, Status } from './Customer.jsx'
import { Thanks } from './Thanks.jsx'
import './helpers.css'

export const partOn = (key) => (brandSettings().features || {})[key] === true
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// ---------------- parts of a visit ----------------

export function Checks({ list }) {
  if (!list?.length) return null
  return list.map((c) => <span key={c.kind}>🪪 {c.label} passed {new Date(c.checked_on).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</span>)
}

const MOOD = { good: '😊 In good spirits', okay: '🙂 Okay', low: '😟 Seemed low' }
const MEAL = { yes: '🍽️ Ate a meal', no: "🍽️ Didn't eat", not_sure: '🍽️ Meal: not sure' }
const MEDS = { yes: '💊 Took the medicines due', no: "💊 Didn't take the medicines due", not_sure: '💊 Medicines: not sure' }

export function Wellbeing({ w }) {
  if (!w) return null
  return (
    <div className="stack" style={{ gap: '.4rem' }}>
      <div className="tk-trust">{[MOOD[w.mood], MEAL[w.meal], MEDS[w.medicines]].filter(Boolean).map((x) => <span key={x}>{x}</span>)}</div>
      {w.concern && <p className="tk-concern"><b>Please note:</b> {w.concern}</p>}
      <p className="small muted" style={{ margin: 0 }}>What the helper noticed, not a medical check.</p>
    </div>
  )
}

export function WellbeingForm({ name, value, onChange }) {
  const pick = (k, label, options) => (
    <label>{label}<select value={value[k] || ''} onChange={(e) => onChange({ ...value, [k]: e.target.value })}>
      <option value="">Skip</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
  )
  const yn = [['yes', 'Yes'], ['no', 'No'], ['not_sure', 'Not sure']]
  return (
    <fieldset className="tk-pick">
      <legend>How was {name}?</legend>
      <div className="hm-two">
        {pick('mood', 'Mood', [['good', 'In good spirits'], ['okay', 'Okay'], ['low', 'Seemed low']])}
        {pick('meal', 'Ate a meal?', yn)}
        {pick('medicines', 'Took the medicines due?', yn)}
      </div>
      <label>Anything the family should know today? (optional)<textarea rows={2} maxLength={500} value={value.concern || ''} onChange={(e) => onChange({ ...value, concern: e.target.value })} placeholder="A fall, pain, confusion, an empty medicine strip…" /></label>
      <p className="small muted" style={{ margin: 0 }}>Write what you saw. Don't give medicines or medical advice.</p>
    </fieldset>
  )
}

export function Photos({ list, onRemove }) {
  if (!list?.length) return null
  return (
    <div className="tk-photos">
      {list.map((p, i) => (
        <figure key={p.photo_id}>
          <a href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`Visit photo ${i + 1}`} loading="lazy" /></a>
          {onRemove && <button type="button" className="tk-link small" onClick={() => window.confirm('Delete this photo? It cannot be brought back.') && onRemove(p)}>Delete</button>}
        </figure>
      ))}
    </div>
  )
}

// phone photos are often larger than the server takes: make them smaller first
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
    const blob = await new Promise((res) => { c.toBlob(res, 'image/jpeg', 0.85) })
    return blob ? new File([blob], 'visit.jpg', { type: 'image/jpeg' }) : file
  } catch { return file }
}

export function PhotoUpload({ taskId, photos, onDone }) {
  const act = useAction()
  const add = (e) => {
    const files = [...e.target.files]
    e.target.value = ''
    act.run(async () => {
      try { for (const f of files) await upload(`/tasks/${taskId}/photos`, { file: await shrink(f) }) } finally { onDone() }
    })
  }
  return (
    <div className="stack">
      <b>Photos for the family</b>
      <p className="small muted" style={{ margin: 0 }}>The customer asked for photos. Ask the person before you take one, and never take photos of papers, medicines with a name on them, or while they are dressing or washing.</p>
      <Photos list={photos} onRemove={(p) => act.run(async () => { await del(`/tasks/${taskId}/photos/${p.photo_id}`); onDone() })} />
      {photos.length < 8 && <label className="tk-file">{act.busy ? 'Sending…' : '📷 Add photos'}<input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={act.busy} onChange={add} /></label>}
      <Err>{act.error}</Err>
    </div>
  )
}

const WHO = { customer: 'the customer', helper: 'the helper', family: 'a family member' }

export function Alerts({ list }) {
  if (!list?.length) return null
  return <div className="card tk-alert" role="alert"><b>SOS pressed</b> by {WHO[list.at(-1).who]}, {when(list.at(-1).at)}. Call them now. If anyone is in danger, call <a href="tel:112">112</a>.</div>
}

export function SosButton({ taskId, onSent }) {
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState(false)
  const act = useAction()
  const send = () => act.run(async () => {
    const pos = await new Promise((res) => { if (navigator.geolocation) navigator.geolocation.getCurrentPosition((p) => res(p.coords), () => res(null), { timeout: 5000 }); else res(null) })
    await post(`/tasks/${taskId}/sos`, { lat: pos?.latitude ?? null, lon: pos?.longitude ?? null })
    setSent(true); onSent?.()
  })
  return (
    <>
      <button type="button" className="sos" onClick={() => { setSent(false); setOpen(true) }}>SOS</button>
      {open && (
        <Modal title="Is someone in danger?" onClose={() => setOpen(false)}>
          <div className="stack">
            <p style={{ margin: 0 }}><b>Call 112 first.</b> We can't send an ambulance or the police.</p>
            <div className="row"><a href="tel:112" className="tk-sos-call">Call 112</a><a href="tel:108" className="tk-sos-call">Ambulance 108</a></div>
            {sent ? <p className="ok" style={{ margin: 0 }}><b>Alert sent</b> in the app and by email to everyone on this visit and our team. Keep calling until someone answers.</p>
              : <button className="ghost" disabled={act.busy} onClick={send}>{act.busy ? 'Sending…' : 'Then alert everyone on this visit'}</button>}
            <Err>{act.error}</Err>
          </div>
        </Modal>
      )}
    </>
  )
}

// ---------------- family ----------------

function Visit({ v, onChange }) {
  return (
    <div className="card stack">
      <div className="spread"><b>{SERVICE_ICONS[v.service_slug]} {v.service_name}</b>{v.status === 'done' ? <span className="tk-status completed">Finished</span> : <Status s={v.status} />}</div>
      <p className="small muted" style={{ margin: 0 }}>{when(v.starts_at)}{v.hours ? ` · ${v.hours} h` : ''}{v.regular ? ' · regular visit' : ''}</p>
      <Alerts list={v.alerts} />
      {v.helpers.map((h) => (
        <div key={h.helper_id} className="stack">
          <div className="tk-trust"><span><b>{h.name}</b></span><span>⭐ {h.rating ?? 'New'}</span><Checks list={h.checks} /></div>
          {h.started_at && <p className="small" style={{ margin: 0 }}>Started {when(h.started_at)}{h.finished_at ? `, finished ${when(h.finished_at)}` : ''}</p>}
          {h.finish_note && <p style={{ margin: 0 }}><b>Report:</b> {h.finish_note}</p>}
          <Wellbeing w={h.wellbeing} />
          {h.phone && <CallLink name={h.name} phone={h.phone} />}
        </div>
      ))}
      <Photos list={v.photos} />
      {['assigned', 'in_progress'].includes(v.status) && <div><SosButton taskId={v.task_id} onSent={onChange} /></div>}
    </div>
  )
}

function Share({ p, reload }) {
  const [link, setLink] = useState('')
  const act = useAction()
  const make = () => act.run(async () => { const r = await post(`/tasks/people/${p.person_id}/invite`); setLink(`${window.location.origin}/family/join/${r.code}`) })
  const text = `Follow the visits to ${p.name} with me: ${link}`
  return (
    <div className="card stack">
      <b>Family who can follow {p.name}'s visits</b>
      {p.members.map((m) => (
        <div key={m.member_id} className="spread"><span>{m.name}</span>
          <button className="ghost small" disabled={act.busy} onClick={() => window.confirm(`Stop sharing with ${m.name}?`) && act.run(async () => { await del(`/tasks/people/${p.person_id}/members/${m.member_id}`); reload() })}>Remove</button></div>
      ))}
      <p className="small muted" style={{ margin: 0 }}>They see the visits, reports and photos, and can press SOS. They don't see prices, and they can't book or cancel.</p>
      {link ? (
        <div className="stack">
          <input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
          <div className="row"><a className="tk-sos-call tk-share" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Send on WhatsApp</a>
            <button className="ghost" onClick={() => navigator.clipboard?.writeText(link)}>Copy link</button></div>
          <p className="small muted" style={{ margin: 0 }}>The link lets one person in and works for 7 days. Make a new one for each person.</p>
        </div>
      ) : <div><button className="ghost" disabled={act.busy} onClick={make}>Invite a family member</button></div>}
      <Err>{act.error}</Err>
    </div>
  )
}

export function FamilyPage() {
  const [rows, err, reload] = useLoad(() => get('/tasks/family'))
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <h1 style={{ margin: 0 }}>My family</h1>
      {!rows.length && <p className="muted">When you book a visit for a parent or someone else, their visits and reports show here, and you can share them with your family. <Link to="/">Book a visit →</Link></p>}
      {rows.map((p) => (
        <section key={p.person_id} className="stack">
          <div className="tk-head"><h2 style={{ margin: 0 }}>{p.name}{p.relation && <span className="muted"> ({p.relation})</span>}</h2>
            {p.role === 'owner' ? <Link to="/book/elder_company"><button>Book a visit</button></Link>
              : <span className="small muted">Shared by {p.owner_name} · <button className="tk-link" onClick={() => window.confirm(`Stop following ${p.name}'s visits?`) && act.run(async () => { await del(`/tasks/family/${p.owner_id}/${p.person_id}`); reload() })}>Stop following</button></span>}</div>
          <b>Coming visits</b>
          {p.coming.length ? p.coming.map((v) => <Visit key={v.task_id} v={v} onChange={reload} />) : <p className="muted" style={{ margin: 0 }}>None booked.</p>}
          {p.past.length > 0 && <b>Past visits</b>}
          {p.past.map((v) => <Visit key={v.task_id} v={v} onChange={reload} />)}
          {p.role === 'owner' && <Share p={p} reload={reload} />}
        </section>
      ))}
      <Err>{act.error}</Err>
    </div>
  )
}

export function JoinFamily() {
  const { code } = useParams()
  const nav = useNavigate()
  const [d, err] = useLoad(() => get(`/tasks/invites/${code}`), [code])
  const act = useAction()
  if (err) return <div className="card stack"><b>This invite can't be opened</b><Err>{err}</Err></div>
  if (!d) return <Loading />
  if (d.mine) return <div className="card stack"><b>This is your own invite.</b><p style={{ margin: 0 }}>Send the link to someone in your family.</p></div>
  return (
    <div className="card stack" style={{ maxWidth: 560 }}>
      <h1 style={{ margin: 0 }}>Follow {d.person}'s visits</h1>
      <p style={{ margin: 0 }}>{d.from} invited you to see who visits {d.person}, when, and the report and photos after each visit.</p>
      <div><button disabled={act.busy} onClick={() => act.run(async () => { await post(`/tasks/invites/${code}`); nav('/family') })}>Accept</button></div>
      <Err>{act.error}</Err>
    </div>
  )
}

// ---------------- regular visits ----------------

const PLAN_STATUS = { asked: 'Waiting for the helper', active: 'Running', paused: 'Paused', declined: 'Not accepted', ended: 'Ended' }

export function RegularVisits() {
  const { user } = useAuth()
  const helper = user.role === 'companion'
  const sent = useSearchParams()[0].has('sent')   // just booked (BookForm.jsx)
  const [rows, err, reload] = useLoad(() => get('/tasks/plans'))
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  const go = (p, what, ask) => (!ask || window.confirm(ask)) && act.run(async () => { try { await post(`/tasks/plans/${p.plan_id}/${what}`) } finally { reload() } })
  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      {sent && <Thanks title="Thank you for your booking!"><p>Your request is sent. The visits are confirmed as soon as the helper accepts.</p><p className="thanks-mail">We will send the answer to your email, {user.email}.</p></Thanks>}
      <h1 style={{ margin: 0 }}>Regular visits</h1>
      {!rows.length && <p className="muted">{helper ? 'When a customer asks you to come every week, the request shows here.' : <>The same helper on the same days every week. Choose a service, then "Every week". <Link to="/">See services →</Link></>}</p>}
      {rows.map((p) => (
        <div key={p.plan_id} className="card stack">
          <div className="spread"><b>{SERVICE_ICONS[p.service_slug]} {p.service_name}</b><span className={`tk-status ${p.status === 'active' ? 'completed' : ['ended', 'declined'].includes(p.status) ? 'cancelled' : ''}`}>{helper && p.status === 'asked' ? 'Asked for you' : PLAN_STATUS[p.status]}</span></div>
          <p style={{ margin: 0 }}>Every {p.weekdays.map((d) => DAYS[d]).join(', ')} at {p.start}{p.hours ? ` for ${p.hours} h` : ''} · {rupees(p.visit_paise)} a visit</p>
          <p className="small muted" style={{ margin: 0 }}>{helper ? `For ${p.customer_name}` : `${p.helper_name}${p.person_name ? `, visiting ${p.person_name}` : ''}`} · {[p.area, p.city, p.pincode].filter(Boolean).join(', ')}{p.status === 'asked' ? ` · from ${p.starts_on} · answer by ${when(p.respond_by)}` : ''}</p>
          {p.details && <p style={{ margin: 0 }}>{p.details}</p>}
          {p.next.length > 0 && <p className="small" style={{ margin: 0 }}>Next: {p.next.map((n, i) => <span key={n.task_id}>{i > 0 && ', '}<Link to={`/${helper ? 'my-jobs' : 'my-tasks'}/${n.task_id}`}>{when(n.starts_at, { dateStyle: undefined, timeStyle: undefined, weekday: 'short', day: 'numeric', month: 'short' })}</Link></span>)}</p>}
          <div className="row">
            {helper && p.status === 'asked' && <><button disabled={act.busy} onClick={() => go(p, 'accept')}>Accept</button><button className="ghost" disabled={act.busy} onClick={() => go(p, 'decline', 'Decline these regular visits?')}>Decline</button></>}
            {!helper && p.status === 'active' && <button className="ghost" disabled={act.busy} onClick={() => go(p, 'pause', 'Pause the visits? The coming visits are cancelled until you start them again.')}>Pause</button>}
            {!helper && p.status === 'paused' && <button disabled={act.busy} onClick={() => go(p, 'resume')}>Start again</button>}
            {(['active', 'paused'].includes(p.status) || (!helper && p.status === 'asked')) && <button className="ghost" disabled={act.busy} onClick={() => go(p, 'end', 'End these regular visits? The coming visits are cancelled.')}>End</button>}
          </div>
        </div>
      ))}
      {rows.length > 0 && <p className="small muted" style={{ margin: 0 }}>{helper ? 'The customer pays you after each visit. If you can\'t make one visit, open it and choose "I can\'t make it".' : 'You pay the helper after each visit. The visits of the next two weeks are in My bookings; to skip one, open it and cancel it.'}</p>}
      <Err>{act.error}</Err>
    </div>
  )
}

// shown on the helper's job board
export function PlanRequests() {
  const [rows] = useLoad(() => (partOn('visit_plans') ? get('/tasks/plans') : Promise.resolve([])))
  const n = (rows || []).filter((p) => p.status === 'asked').length
  return n ? <Link to="/regular-visits" className="card tk-card"><b>🔁 {n === 1 ? 'A customer wants' : `${n} customers want`} you every week.</b> <span className="muted">See and answer →</span></Link> : null
}
