import { AvailabilityChips, SaveButton } from './Saved.jsx'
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

// Strictly filters profiles by the user's "Interested in" preference.
function filterByPreference(list, prefers) {
  const want = GENDER_OF[prefers]
  if (!want) return list
  return list.filter((p) => p.gender === want)
}

export default function Explore() {
  const { user } = useAuth()
  const loc = useMyCity()
  const [cities] = useLoad(() => get('/cities'))
  const [services] = useLoad(() => get('/services'))
  const [filters, setFilters] = useState({ activity: '' })
  const [shown, setShown] = useState(24)
  // Local browse filter initialized from the saved profile preference.
  // Changing it here only filters this session — it does NOT overwrite the DB profile.
  const [activePref, setActivePref] = useState('')
  const prefers = activePref || user?.prefers || ''
  const set = (k, v) => { setFilters({ ...filters, [k]: v }); setShown(24) }

  // Real companions from the booking service, in the detected city.
  const cityId = cities?.find((c) => c.name === loc.city)?.city_id
  const [real, err] = useLoad(() => (cityId ? get('/companions' + qs({
    city_id: cityId, activity: filters.activity,   // no price filter: prices are shown on the profile, not the cards
  })) : Promise.resolve([])), [cityId, filters.activity])

  const [clicksData] = useLoad(() => get('/site/profile-clicks?app=companion').catch(() => ({})))
  const [aiMeta] = useLoad(() => get('/ai/personas').catch(() => ({})))
  const hideAiProfiles = Boolean(aiMeta?.hide_ai_profiles)
  const viewCount = (key) => Number((clicksData || {})[key] || 0)
  const joinedTs = (item) => {
    const raw = item?.created_at || item?.joined_at || item?.joined || ''
    const ts = Date.parse(raw)
    return Number.isNaN(ts) ? 0 : ts
  }

  const filteredReal = useMemo(() => {
    const list = real || []
    const want = GENDER_OF[prefers]
    const out = want ? list.filter((c) => !c.gender || c.gender === want) : [...list]
    // Sort: 1. Location (in user's city), 2. Views (highest first), 3. Newly joined
    return out.sort((a, b) => {
      const la = a.city && loc.city && a.city === loc.city ? 1 : 0
      const lb = b.city && loc.city && b.city === loc.city ? 1 : 0
      if (lb !== la) return lb - la
      const va = viewCount(a.user_id)
      const vb = viewCount(b.user_id)
      if (vb !== va) return vb - va
      return joinedTs(b) - joinedTs(a) || String(b.user_id).localeCompare(String(a.user_id))
    })
  }, [real, prefers, loc.city, clicksData]) // eslint-disable-line react-hooks/exhaustive-deps

  useLiveProfiles(site.demoProfiles)
  const statusOf = usePresence(filteredReal.map((c) => c.user_id))
  const realIds = useMemo(() => new Set((real || []).map((c) => c.user_id)), [real])
  // Sample profiles (demo only): shown in the person's own city so the page is never empty.
  const svcName = services?.find((x) => x.slug === filters.activity)?.name
  const sample = useMemo(() => {
    const people = site.demoProfiles || []
    const here = loc.city
    const list = people
      .filter((p) => (!svcName || p.activities.includes(svcName)))
      .filter((p) => !realIds.has(p.uid))   // already shown under "Bookable now"
      .map((p) => ({ ...p, originalCity: p.city, city: here || p.city }))
    const filtered = filterByPreference(list, prefers)
    // Sort: 1. Location (original city matches user's city), 2. Views (highest first), 3. Newly joined
    return filtered.sort((a, b) => {
      const la = here && a.originalCity === here ? 1 : 0
      const lb = here && b.originalCity === here ? 1 : 0
      if (lb !== la) return lb - la
      const va = viewCount(a.uid || a.id)
      const vb = viewCount(b.uid || b.id)
      if (vb !== va) return vb - va
      return joinedTs(b) - joinedTs(a) || String(b.id).localeCompare(String(a.id))
    })
  }, [loc.city, prefers, svcName, realIds, clicksData]) // eslint-disable-line react-hooks/exhaustive-deps

  const pickPref = (v) => {
    setActivePref(v)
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

      <div className="ex-pref">
        <b>Interested in:</b>
        {PREFS.map(([v, l]) => (
          <button key={v} type="button" className={prefers === v ? 'lp-fchip on' : 'lp-fchip'} onClick={() => pickPref(v)}>{l}</button>
        ))}
        {activePref && user?.prefers && activePref !== user.prefers && (
          <button type="button" className="ghost small" onClick={() => pickPref('')}>Reset to profile</button>
        )}
      </div>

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
      </div>
      {svc?.note && <p className="small warn">{svc.note}</p>}
      <Err>{err}</Err>

      {filteredReal.length > 0 && (
        <>
          <h2>Bookable now</h2>
          <div className="grid">
            {filteredReal.map((c) => {
              const cityName = c.city || cities?.find((x) => x.city_id === c.city_id)?.name || loc.city
              return (
                <Link key={c.user_id} to={`/c/${c.user_id}`} className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
                  <div className="fav-photo">
                    {c.cover_photo ? <img src={c.cover_photo} alt={c.display_name} style={{ width: '100%', aspectRatio: '3/4', objectFit: 'cover', borderRadius: 10 }} />
                      : <Avatar name={c.display_name} size={80} />}
                    {user?.role === 'seeker' && <SaveButton id={c.user_id} name={c.display_name} small />}
                  </div>
                  <div className="spread" style={{ marginTop: '.5rem' }}>
                    <b>{c.display_name} {c.is_verified && <span title="Verified">✓</span>}</b>
                  </div>
                  <div className="spread" style={{ marginTop: '.2rem' }}>
                    <span className="small muted">{cityName ? `📍 ${cityName}` : ''}</span>
                    <span className="small muted">👁 {viewCount(c.user_id)}</span>
                  </div>
                  <AvailabilityChips c={c} />
                  <div className="spread" style={{ marginTop: '.2rem' }}>
                    <StatusDot status={statusOf(c.user_id)} label />
                  </div>
                </Link>
              )
            })}
          </div>
        </>
      )}

      {!hideAiProfiles && (
        <>
          <p className="muted" style={{ margin: '1rem 0' }}>{sample.length} companions{loc.city ? ` near ${loc.city}` : ''}</p>
          <div className="lp-pgrid">
            {sample.slice(0, shown).map((p) => <ProfileCard key={p.id} p={p} to={p.uid ? `/c/${p.uid}` : `/discover/${p.id}`} note={loc.city ? 'near you' : null} badge={p.uid ? null : 'AI Preview'} views={viewCount(p.uid || p.id)}
              action={p.uid && user?.role === 'seeker' ? <SaveButton id={p.uid} name={p.name} small /> : null} />)}
          </div>
          {shown < sample.length && <div className="lp-center"><button className="lp-btn lp-btn-ghost" onClick={() => setShown(shown + 24)}>Show more</button></div>}
          <p className="small muted" style={{ marginTop: '1.5rem' }}>AI Preview profiles let you try chatting instantly. Every real booking is for platonic company in a public place.</p>
        </>
      )}
    </div>
  )
}
