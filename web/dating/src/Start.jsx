import { useEffect, useRef, useState } from 'react'
import { get, put } from '@shared/api.js'
import { Chips, Err, Loading, useAction, useLoad } from '@shared/ui.jsx'
import { GENDERS } from './Settings.jsx'

const GOALS = [{ slug: 'long_term', name: 'Long-term partner' }, { slug: 'short_term', name: 'Something casual' }, { slug: 'friends', name: 'New friends' }, { slug: 'figuring_out', name: 'Not sure yet' }]
const MOST = 3   // activities, same as services/profile_service/main.py

// Once, before the first Discover: who they want to meet and what they like, so the best fits come first.
// The location is asked by the browser at the same time (needPlace); after a "no" they pick a city.
// We keep only the area (about 1 km), never the exact place.
export default function Start({ needPlace, onDone }) {
  const [data, err] = useLoad(() => Promise.all([get('/discovery/prefs'), get('/profiles/me'), get('/activities?app_name=dating'), get('/cities')]))
  const [form, setForm] = useState(null)
  const [place, setPlace] = useState(null)
  const [asking, setAsking] = useState(needPlace && !!navigator.geolocation)
  const act = useAction()
  const started = useRef(false)

  const find = () => {
    if (!navigator.geolocation) return
    setAsking(true)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { setPlace({ lat: +coords.latitude.toFixed(2), lon: +coords.longitude.toFixed(2) }); setAsking(false) },
      () => setAsking(false), { timeout: 10000, maximumAge: 600000 })
  }
  useEffect(() => { if (needPlace && !started.current) { started.current = true; find() } }, [])   // eslint-disable-line

  if (err) return <Err>{err}</Err>
  if (!data) return <Loading />
  const [prefs, me, activities, cities] = data
  const f = form || { genders: [...(prefs.genders || [])], goal: me.relationship_goal || '', acts: me.activity_slugs || [] }
  const set = (k, v) => setForm({ ...f, [k]: v })
  const ready = !needPlace || place
  const save = (e) => {
    e.preventDefault()
    act.run(async () => {
      await put('/profiles/me', { ...place, relationship_goal: f.goal || null, activity_slugs: f.acts })
      await put('/discovery/prefs', { ...prefs, genders: f.genders })
      onDone()
    })
  }

  return (
    <form className="card stack" onSubmit={save}>
      <h2 style={{ margin: 0 }}>What are you interested in?</h2>
      <p className="muted" style={{ margin: 0 }}>People who fit your answers come first. You can change them later in Settings and Profile.</p>
      <div><b>I want to meet</b> <span className="muted small">(none picked means everyone)</span><Chips options={GENDERS} value={f.genders} onChange={(v) => set('genders', v)} /></div>
      <div><b>I am looking for</b><Chips options={GOALS} value={f.goal ? [f.goal] : []} onChange={(v) => set('goal', v.find((x) => x !== f.goal) || '')} /></div>
      <div><b>I would like to do</b> <span className="muted small">(up to {MOST})</span><Chips options={activities} value={f.acts} onChange={(v) => v.length <= MOST && set('acts', v)} /></div>
      {needPlace && (
        <div className="stack">
          <label>{asking ? 'Finding your location. Press Allow if your browser asks, or pick your city' : place?.lat ? 'We found your location. To use another place, pick a city' : 'Your city'}
            <select value={place?.city_id || ''} onChange={(e) => setPlace({ city_id: Number(e.target.value) })}>
              <option value="" disabled>{place?.lat ? 'Near me now' : 'Choose'}</option>
              {cities.map((c) => <option key={c.city_id} value={c.city_id}>{c.name}</option>)}
            </select>
          </label>
          <span className="muted small">Others see only how far away you are, never where.</span>
          {!asking && !place?.lat && navigator.geolocation && <button type="button" className="ghost small" style={{ alignSelf: 'flex-start' }} onClick={find}>Use my location</button>}
        </div>
      )}
      <button disabled={!ready || act.busy}>Show me people</button>
      <Err>{act.error}</Err>
    </form>
  )
}
