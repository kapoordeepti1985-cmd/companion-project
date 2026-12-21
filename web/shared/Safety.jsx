import { useState } from 'react'
import { post } from './api.js'
import { Err, Modal, useAction } from './ui.jsx'

const REASONS = [
  ['fake_profile', 'Fake profile or scam'], ['harassment', 'Harassment or threats'],
  ['inappropriate_photos', 'Inappropriate photos'], ['asked_for_money', 'Asked me for money'],
  ['sexual_request', 'Asked for sexual services'], ['underage', 'Looks under 18'], ['other', 'Something else'],
]

// "Report or block" button with its dialog. onBlocked runs after a block.
export function SafetyButton({ userId, name, contextType = 'profile', contextId, onBlocked }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('fake_profile')
  const [details, setDetails] = useState('')
  const [alsoBlock, setAlsoBlock] = useState(true)
  const [done, setDone] = useState(null)
  const { busy, error, run } = useAction()

  const submit = (e) => {
    e.preventDefault()
    run(async () => {
      await post('/safety/reports', { reported_id: userId, reason, details: details || null, context_type: contextType, context_id: contextId || null })
      if (alsoBlock) await post('/safety/blocks', { blocked_id: userId })
      setDone(alsoBlock ? `Thanks. We'll review it, and you won't see ${name} again.` : "Thanks. We'll review it.")
    })
  }
  const blockOnly = () => run(async () => {
    await post('/safety/blocks', { blocked_id: userId })
    setDone(`You won't see ${name} again, and they can't message you.`)
  })
  const close = () => { setOpen(false); if (done && alsoBlock) onBlocked?.(); setDone(null) }

  return (
    <>
      <button className="ghost small" onClick={() => setOpen(true)}>Report or block</button>
      {open && (
        <Modal title={`Report or block ${name}`} onClose={close}>
          {done ? <><p>{done}</p><button onClick={close}>Close</button></> : (
            <form className="stack" onSubmit={submit}>
              <label>What happened?
                <select value={reason} onChange={(e) => setReason(e.target.value)}>
                  {REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label>Details (optional)<textarea rows={3} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} /></label>
              <label style={{ fontWeight: 400 }}><input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} />Also block {name}</label>
              <div className="row">
                <button disabled={busy}>Send report</button>
                <button type="button" className="ghost" disabled={busy} onClick={blockOnly}>Just block</button>
              </div>
              <p className="small muted">If you are in danger, call 112.</p>
              <Err>{error}</Err>
            </form>
          )}
        </Modal>
      )}
    </>
  )
}
