import { useState } from 'react'
import { Link } from 'react-router-dom'
import { del, get, put } from '@shared/api.js'
import { useCall } from '@shared/Call.jsx'
import { when } from '@shared/format.js'
import { SafetyButton } from '@shared/Safety.jsx'
import { Avatar, Err, Loading, useAction, useLoad } from '@shared/ui.jsx'
import Person from './Person.jsx'

export default function Matches() {
  const [rows, err, reload] = useLoad(() => get('/matches'))
  const act = useAction()
  const [open, setOpen] = useState(null)
  const { start } = useCall()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  const consent = (m, allowed) => act.run(async () => { await put(`/matches/${m.match_id}/video-consent`, { allowed }); reload() })
  const unmatch = (m) => act.run(async () => {
    if (!confirm(`Unmatch ${m.other?.display_name}? Your chat will close.`)) return
    await del(`/matches/${m.match_id}`); reload()
  })
  return (
    <div>
      <h1>Matches</h1>
      {rows.length === 0 && <p className="muted">No matches yet. Keep swiping.</p>}
      {rows.map((m) => (
        <div className="card spread" key={m.match_id}>
          <div className="row">
            <Avatar src={m.other?.cover_photo} name={m.other?.display_name} size={56} />
            <div>
              <b>{m.other?.display_name}{m.other?.age ? `, ${m.other.age}` : ''}</b> {m.other?.is_verified && '✓'}
              <div className="muted small">Matched {when(m.created_at, { timeStyle: undefined })}</div>
              <div className="small">
                {m.video.can_call ? <span className="ok">Video calls on for both of you</span>
                  : m.video.i_allow ? <span className="muted">You allow video calls. Waiting for {m.other?.display_name}.</span>
                    : <span className="muted">Video calls are off. Both of you need to turn them on.</span>}
              </div>
            </div>
          </div>
          <div className="row">
            {m.conversation_id && <Link to={`/chats/${m.conversation_id}`}><button className="small">Chat</button></Link>}
            {m.video.can_call && m.conversation_id && (
              <button className="small" onClick={() => start({ conversationId: m.conversation_id, matchId: m.match_id, name: m.other?.display_name })}>Video call</button>
            )}
            <button className="ghost small" disabled={act.busy} onClick={() => consent(m, !m.video.i_allow)}>
              {m.video.i_allow ? 'Turn off video calls' : 'Allow video calls'}
            </button>
            <button className="ghost small" disabled={act.busy} onClick={() => unmatch(m)}>Unmatch</button>
            {m.other && <button className="ghost small" onClick={() => setOpen(m.other)}>See profile</button>}
            {m.other && <SafetyButton userId={m.other.user_id} name={m.other.display_name} onBlocked={reload} />}
          </div>
        </div>
      ))}
      {open && <Person userId={open.user_id} name={open.display_name} onClose={() => setOpen(null)} onBlocked={reload} />}
      <Err>{act.error}</Err>
    </div>
  )
}
