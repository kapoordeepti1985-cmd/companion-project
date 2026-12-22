// "Delete my account" (both stores require this inside the app). Shows what must be settled first, then asks the
// person to type DELETE. Their name, photos and words are removed; booking and payment records stay, without the name.
import { useState } from 'react'
import { api, get } from './api.js'
import { useAuth } from './auth.jsx'
import { Err, useAction } from './ui.jsx'

export default function DeleteAccount() {
  const { logout } = useAuth()
  const [open, setOpen] = useState(false)
  const [check, setCheck] = useState(null)
  const [typed, setTyped] = useState('')
  const act = useAction()
  const start = () => act.run(async () => { setCheck(await get('/auth/me/deletion-check')); setOpen(true) })
  const remove = () => act.run(async () => {
    await api('DELETE', '/auth/me', { confirm: typed })
    try { await logout() } catch { /* already signed out */ }
    window.location.assign('/?deleted=1')
  })
  return (
    <div className="card stack delete-account">
      <h3 style={{ margin: 0 }}>Delete my account</h3>
      {!open ? (
        <>
          <p className="small muted" style={{ margin: 0 }}>Removes your profile, photos and name, and signs you out everywhere. This can't be undone.</p>
          <button type="button" className="danger" disabled={act.busy} onClick={start} style={{ alignSelf: 'flex-start' }}>Delete my account…</button>
        </>
      ) : check && !check.can_delete ? (
        <>
          <p style={{ margin: 0 }}><b>First, please settle these:</b></p>
          <ul style={{ margin: 0 }}>{check.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
          <button type="button" className="ghost" onClick={() => setOpen(false)} style={{ alignSelf: 'flex-start' }}>OK</button>
        </>
      ) : (
        <>
          <p style={{ margin: 0 }}>Your profile, photos and name will be removed and you'll be signed out on every device. Records of past bookings
            and payments are kept as the law requires, without your name. You can sign up again later with the same email.</p>
          <label>Type <b>DELETE</b> to confirm<input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" style={{ maxWidth: 200 }} /></label>
          <div className="row">
            <button type="button" className="danger" disabled={act.busy || typed.trim().toUpperCase() !== 'DELETE'} onClick={remove}>Delete my account for good</button>
            <button type="button" className="ghost" onClick={() => { setOpen(false); setTyped('') }}>Cancel</button>
          </div>
        </>
      )}
      <Err>{act.error}</Err>
    </div>
  )
}
