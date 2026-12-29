// "Browse helpers": every approved helper, best rated first, with filters. "Book now" opens the booking popup with this
// helper chosen. No price here: it shows once a service and a helper are chosen. A photo shows only when the helper
// agreed and our team looked at it; otherwise the first letter of the name.
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMeta } from '@shared/site/Layout.jsx'
import { get, post, put } from '@shared/api.js'
import { Err, useAction } from '@shared/ui.jsx'
import { Checks } from './Care.jsx'
import { useCatalogue } from './HelperSite.jsx'
import { Icon } from './icons.jsx'

const SHORT = 3   // services named on a card

function HelperCard({ h, service }) {
  const slug = service || (h.services.length === 1 ? h.services[0].slug : null)   // several: they choose in the popup
  const first = h.services.filter((s) => s.slug === service).concat(h.services.filter((s) => s.slug !== service))
  const [all, setAll] = useState(false)
  return (
    <article className="bh-card">
      {h.photo ? <img src={h.photo} alt={h.name} loading="lazy" width="640" height="480" /> : <span className="bh-nophoto" aria-hidden="true"><i>{h.name[0]}</i></span>}
      <div className="bh-in">
        <h2>{h.name}</h2>
        <p className="bh-rate">{h.rating ? <><span aria-hidden="true">★</span> <b>{h.rating}</b> ({h.ratings} rating{h.ratings === 1 ? '' : 's'})</> : <b className="bh-new">New helper</b>}
          {h.tasks_done > 0 && <> · {h.tasks_done} job{h.tasks_done === 1 ? '' : 's'} done</>}</p>
        <p className="bh-svcs">{(all ? first : first.slice(0, SHORT)).map((s) => s.name.replace(/\s*\(.*\)$/, '')).join(', ')}
          {!all && first.length > SHORT && <> <button type="button" onClick={() => setAll(true)}>+{first.length - SHORT} more</button></>}</p>
        {h.about && <p className="bh-about">{h.about}</p>}
        {h.checks.length > 0 && <div className="tk-trust"><Checks list={h.checks} /></div>}
        <div className="bh-foot">
          {h.city && <span>📍 {h.city}</span>}
          <Link to={`/book${slug ? `/${slug}` : ''}?helper=${h.helper_id}`} className="lp-btn lp-btn-sm" aria-label={`Book ${h.name}`}>Book now</Link>
        </div>
      </div>
    </article>
  )
}

export default function BrowseHelpers({ site }) {
  useMeta(`Browse helpers — ${site.brand}`, 'Find a checked helper near you by service, place and rating.')
  const [params, setParams] = useSearchParams()
  const service = params.get('service') || '', city = params.get('city') || '', q = params.get('q') || ''
  const [cat] = useCatalogue()
  const [text, setText] = useState(q)
  const [found, setFound] = useState(null)   // {helpers, total, more, cities, page}
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (change) => setParams((old) => {
    const next = new URLSearchParams(old)
    for (const [k, v] of Object.entries(change)) if (v) next.set(k, v); else next.delete(k)
    return next
  }, { replace: true })
  const load = (page) => get(`/helpers/browse?${new URLSearchParams({ service, city, q, page })}`)

  useEffect(() => {   // search a moment after the typing stops
    if (text.trim() === q) return undefined
    const t = setTimeout(() => set({ q: text.trim() }), 350)
    return () => clearTimeout(t)
  }, [text])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let here = true
    setError('')
    load(1).then((r) => here && setFound({ ...r, page: 1 })).catch((e) => here && setError(e.message))
    return () => { here = false }
  }, [service, city, q])   // eslint-disable-line react-hooks/exhaustive-deps
  const more = async () => {
    setBusy(true)
    try {
      const r = await load(found.page + 1)
      setFound((f) => ({ ...r, page: f.page + 1, helpers: [...f.helpers, ...r.helpers.filter((h) => !f.helpers.some((x) => x.helper_id === h.helper_id))] }))
    } catch (e) { setError(e.message) }
    setBusy(false)
  }
  const kinds = Object.entries(cat?.categories || {}).map(([key, name]) => [name, cat.services.filter((s) => s.category === key && !s.for_business)]).filter(([, list]) => list.length)
  const cities = found?.cities || []
  const filtered = service || city || q
  const clear = () => { setText(''); setParams({}, { replace: true }) }
  return (
    <section className="lp-wrap bh">
      <div className="bh-head">
        <div><h1>Browse Helpers</h1><p>Find the right helper for your needs. Top rated first.</p></div>
        <div className="bh-filters">
          <select aria-label="Service" value={service} onChange={(e) => set({ service: e.target.value })}>
            <option value="">All services</option>
            {kinds.map(([name, list]) => <optgroup key={name} label={name}>{list.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}</optgroup>)}
          </select>
          <select aria-label="Place" value={city} onChange={(e) => set({ city: e.target.value })}>
            <option value="">All locations</option>
            {city && !cities.includes(city) && <option value={city}>{city}</option>}
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input type="search" aria-label="Search helpers" placeholder="Search…" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      </div>
      <Err>{error}</Err>
      {!found && !error && <div className="bh-grid" aria-label="Loading">{[0, 1, 2].map((n) => <span key={n} className="bh-card bh-wait" />)}</div>}
      {found && found.helpers.length > 0 && <>
        <p className="bh-count" role="status">{found.total} helper{found.total === 1 ? '' : 's'}</p>
        <div className="bh-grid">{found.helpers.map((h) => <HelperCard key={h.helper_id} h={h} service={service} />)}</div>
        {found.more && <button type="button" className="hp-more" disabled={busy} onClick={more}>Show more helpers</button>}
      </>}
      {found && !found.helpers.length && (
        <div className="bh-none" role="status">
          <Icon name="user-check" size={40} />
          <h2>{filtered ? 'No helper matches this yet' : 'Our first helpers are joining now'}</h2>
          <p>{filtered ? 'Try another service or place. Or start a booking: it shows at once whether a helper near you is free.' : 'Start a booking with your pincode: it shows at once whether a helper near you is free.'}</p>
          <div className="lp-ctas">
            <Link to={service ? `/book/${service}` : '/book'} className="lp-btn">Book a helper</Link>
            {filtered ? <button type="button" className="lp-btn lp-btn-ghost" onClick={clear}>Show all helpers</button> : <Link to="/become-a-helper" className="lp-btn lp-btn-ghost">Become a helper</Link>}
          </div>
        </div>
      )}
    </section>
  )
}

// ---------------- the photo on this page: the helper's choice, and our team's look at it ----------------

const PHOTO_STATE = {
  none: 'Add a photo of yourself on your Profile page first. Customers like to see who is coming.',
  off: 'Your photo is not on the website. Only people who are signed in can see it.',
  waiting: '⏳ Our team looks at your photo first. Then it shows on the website.',
  shown: '✅ Your photo is on the website. Everyone can see it.',
}

export function PhotoChoice({ state, photo, onDone }) {
  const act = useAction()
  const on = state === 'waiting' || state === 'shown'
  return (
    <div className="card stack">
      <b>Your photo on the Browse helpers page</b>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        {photo && <img src={photo} alt="" className="hm-face" style={{ width: 64, height: 64 }} />}
        <p style={{ margin: 0 }}>{PHOTO_STATE[state]}</p>
      </div>
      {state === 'none' ? <Link to="/profile">Add a photo →</Link> : (
        <label className="tk-shown"><input type="checkbox" role="switch" checked={on} disabled={act.busy}
          onChange={(e) => { const show = e.target.checked; act.run(async () => { await put('/helpers/me/photo', { show }); onDone() }) }} />
          I agree to show my photo to everyone who visits the website</label>
      )}
      <p className="small muted" style={{ margin: 0 }}>The page always shows your first name, city, rating, services and what you write under "About you". Never your surname, phone number or address. You can switch the photo off at any time.</p>
      <Err>{act.error}</Err>
    </div>
  )
}

export function PhotoCheck({ h, reload }) {   // Admin → Helper approvals
  const act = useAction()
  if (h.photo_state !== 'waiting' && h.photo_state !== 'shown') return null
  const say = (show) => act.run(async () => { await post(`/admin/helpers/${h.user_id}/photo`, { show }); reload() })
  return (
    <div className="row small">
      <img src={h.trust.photo} alt={`Photo of ${h.name}`} style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 12 }} />
      <span style={{ flex: 1, minWidth: 180 }}>{h.photo_state === 'waiting' ? 'They agreed to show this photo on the website. Is it a clear, decent photo of this person?' : 'This photo is on the website.'}</span>
      {h.photo_state === 'waiting' ? <button className="small" disabled={act.busy} onClick={() => say(true)}>Show on the website</button>
        : <button className="ghost small" disabled={act.busy} onClick={() => say(false)}>Take it off</button>}
      <Err>{act.error}</Err>
    </div>
  )
}
