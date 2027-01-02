import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get, post } from '@shared/api.js'
import { SafetyButton } from '@shared/Safety.jsx'
import { Avatar, Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import Person from './Person.jsx'

export default function Likes() {
  const [rows, err, reload] = useLoad(() => get('/likes'))
  const act = useAction()
  const [match, setMatch] = useState(null)
  const [open, setOpen] = useState(null)
  const nav = useNavigate()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  const answer = (p, direction) => act.run(async () => {
    const r = await post('/swipes', { target_id: p.user_id, direction })
    if (r.matched) setMatch({ ...r, name: p.display_name })
    reload()
  })
  return (
    <div>
      <h1>People who like you</h1>
      {rows.length === 0 && <p className="muted">No new likes yet. A good cover photo and a short bio help.</p>}
      <div className="grid">
        {rows.map((p) => (
          <div className="card" key={p.user_id}>
            <div className="row">
              <Avatar src={p.cover_photo} name={p.display_name} size={64} />
              <div>
                <b>{p.display_name}{p.age ? `, ${p.age}` : ''}</b> {p.is_verified && '✓'}
                <div className="muted small">{p.city}</div>
                {p.direction === 'superlike' && <span className="tag">Super like</span>}
              </div>
            </div>
            {p.note && <p>“{p.note}”</p>}
            {p.bio && <p className="small muted">{p.bio}</p>}
            <div className="row">
              <button disabled={act.busy} onClick={() => answer(p, 'like')}>Like back</button>
              <button className="ghost" disabled={act.busy} onClick={() => answer(p, 'pass')}>Pass</button>
              <button className="ghost" onClick={() => setOpen(p)}>See profile</button>
              <SafetyButton userId={p.user_id} name={p.display_name} onBlocked={reload} />
            </div>
          </div>
        ))}
      </div>
      <Err>{act.error}</Err>
      {open && <Person userId={open.user_id} name={open.display_name} onClose={() => setOpen(null)} onBlocked={reload} />}
      {match && (
        <Modal title="It's a match!" onClose={() => setMatch(null)}>
          <p>You and {match.name} like each other.</p>
          <button onClick={() => nav(`/chats/${match.conversation_id}`)}>Send a message</button>
        </Modal>
      )}
    </div>
  )
}
