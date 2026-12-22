// Saved companions (❤️). The heart button on cards and profiles, and the Saved page.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { del, get, put } from '@shared/api.js'
import { Avatar, Err, Loading, useLoad } from '@shared/ui.jsx'
import { StatusDot, usePresence } from '@shared/presence.jsx'

// One shared copy of the saved ids, so every heart on the page agrees.
let ids = null
const subs = new Set()
const tell = () => subs.forEach((f) => f(new Set(ids)))
async function loadIds() {
  try { ids = new Set((await get('/favorites')).map((x) => x.user_id)) } catch { ids = new Set() }
  tell()
}

export function useSaved(enabled = true) {
  const [set, setSet] = useState(ids || new Set())
  useEffect(() => {
    if (!enabled) return undefined
    subs.add(setSet)
    if (ids === null) loadIds(); else setSet(new Set(ids))
    return () => { subs.delete(setSet) }
  }, [enabled])
  return set
}

export function SaveButton({ id, name, small = false }) {
  const saved = useSaved()
  const [busy, setBusy] = useState(false)
  const on = saved.has(id)
  const flip = async (e) => {
    e.preventDefault(); e.stopPropagation()   // the button sits on a card link
    setBusy(true)
    try {
      if (on) await del(`/favorites/${id}`); else await put(`/favorites/${id}`)
      ids = new Set(ids || []); if (on) ids.delete(id); else ids.add(id); tell()
    } catch { /* ignore: the heart stays as it was */ } finally { setBusy(false) }
  }
  return (
    <button type="button" className={`save-btn${on ? ' on' : ''}${small ? ' small' : ''}`} aria-pressed={on} disabled={busy} onClick={flip}
      title={on ? `Remove ${name} from Saved` : `Save ${name}`} aria-label={on ? `Remove ${name} from Saved` : `Save ${name}`}>
      {on ? '❤️' : '🤍'}{!small && <span>{on ? 'Saved' : 'Save'}</span>}
    </button>
  )
}

export function AvailabilityChips({ c }) {
  if (!c.available_today && !c.available_weekend) return null
  return (
    <div className="avail-chips">
      {c.available_today && <span className="avail-chip">🟢 Available today</span>}
      {c.available_weekend && <span className="avail-chip">📅 This weekend</span>}
    </div>
  )
}

export default function Saved() {
  const [rows, err, reload] = useLoad(() => get('/favorites'))
  const saved = useSaved()
  const statusOf = usePresence((rows || []).map((c) => c.user_id))
  useEffect(() => { if (rows && rows.some((r) => !saved.has(r.user_id))) reload() }, [saved]) // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  return (
    <div className="ex">
      <h1>Saved companions</h1>
      {!rows.length ? (
        <div className="card"><p style={{ margin: 0 }}>Nothing saved yet. Tap 🤍 on a companion to keep her here and come back to book.</p>
          <p style={{ marginBottom: 0 }}><Link to="/"><b>Find a companion →</b></Link></p></div>
      ) : (
        <div className="grid">
          {rows.map((c) => (
            <Link key={c.user_id} to={`/c/${c.user_id}`} className="card fav-card" style={{ textDecoration: 'none', color: 'inherit' }}>
              <div className="fav-photo">
                {c.cover_photo ? <img src={c.cover_photo} alt={c.display_name} style={{ width: '100%', aspectRatio: '3/4', objectFit: 'cover', borderRadius: 10 }} />
                  : <Avatar name={c.display_name} size={80} />}
                <SaveButton id={c.user_id} name={c.display_name} small />
              </div>
              <b style={{ display: 'block', marginTop: '.5rem' }}>{c.display_name} {c.is_verified && <span title="Verified">✓</span>}</b>
              {c.city && <span className="small muted">📍 {c.city}</span>}
              <AvailabilityChips c={c} />
              <StatusDot status={statusOf(c.user_id)} label />
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
