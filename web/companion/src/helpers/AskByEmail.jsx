// Admin → Helper approvals: ask helpers by email to finish the ID, face or police check. The words and the name come from
// the server (common/notices.py, "check_needed"); the admin sees the email before it goes and can add a line.
import { useEffect, useState } from 'react'
import { get, post } from '@shared/api.js'
import { when } from '@shared/format.js'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'

const DONE = { done: '✅ done', waiting: '⏳ waiting for your check', failed: '❌ not passed' }
const DAY = 24 * 60 * 60 * 1000
const recent = (a) => a.sent_at && Date.now() - new Date(a.sent_at) < DAY
const people = (n) => `${n} ${n === 1 ? 'helper' : 'helpers'}`

export function AskOne({ h, reload }) {
  const [open, setOpen] = useState(null)
  if (!h.ask || h.status === 'rejected') return null
  return (
    <div className="stack tk-ask">
      <b className="small">Ask by email to finish a check</b>
      <div className="row">{h.ask.filter((a) => a.state !== 'off').map((a) => (a.state === 'todo'
        ? <button key={a.kind} type="button" className="ghost small" onClick={() => setOpen(a)}>✉️ {a.label}</button>
        : <span key={a.kind} className="small muted">{a.label}: {DONE[a.state]}</span>))}</div>
      {h.ask.filter((a) => a.sent_at && a.state === 'todo').map((a) => <span key={a.kind} className="small muted">{a.label}: last asked {when(a.sent_at)}</span>)}
      {open && <AskModal kind={open.kind} label={open.label} to={[h]} again onClose={() => setOpen(null)} reload={reload} />}
    </div>
  )
}

export function AskAll({ rows, reload }) {
  const [open, setOpen] = useState(null)
  const groups = ['id', 'face', 'police'].map((kind) => {
    const all = rows.filter((h) => h.status !== 'rejected').map((h) => [h, h.ask?.find((a) => a.kind === kind)]).filter(([, a]) => a?.state === 'todo')
    return { kind, label: all[0]?.[1].label, to: all.filter(([, a]) => !recent(a)).map(([h]) => h), left: all.filter(([, a]) => recent(a)).length }
  }).filter((g) => g.label)
  if (!groups.length && !open) return null
  return (
    <div className="card stack">
      <b>Email everyone in this list who still has to do a check</b>
      <div className="row">{groups.map((g) => (
        <button key={g.kind} type="button" className="ghost small" disabled={!g.to.length} onClick={() => setOpen(g)}>✉️ {g.label} ({g.to.length})</button>
      ))}</div>
      <span className="small muted">Each helper gets their own email with their name. You see it before it goes. Helpers asked in the last 24 hours are left out.</span>
      {open && <AskModal kind={open.kind} label={open.label} to={open.to} left={open.left} onClose={() => setOpen(null)} reload={reload} />}
    </div>
  )
}

function AskModal({ kind, label, to, left = 0, again = false, onClose, reload }) {
  const [note, setNote] = useState('')
  const [typed, setTyped] = useState('')   // the note, once the admin stops typing
  const [done, setDone] = useState(null)
  const act = useAction()
  useEffect(() => { const t = setTimeout(() => setTyped(note), 400); return () => clearTimeout(t) }, [note])
  const [mail, err] = useLoad(() => get(`/admin/helpers/${to[0].user_id}/check-email/${kind}?note=${encodeURIComponent(typed)}`), [typed])
  const send = () => act.run(async () => {
    const all = { sent: [], skipped: [] }
    for (let n = 0; n < to.length; n += 200) {
      const r = await post('/admin/helpers/check-emails', { kind, note, again, user_ids: to.slice(n, n + 200).map((h) => h.user_id) })
      all.sent.push(...r.sent); all.skipped.push(...r.skipped)
    }
    setDone(all)
  })
  const close = () => { onClose(); if (done) reload() }
  const name = (id) => to.find((h) => h.user_id === id)?.name || 'Helper'
  if (done) {
    return (
      <Modal title={label} onClose={close}>
        <div className="stack" role="status">
          {done.sent.length > 0 && <p style={{ margin: 0 }}>✅ The email is on its way to {to.length === 1 ? name(done.sent[0]) : people(done.sent.length)}.</p>}
          {done.skipped.map((s) => <p key={s.user_id} className="small warn" style={{ margin: 0 }}>Not sent to {name(s.user_id)}: {s.why}</p>)}
          <div><button type="button" onClick={close}>Close</button></div>
        </div>
      </Modal>
    )
  }
  return (
    <Modal title={`${label}: email ${to.length === 1 ? to[0].name || 'this helper' : people(to.length)}`} onClose={close}>
      <div className="stack">
        {to.length > 1 && <p className="small" style={{ margin: 0 }}>To: {to.map((h) => h.name || 'Helper').join(', ')}. This is the email for {to[0].name || 'the first one'}; the others get the same with their own name.</p>}
        {left > 0 && <p className="small muted" style={{ margin: 0 }}>{people(left)} asked in the last 24 hours {left === 1 ? 'is' : 'are'} left out.</p>}
        <Err>{err}</Err>
        {!mail ? !err && <Loading /> : (
          <div className="tk-mail">
            {to.length === 1 && <div className="small muted">To: {mail.to}</div>}
            <b>{mail.subject}</b>
            <div className="tk-mail-text">{mail.text}</div>
          </div>
        )}
        <label>Add a line of your own (optional)<textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Please do this before Friday." /></label>
        <div className="row"><button type="button" disabled={act.busy || !mail || !!err} onClick={send}>{to.length === 1 ? 'Send email' : `Send to ${people(to.length)}`}</button>
          <button type="button" className="ghost" onClick={close}>Cancel</button></div>
        <Err>{act.error}</Err>
      </div>
    </Modal>
  )
}
