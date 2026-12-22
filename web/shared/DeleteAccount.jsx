// "Delete my account" (both stores require a way to ask for this inside the app). Shows what must be settled first,
// then asks the person to type DELETE. The account is deactivated at once (signed out, hidden, can't sign in) and an
// admin reviews the request; only an admin deletes the data (Admin → Deletion requests).
import { useState } from 'react'
import { api, get } from './api.js'
import { useAuth } from './auth.jsx'
import { Err, useAction } from './ui.jsx'

export default function DeleteAccount() {
  const { logout } = useAuth()
  const [open, setOpen] = useState(false)
  const [check, setCheck] = useState(null)
  const [typed, setTyped] = useState('')
  const [reason, setReason] = useState('')
  const act = useAction()
  const start = () => act.run(async () => { setCheck(await get('/auth/me/deletion-check')); setOpen(true) })
  const remove = () => act.run(async () => {
    await api('DELETE', '/auth/me', { confirm: typed, reason: reason.trim() || null })
    try { await logout() } catch { /* already signed out */ }
    window.location.assign('/?deactivated=1')
  })
  return (
    <div className="card stack delete-account">
      <h3 style={{ margin: 0 }}>Delete my account</h3>
      {!open ? (
        <>
          <p className="small muted" style={{ margin: 0 }}>Your account is deactivated straight away and our team deletes it, usually within 7 days.</p>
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
          <p style={{ margin: 0 }}>Your account will be <b>deactivated straight away</b>: you'll be signed out on every device, your profile will be
            hidden and you won't be able to sign in. Our team then reviews the request and deletes your profile, photos and name, usually within
            7 days, and emails you when it's done. Records of past bookings and payments are kept as the law requires, without your name.
            Changed your mind before then? Write to us through the Contact page.</p>
          <label>Why are you leaving? (optional)<textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <label>Type <b>DELETE</b> to confirm<input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" style={{ maxWidth: 200 }} /></label>
          <div className="row">
            <button type="button" className="danger" disabled={act.busy || typed.trim().toUpperCase() !== 'DELETE'} onClick={remove}>Deactivate and ask to delete</button>
            <button type="button" className="ghost" onClick={() => { setOpen(false); setTyped('') }}>Cancel</button>
          </div>
        </>
      )}
      <Err>{act.error}</Err>
    </div>
  )
}
