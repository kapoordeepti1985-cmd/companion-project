// What our team needs to apply for a helper's police check: the helper gives it (PoliceCard), our team reads it
// (PoliceDetails, Admin). Helpers never have to bring a police certificate. Rules: services/booking_service/police.py.
import { useState } from 'react'
import { get, post, upload } from '@shared/api.js'
import { CheckedForm } from '@shared/form.jsx'
import { when } from '@shared/format.js'
import { Err, useAction, useLoad } from '@shared/ui.jsx'
import { Paper, Picture } from './Kyc.jsx'
import './kyc.css'

const NO_PIN = 'Write the full address with its 6-digit pincode.'
const CARDS = ['aadhaar', 'voter_id', 'driving_licence', 'passport']   // these fit the camera's card frame; the others are whole pages
const full = (a) => a.trim().length >= 15 && /(^|\D)[1-9]\d{2} ?\d{3}(?!\d)/.test(a)

export function PoliceCard({ onSent }) {
  const [d, err, reload] = useLoad(() => get('/helpers/me/police'))
  const [edit, setEdit] = useState(false)
  if (err) return <Err>{err}</Err>
  if (!d?.required) return null
  return (
    <section className="stack" aria-label="Police check">
      <div className="card stack">
        <h2 style={{ margin: 0 }}>Police check</h2>
        <p style={{ margin: 0 }}>{d.status === 'sent' ? '✅ We have your details. Our team does the police check for you.' : 'Our team does the police check for you. For that we need these details.'}</p>
        {d.status === 'rejected' && <p className="warn" style={{ margin: 0 }}><b>{d.reason}</b></p>}
        <p className="small muted" style={{ margin: 0 }}>You don't need to apply or pay anything. The police may call or visit you. Only our team and the police see these details. Customers never see them.</p>
        {d.status === 'sent' && !edit && <div><button type="button" className="ghost small" onClick={() => setEdit(true)}>Change my details</button></div>}
      </div>
      {(d.status !== 'sent' || edit) && <PoliceForm d={d} onSaved={() => { setEdit(false); reload(); onSent?.() }} />}
    </section>
  )
}

function PoliceForm({ d, onSaved }) {
  const same = !!d.current_address && d.current_address === d.permanent_address
  const [f, setF] = useState({ relative_name: d.relative_name || '', current_address: d.current_address || '', permanent_address: same ? '' : d.permanent_address || '', same, proof_type: d.proof_type || 'aadhaar', agree: false })
  const [pic, setPic] = useState(null)   // {file, covered}
  const [face, setFace] = useState(null)
  const act = useAction()
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const aadhaar = f.proof_type === 'aadhaar'
  const check = () => [
    f.current_address.trim() && !full(f.current_address) && ['[data-check=current]', NO_PIN],
    !f.same && f.permanent_address.trim() && !full(f.permanent_address) && ['[data-check=permanent]', NO_PIN],
    !pic ? ['[data-check=proof]', 'Add a photo of the address proof.'] : aadhaar && !pic.covered && ['[data-check=proof]', 'Cover the first 8 digits of the Aadhaar number on the photo.'],
    !face && ['[data-check=face]', 'Add a photo of your face.'],
    !f.agree && ['[data-check=agree-police]', 'Tick this box so that we can do the police check.'],
  ]
  const save = () => act.run(async () => {
    await upload('/helpers/me/police', { relative_name: f.relative_name, current_address: f.current_address, permanent_address: f.same ? f.current_address : f.permanent_address,
      proof_type: f.proof_type, covered: !!pic.covered, agree: f.agree, proof_file: pic.file, photo_file: face.file })
    onSaved()
  })
  return (
    <CheckedForm className="card stack" autoComplete="off" check={check} onSubmit={save}>
      <label>Father's or husband's name, in English<input required minLength={2} maxLength={120} value={f.relative_name} onChange={set('relative_name')} /></label>
      <label data-check="current">Where you live now<textarea required rows={3} maxLength={400} value={f.current_address} onChange={set('current_address')} placeholder="House number, street, area, city, state and pincode" /></label>
      <label className="row kyc-agree"><input type="checkbox" checked={f.same} onChange={(e) => setF({ ...f, same: e.target.checked })} /><span>My permanent address is the same</span></label>
      {!f.same && <label data-check="permanent">Permanent address<textarea required rows={3} maxLength={400} value={f.permanent_address} onChange={set('permanent_address')} placeholder="House number, street or village, district, state and pincode" /></label>}
      <label>Proof of address<select value={f.proof_type} onChange={(e) => { setF({ ...f, proof_type: e.target.value }); setPic(null) }}>{Object.entries(d.proof_types).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <Picture key={f.proof_type} name="proof" label="Photo of the side with your address" cover={aadhaar} shape={CARDS.includes(f.proof_type) ? 'card' : 'paper'} onChange={setPic} />
      <Picture name="face" label="A clear photo of your face, like a passport photo" shape="face" onChange={setFace} />
      <div data-check="agree-police"><label className="row kyc-agree"><input type="checkbox" checked={f.agree} onChange={(e) => setF({ ...f, agree: e.target.checked })} /><span>I agree that your team gives these details, my ID and my photo to the police to check my record. You delete them when my account is deleted for good.</span></label></div>
      <div><button disabled={act.busy}>{act.busy ? 'Sending…' : 'Send my details'}</button></div>
      <Err>{act.error}</Err>
    </CheckedForm>
  )
}

// ---------------- Admin → Helper approvals ----------------

const SHORT = { none: 'Not sent', sent: '✅ Sent. You can apply for the police check.', rejected: 'Sent back' }

export function PoliceDetails({ h, reload }) {
  const [d, setD] = useState(null)
  const [reason, setReason] = useState('')
  const act = useAction()
  if (!h.police) return null
  const { status, reason: why } = h.police
  const open = () => (d ? setD(null) : act.run(async () => setD(await get(`/admin/helpers/${h.user_id}/police`))))
  const back = (text) => act.run(async () => { await post(`/admin/helpers/${h.user_id}/police/send-back`, { seen: d.seen, reason: text }); setD(null); setReason(''); reload() })
  return (
    <div className="stack">
      <div className="spread">
        <span><b className="small">Details for the police check</b><br /><span className="small muted">{SHORT[status]}{why ? ` · ${why}` : ''}</span></span>
        {status !== 'none' && <button type="button" className="ghost small" disabled={act.busy} onClick={open}>{d ? 'Close' : 'Open'}</button>}
      </div>
      {d && (
        <div className="kyc-check stack">
          <table><tbody>
            {[['Name on the ID', d.id_name || 'ID not sent yet'], ['Father or husband', d.relative_name], ['Date of birth', d.date_of_birth], ['Mobile', d.phone], ['Lives now at', d.current_address], ['Permanent address', d.permanent_address], ['Agreed to the check', when(d.agreed_at)]]
              .map(([k, v]) => <tr key={k}><th scope="row" style={{ textAlign: 'left', verticalAlign: 'top' }}>{k}</th><td translate="no" style={{ overflowWrap: 'anywhere' }}>{v || '–'}</td></tr>)}
          </tbody></table>
          {d.proof_url && <div className="kyc-papers"><Paper path={d.proof_url} name={d.proof_label} />{d.photo_url && <Paper path={d.photo_url} name="Photo of the helper" />}</div>}
          <p className="small muted" style={{ margin: 0 }}>Use these to apply on your state police's website. When the result comes, record it under "Background checks" below.</p>
          {d.status === 'sent' && <>
            {d.proof_type === 'aadhaar' && <div><button type="button" className="ghost small" disabled={act.busy} onClick={() => back('The full Aadhaar number could be seen. Please cover the first 8 digits.')}>The full Aadhaar number can be seen: delete it and ask again</button></div>}
            <label>What should the helper correct?<input maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. The photo is blurred" /></label>
            <div><button type="button" className="ghost" disabled={act.busy || reason.trim().length < 3} onClick={() => back(reason)}>Send back and delete the photos</button></div>
          </>}
        </div>
      )}
      <Err>{act.error}</Err>
    </div>
  )
}
