import { useState } from 'react'
import { del, get, put } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { Chips, Err, Loading, useAction, useLoad } from '@shared/ui.jsx'

export const GENDERS = [{ slug: 'woman', name: 'Women' }, { slug: 'man', name: 'Men' }, { slug: 'non-binary', name: 'Non-binary people' }, { slug: 'other', name: 'Others' }]

export default function Settings() {
  const [prefs, err] = useLoad(() => get('/discovery/prefs'))
  const [acts] = useLoad(() => get('/activities?app_name=dating'))
  const [form, setForm] = useState(null)
  const [saved, setSaved] = useState(false)
  const act = useAction()
  const { logout } = useAuth()
  if (err) return <Err>{err}</Err>
  if (!prefs || !acts) return <Loading />
  const f = form || { ...prefs, genders: [...(prefs.genders || [])], activity_slugs: [...(prefs.activity_slugs || [])] }
  const set = (k, v) => { setSaved(false); setForm({ ...f, [k]: v }) }
  const save = (e) => {
    e.preventDefault()
    act.run(async () => {
      await put('/discovery/prefs', { min_age: +f.min_age, max_age: +f.max_age, max_km: +f.max_km, genders: f.genders, activity_slugs: f.activity_slugs, incognito: !!f.incognito })
      setForm(null); setSaved(true)
    })
  }
  const deleteAccount = () => act.run(async () => {
    if (!confirm('Delete your account? It is deactivated now (you are signed out and hidden) and our team deletes it, usually within 7 days.')) return
    await del('/auth/me'); await logout()
  })
  return (
    <div className="stack">
      <form className="card stack" onSubmit={save}>
        <h2>Who you see</h2>
        <div className="row">
          <label>Age from<input type="number" min={18} max={100} value={f.min_age} onChange={(e) => set('min_age', e.target.value)} /></label>
          <label>to<input type="number" min={18} max={100} value={f.max_age} onChange={(e) => set('max_age', e.target.value)} /></label>
          <label>Within (km)<input type="number" min={1} max={200} value={f.max_km} onChange={(e) => set('max_km', e.target.value)} /></label>
        </div>
        <div><b>Show me</b> <span className="muted small">(none picked means everyone)</span><Chips options={GENDERS} value={f.genders} onChange={(v) => set('genders', v)} /></div>
        <div><b>Only people who like</b> <span className="muted small">(optional)</span><Chips options={acts} value={f.activity_slugs} onChange={(v) => set('activity_slugs', v)} /></div>
        <label style={{ fontWeight: 400 }}><input type="checkbox" checked={!!f.incognito} onChange={(e) => set('incognito', e.target.checked)} />
          Incognito: only people I like can see me</label>
        <div className="row"><button disabled={act.busy || !form}>Save</button>{saved && <span className="ok">Saved</span>}</div>
        <Err>{act.error}</Err>
      </form>
      <Blocked />
      <div className="card stack">
        <h2>Account</h2>
        <p className="muted small">Safety tips: meet in public the first time, tell a friend where you're going, and never send money to someone you met here.</p>
        <button className="danger" onClick={deleteAccount} disabled={act.busy}>Delete my account</button>
      </div>
    </div>
  )
}

function Blocked() {
  const [rows, err, reload] = useLoad(() => get('/safety/blocks'))
  const act = useAction()
  return (
    <div className="card stack">
      <h2>Blocked people</h2>
      {err ? <Err>{err}</Err> : !rows ? <Loading /> : rows.length === 0 ? <p className="muted small">You haven't blocked anyone.</p> : rows.map((p) => (
        <div className="spread" key={p.user_id}>
          <span>{p.display_name || 'Someone'}</span>
          <button type="button" className="ghost small" disabled={act.busy} onClick={() => act.run(async () => { await del(`/safety/blocks/${p.user_id}`); reload() })}>Unblock</button>
        </div>
      ))}
      <p className="muted small">After unblocking you can see each other again, but an old match doesn't come back.</p>
      <Err>{act.error}</Err>
    </div>
  )
}
