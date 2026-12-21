import { StatusDot, usePresence, useLiveProfiles } from '@shared/presence.jsx'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { get, put, qs, getAuth, setAuth } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { rupees } from '@shared/format.js'
import { Avatar, Err, useLoad } from '@shared/ui.jsx'
import { LocationBar, ProfileCard } from '@shared/site/pages.jsx'
import { useMyCity } from '@shared/site/location.js'
import { site } from './site.js'
import '@shared/landing.css'

const RANK = { online: 0, busy: 1, offline: 2 }   // online companions first

const PREFS = [['women', 'Women'], ['men', 'Men'], ['anyone', 'Everyone']]
const GENDER_OF = { women: 'woman', men: 'man' }

// Puts the gender the person prefers first: 9 out of every 10 cards, then 1 of the others.
function rankByPreference(list, prefers) {
  const want = GENDER_OF[prefers]
  if (!want) return list
  const yes = list.filter((p) => p.gender === want)
  const no = list.filter((p) => p.gender !== want)
  const out = []
  while (yes.length || no.length) {
    for (let i = 0; i < 9 && yes.length; i++) out.push(yes.shift())
    if (no.length) out.push(no.shift())
    if (!yes.length) { out.push(...no); break }
  }
  return out
}

export default function Explore() {
  const { user } = useAuth()
  const loc = useMyCity()
  const [cities] = useLoad(() => get('/cities'))
  const [services] = useLoad(() => get('/services'))
  const [filters, setFilters] = useState({ activity: '', max_rupees: '' })
  const [shown, setShown] = useState(24)
  const prefers = user?.prefers
  const set = (k, v) => { setFilters({ ...filters, [k]: v }); setShown(24) }

  // Real companions from the booking service, in the detected city.
  const cityId = cities?.find((c) => c.name === loc.city)?.city_id
  const [real, err] = useLoad(() => (cityId ? get('/companions' + qs({
    city_id: cityId, activity: filters.activity,
    max_rate_paise: filters.max_rupees ? Number(filters.max_rupees) * 100 : '',
  })) : Promise.resolve([])), [cityId, filters.activity, filters.max_rupees])

  useLiveProfiles(site.demoProfiles)
  const statusOf = usePresence((real || []).map((c) => c.user_id))
  const realIds = useMemo(() => new Set((real || []).map((c) => c.user_id)), [real])
  // Sample profiles (demo only): shown in the person's own city so the page is never empty.
  const svcName = services?.find((x) => x.slug === filters.activity)?.name
  const sample = useMemo(() => {
    const people = site.demoProfiles || []
    const here = loc.city
    const list = people
      .filter((p) => (!svcName || p.activities.includes(svcName)) && (!filters.max_rupees || p.rate <= Number(filters.max_rupees)))
      .filter((p) => !realIds.has(p.uid))   // already shown under "Bookable now"
      .map((p) => (here ? { ...p, city: here } : p))
      .sort((a, b) => (b.online - a.online) || b.rating - a.rating)
    return rankByPreference(list, prefers)
  }, [loc.city, prefers, svcName, filters.max_rupees, realIds])

  const savePref = async (v) => {
    const u = await put('/auth/me/prefers', { prefers: v })
    const a = getAuth()
    if (a) setAuth({ ...a, user: { ...a.user, ...u } })
    setShown(24)
  }

  const groups = services ? [...new Set(services.map((s) => s.group))] : []
  const svc = services?.find((s) => s.slug === filters.activity)

  return (
    <div className="ex">
      <div className="ex-head">
        <h1>Find a companion</h1>
      </div>
      <LocationBar site={site} loc={loc} />

      {!prefers ? (
        <div className="ex-ask">
          <p>Who would you like to spend time with?</p>
          <div className="ex-pref">{PREFS.map(([v, l]) => <button key={v} className="lp-fchip" onClick={() => savePref(v)}>{l}</button>)}</div>
        </div>
      ) : (
        <div className="ex-pref">
          <b>Show me first:</b>
          {PREFS.map(([v, l]) => <button key={v} className={prefers === v ? 'lp-fchip on' : 'lp-fchip'} onClick={() => savePref(v)}>{l}</button>)}
        </div>
      )}

      <div className="card row">
        <label>Service
          <select value={filters.activity} onChange={(e) => set('activity', e.target.value)}>
            <option value="">Any</option>
            {groups.map((g) => (
              <optgroup key={g} label={g}>
                {services.filter((x) => x.group === g).map((x) => <option key={x.slug} value={x.slug}>{x.name}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label>Max ₹ an hour<input type="number" min={100} step={100} value={filters.max_rupees} onChange={(e) => set('max_rupees', e.target.value)} style={{ width: 120 }} /></label>
      </div>
      {svc?.note && <p className="small warn">{svc.note}</p>}
      <Err>{err}</Err>

      {real?.length > 0 && (
        <>
          <h2>Bookable now</h2>
          <div className="grid">
            {[...real].sort((a, b) => RANK[statusOf(a.user_id)] - RANK[statusOf(b.user_id)]).map((c) => (
              <Link key={c.user_id} to={`/c/${c.user_id}`} className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
                {c.cover_photo ? <img src={c.cover_photo} alt={c.display_name} style={{ width: '100%', aspectRatio: '3/4', objectFit: 'cover', borderRadius: 10 }} />
                  : <Avatar name={c.display_name} size={80} />}
                <div className="spread" style={{ marginTop: '.5rem' }}>
                  <b>{c.display_name} {c.is_verified && <span title="Verified">✓</span>}</b>
                  <span>{rupees(c.hourly_rate_paise)}/hr</span>
                </div>
                <StatusDot status={statusOf(c.user_id)} label />
              </Link>
            ))}
          </div>
        </>
      )}

      <p className="muted" style={{ margin: '1rem 0' }}>{sample.length} companions{loc.city ? ` near ${loc.city}` : ''}</p>
      <div className="lp-pgrid">
        {sample.slice(0, shown).map((p) => <ProfileCard key={p.id} p={p} to={p.uid ? `/c/${p.uid}` : `/discover/${p.id}`} note={loc.city ? 'near you' : null} />)}
      </div>
      {shown < sample.length && <div className="lp-center"><button className="lp-btn lp-btn-ghost" onClick={() => setShown(shown + 24)}>Show more</button></div>}
      <p className="small muted" style={{ marginTop: '1.5rem' }}>Sample profiles shown for preview. Every booking is for platonic company in a public place.</p>
    </div>
  )
}
