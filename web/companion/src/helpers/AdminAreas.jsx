// Admin → Helpers by area: where the helpers are, and opening booking for customers in the areas you choose.
// Until then the whole website invites helpers and nobody can book (services/booking_service/launch.py).
import { useState } from 'react'
import { get, put } from '@shared/api.js'
import { Err, Loading, useAction, useLoad } from '@shared/ui.jsx'
import './helpers.css'

const id = (d) => `${d.state}|${d.district}`
const OPEN = { all: '🟢 Open', part: '🟡 Partly open', none: 'Closed' }

export function AreasTab() {
  const [d, err, , setD] = useLoad(() => get('/admin/service-area/districts'))
  const [picked, setPicked] = useState(null)   // null: as saved
  const [done, setDone] = useState('')
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!d) return <Loading />
  const on = picked || (d.everywhere ? [] : d.districts.filter((r) => r.open === 'all' && r.ready).map(id))
  const toggle = (r) => { setDone(''); setPicked(on.includes(id(r)) ? on.filter((x) => x !== id(r)) : [...on, id(r)]) }
  const chosen = d.districts.filter((r) => on.includes(id(r)))
  const names = chosen.map((r) => r.district).join(', ')
  const save = (open) => {
    if (!window.confirm(open ? `Open booking for customers in ${names}, and nowhere else? The customer website comes back for everyone.${d.unchecked ? ` ${d.unchecked} approved helper(s) aren't checked yet.` : ''}`
      : 'Close booking everywhere and hire helpers again? Bookings already made go on as normal.')) return
    act.run(async () => {
      setD(await put('/admin/service-area/launch', { open, districts: open ? chosen.map((r) => ({ state: r.state, district: r.district })) : [] }))
      setPicked(null)
      setDone(open ? `Booking is open in ${names}. The website changes within a minute.` : 'The website invites helpers again within a minute, and nobody can book.')
    })
  }
  const total = (k) => d.districts.reduce((n, r) => n + r[k], 0)
  return (
    <div className="stack">
      <div className="card stack">
        <b>{d.hiring ? 'Now: hiring helpers' : 'Now: open for customers'}</b>
        <p style={{ margin: 0 }}>{d.hiring ? 'Every page of the website invites helpers. Nobody can book.' : d.everywhere ? 'Customers can book everywhere in India, also where you have no helpers. Tick areas below to book only there.' : 'Customers can book in the open areas below. Elsewhere they can ask to be told when you come. Helpers can join everywhere.'}</p>
        {d.hiring && <p className="small muted" style={{ margin: 0 }}>When an area has enough helpers, tick it and open booking there. A good start is at least 3 helpers for each service you want to offer.</p>}
        {d.unchecked > 0 && <p className="warn" style={{ margin: 0 }}>{d.unchecked === 1 ? '1 approved helper hasn\'t' : `${d.unchecked} approved helpers haven't`} finished the selfie, ID and PAN checks. The customer website says that every helper is checked, so finish these first: Admin → Helper approvals → Approved.</p>}
        {!d.hiring && <div><button className="ghost" disabled={act.busy} onClick={() => save(false)}>Close booking and only hire helpers</button></div>}
      </div>
      {done && <p className="ok" role="status" style={{ margin: 0 }}>{done}</p>}
      <div className="card tk-cat">
        <b>Helpers by area</b>
        <p className="small muted">A helper counts in every region they chose. "Can work now" leaves out approved helpers who offer only care work and have no care clearance yet.</p>
        {!d.districts.length ? <p className="muted">No helpers yet. An area shows here as soon as someone there sends their helper profile.</p> : (
          <table className="ar-table"><thead><tr><th>Open booking</th><th>Area</th><th>Can work now</th><th>Waiting for approval</th><th>Customers asking</th><th>Helpers for each service</th></tr></thead>
            <tbody>{d.districts.map((r) => (
              <tr key={id(r)}>
                <td><label className="row" style={{ gap: '.4rem' }}><input type="checkbox" aria-label={`Open booking in ${r.district}`} checked={on.includes(id(r))} disabled={act.busy || !r.ready} onChange={() => toggle(r)} />{!d.hiring && <span className="small">{OPEN[r.open]}</span>}</label></td>
                <td><b>{r.district}</b><div className="small muted">{r.state}</div>{r.pincodes.length > 0 && <div className="small muted">{r.pincodes.map((p) => `${p.pincode}${p.helpers > 1 ? ` (${p.helpers})` : ''}`).join(', ')}</div>}</td>
                <td data-l="Can work now"><b>{r.ready}</b>{r.approved > r.ready && <span className="small muted"> of {r.approved} approved</span>}</td>
                <td data-l="Waiting for approval">{r.waiting}</td><td data-l="Customers asking">{r.people}</td>
                <td className="small">{r.services.length ? r.services.map((s) => <span key={s.slug} className={s.helpers >= 3 ? 'ar-svc enough' : 'ar-svc'}>{s.name} <b>{s.helpers}</b></span>) : <span className="muted">none yet</span>}</td>
              </tr>
            ))}</tbody></table>
        )}
        {d.districts.length > 0 && !total('ready') && <p className="small muted">You can tick an area once it has an approved helper. Approve helpers in Helper approvals.</p>}
      </div>
      {chosen.length > 0 && (d.hiring || picked) && (
        <div className="card tk-save"><b>{names}</b><button disabled={act.busy} onClick={() => save(true)}>Open booking here</button>{picked && <button className="ghost" disabled={act.busy} onClick={() => setPicked(null)}>Undo</button>}</div>
      )}
      <Err>{act.error}</Err>
    </div>
  )
}
