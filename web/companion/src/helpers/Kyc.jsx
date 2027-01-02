// A helper's ID, PAN and bank account: the helper sends them (KycCards), our team checks them (KycCheck, Admin).
// The first 8 digits of an Aadhaar number are covered here, on the helper's own phone, before the picture is sent:
// UIDAI doesn't let a private company keep the full number.
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { authedObjectUrl, get, post, put, upload } from '@shared/api.js'
import { payOnline } from '@shared/brand.js'
import { CheckedForm } from '@shared/form.jsx'
import { Err, useAction, useLoad } from '@shared/ui.jsx'
import GuidedCamera from '../camera/GuidedCamera.jsx'
import { THANKS } from './Thanks.jsx'
import './kyc.css'

// While online payment is off the customer pays the helper directly, so the bank account isn't asked for (bank_needed in
// services/common/kyc.py). When it is switched on, everyone without one is asked, also helpers approved before.
const DIRECT = 'You don\'t need to add bank details. The customer pays you directly by UPI.'

const WANTED = 'You are approved. Please still add these, so that we can check who you are.'   // approved without the checks

const STATUS = {
  none: () => (payOnline() ? 'We need these before we can approve you and send you money.' : 'We need these before we can approve you.'),
  submitted: () => '⏳ Our team is checking your details. We\'ll tell you by email.',
  approved: () => (payOnline() ? '✅ Checked. Your earnings can be sent to your bank.' : '✅ Your ID and PAN are checked.'),
  rejected: () => '⚠️ Please correct this and send it again.',
}

// Before approval, and for helpers approved before we asked for these.
export function KycReminder({ approved }) {
  const [k] = useLoad(() => get('/helpers/me/kyc'))
  if (!k?.required || !k.missing.length) return null
  const online = payOnline()
  return (
    <div className="card kyc-todo">
      <b>{k.status === 'rejected' ? 'Your ID details need a correction' : online ? 'Add your ID and bank details' : 'Add your ID and PAN'}</b>
      <span className="small">{online ? `Still missing: ${k.missing.join(', ')}. We can't send you money without them.` : approved ? WANTED : 'We need these before we can approve you.'}</span>
      {!online && <span className="small">{DIRECT}</span>}
      <Link to="/helper-profile#papers"><button>{k.status === 'rejected' ? 'Correct them' : 'Add them now'}</button></Link>
    </div>
  )
}

// onSent: on the registration page, which decides itself what comes next
export function KycCards({ approved, onSent }) {
  const nav = useNavigate()
  const [k, err, reload] = useLoad(() => get('/helpers/me/kyc'))
  const [bank, bankErr, reloadBank] = useLoad(() => (payOnline() ? get('/payments/payout-account') : Promise.resolve({})))
  const online = payOnline()
  const box = useRef(null)
  useEffect(() => { if (k && window.location.hash === '#papers') box.current?.scrollIntoView() }, [!!k])
  if (err || bankErr) return <Err>{err || bankErr}</Err>
  if (!k || !bank) return null
  if (!k.required) return online ? <BankAccount current={bank} onSaved={reloadBank} /> : null
  // everything is with our team now: say thank you (and what comes next)
  const saved = async () => {
    reloadBank()
    if (onSent) { reload(); onSent(); return }
    const now = await get('/helpers/me/kyc').catch(() => null)
    if (now?.status === 'submitted' && !now.missing.length) nav(THANKS); else reload()
  }
  const sent = k.status === 'submitted' || k.status === 'approved'
  const title = online ? 'ID and bank details' : 'ID and PAN'
  return (
    <section id="papers" ref={box} className="stack" aria-label={title}>
      <div className="card stack">
        <h2 style={{ margin: 0 }}>{title}</h2>
        <p style={{ margin: 0 }}>{sent && k.missing.length ? `Almost done. Still missing: ${k.missing.join(', ')}.` : approved && !online && k.status === 'none' ? WANTED : STATUS[k.status]()}</p>
        {k.status === 'rejected' && <p className="warn" style={{ margin: 0 }}><b>{k.reason}</b></p>}
        <p className="small muted" style={{ margin: 0 }}>{online ? 'Your ID, your PAN and your bank account must all be in the same name. Only you and our team can use these details. Customers never see them.' : 'Your ID and your PAN must be in the same name. Only you and our team can use these details. Customers never see them.'}</p>
        {!online && <p className="small" style={{ margin: 0 }}>{DIRECT}</p>}
      </div>
      <IdForm key={k.status} k={k} sent={sent} onSaved={saved} />
      {sent && online && <BankAccount current={bank} name={k.id_name} step onSaved={saved} />}
    </section>
  )
}

function IdForm({ k, sent, onSaved }) {
  const [edit, setEdit] = useState(!sent)
  const [f, setF] = useState({ id_type: k.id_type || 'aadhaar', id_name: k.id_name || '', id_last4: '', pan_name: k.pan_name || '', pan_number: '', agree: false })
  const [idPic, setIdPic] = useState(null)   // {file, covered}
  const [panPic, setPanPic] = useState(null)
  const act = useAction()
  const set = (key) => (e) => setF({ ...f, [key]: e.target.value })
  const aadhaar = f.id_type === 'aadhaar'
  const label = k.id_types[f.id_type]
  if (!edit) {
    return (
      <div className="card stack">
        <b>1 and 2. ID and PAN</b>
        <div>✅ {k.id_types[k.id_type]} ending {k.id_last4} · {k.id_name}</div>
        <div>✅ PAN {k.pan_hint} · {k.pan_name}</div>
        {k.status === 'submitted' && <div><button type="button" className="ghost small" onClick={() => setEdit(true)}>Send again</button></div>}
      </div>
    )
  }
  const check = () => [
    !idPic ? ['[data-check=id]', 'Add a photo of the card.'] : aadhaar && !idPic.covered && ['[data-check=id]', 'Cover the first 8 digits of the Aadhaar number on the photo.'],
    !panPic && ['[data-check=pan]', 'Add a photo of the card.'],
    !f.agree && ['[data-check=agree]', 'Tick this box so that we can keep these details.'],
  ]
  const save = () => {
    act.run(async () => {
      await upload('/helpers/me/kyc', { ...f, covered: !!idPic.covered, id_file: idPic.file, pan_file: panPic.file })
      setEdit(false); onSaved()
    })
  }
  return (
    <CheckedForm className="card stack" autoComplete="off" check={check} onSubmit={save}>
      <b>1. {label} card</b>
      <label>Name on the {label} card, in English<input required minLength={2} maxLength={120} value={f.id_name} onChange={set('id_name')} /></label>
      {aadhaar
        ? <label>Last 4 digits of the Aadhaar number<input required inputMode="numeric" pattern="\d{4}" data-msg="Enter the last 4 digits." maxLength={4} value={f.id_last4} onChange={(e) => setF({ ...f, id_last4: e.target.value.replace(/\D/g, '') })} placeholder="0000" className="kyc-short" />
          <span className="small muted">The rules of Aadhaar don't let us keep the full number.</span></label>
        : <label>Last 4 characters of the {label} number<input required maxLength={4} pattern="[A-Za-z0-9]{4}" data-msg="Enter the last 4 characters." value={f.id_last4} onChange={(e) => setF({ ...f, id_last4: e.target.value.toUpperCase() })} className="kyc-short" /></label>}
      <Picture key={f.id_type} name="id" label={`Photo of the ${label} card`} cover={aadhaar} onChange={setIdPic} />
      <details className="small"><summary>Use another ID instead of Aadhaar</summary>
        <label>ID<select value={f.id_type} onChange={(e) => { setF({ ...f, id_type: e.target.value, id_last4: '' }); setIdPic(null) }}>{Object.entries(k.id_types).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      </details>
      <hr className="kyc-line" />
      <b>2. PAN card</b>
      <label>Name on the PAN card<input required minLength={2} maxLength={120} value={f.pan_name} onChange={set('pan_name')} /></label>
      <label>PAN number<input required maxLength={10} pattern="[A-Z]{3}P[A-Z][0-9]{4}[A-Z]" title="10 characters, for example ABCPK1234F" data-msg="Enter the 10 characters of your PAN, for example ABCPK1234F." value={f.pan_number} onChange={(e) => setF({ ...f, pan_number: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="ABCPK1234F" /></label>
      <Picture name="pan" label="Photo of the PAN card" onChange={setPanPic} />
      <div data-check="agree"><label className="row kyc-agree"><input type="checkbox" checked={f.agree} onChange={(e) => setF({ ...f, agree: e.target.checked })} /><span>{payOnline() ? 'I agree that you keep these details to check who I am and to pay me. You delete them when my account is deleted for good.' : 'I agree that you keep these details to check who I am. You delete them when my account is deleted for good.'}</span></label></div>
      <button disabled={act.busy}>{act.busy ? 'Sending…' : 'Send ID and PAN'}</button>
      {payOnline() && <p className="small muted" style={{ margin: 0 }}>Next: your bank account.</p>}
      <Err>{act.error}</Err>
    </CheckedForm>
  )
}

// One photo. With `cover`, the helper draws black boxes on it with a finger or the mouse; the boxes become part of the
// picture before it leaves the phone. shape: what the camera helps to take a photo of (card, paper or face).
export function Picture({ name, label, cover, shape = 'card', onChange }) {
  const [img, setImg] = useState(null)
  const [boxes, setBoxes] = useState([])
  const [masked, setMasked] = useState(false)
  const [err, setErr] = useState('')
  const [camera, setCamera] = useState(false)
  const canvas = useRef(null)
  const drag = useRef(null)
  const covered = !cover || masked || boxes.length > 0

  const draw = (list) => {
    const c = canvas.current
    const g = c.getContext('2d')
    g.drawImage(img, 0, 0, c.width, c.height)
    g.fillStyle = '#000'
    list.forEach(([x, y, w, h]) => g.fillRect(x, y, w, h))
  }
  useEffect(() => {
    if (!img) return undefined
    let gone = false
    draw(boxes)
    canvas.current.toBlob((b) => { if (!gone && b) onChange({ file: new File([b], 'card.jpg', { type: 'image/jpeg' }), covered }) }, 'image/jpeg', 0.88)
    return () => { gone = true }
  }, [img, boxes, masked])

  const pick = async (file) => {
    setCamera(false); setErr(''); onChange(null)
    try { setImg(await createImageBitmap(file, { imageOrientation: 'from-image' })); setBoxes([]); setMasked(false) } catch { setImg(null); setErr('This file can\'t be opened. Use a JPG or PNG photo, or a screenshot.') }
  }
  const at = (e) => {
    const r = canvas.current.getBoundingClientRect()
    return [(e.clientX - r.left) * canvas.current.width / r.width, (e.clientY - r.top) * canvas.current.height / r.height]
  }
  const rect = (e) => { const [x, y] = at(e); const [a, b] = drag.current; return [Math.min(a, x), Math.min(b, y), Math.abs(x - a), Math.abs(y - b)] }
  const down = (e) => { if (cover) { e.currentTarget.setPointerCapture(e.pointerId); drag.current = at(e); onChange(null) } }
  const move = (e) => { if (drag.current) draw([...boxes, rect(e)]) }
  const up = (e) => {
    if (!drag.current) return
    const b = rect(e)
    drag.current = null
    setBoxes(b[2] > 12 && b[3] > 6 ? [...boxes, b] : [...boxes])   // a tap covers nothing
  }
  const k = img ? Math.min(1, 1600 / Math.max(img.width, img.height)) : 1
  return (
    <div className="stack kyc-pic" data-check={name}>
      <span className="kyc-label">{label}</span>
      {img && (
        <>
          {cover && <p className="kyc-how"><b>Now cover the first 8 digits.</b> Drag your finger over them, and over the QR code too. Leave the last 4 digits and your name visible.</p>}
          <canvas ref={canvas} width={Math.round(img.width * k)} height={Math.round(img.height * k)} className={cover ? 'draw' : ''} role="img" aria-label={label}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setBoxes([...boxes]) }} />
          {cover && (
            <div className="row">
              <button type="button" className="ghost small" disabled={!boxes.length} onClick={() => setBoxes(boxes.slice(0, -1))}>Undo last box</button>
              <span className={covered ? 'ok small' : 'warn small'}>{covered ? '✓ Covered' : 'Nothing is covered yet'}</span>
            </div>
          )}
          {cover && <label className="row small kyc-agree"><input type="checkbox" checked={masked} onChange={(e) => setMasked(e.target.checked)} /><span>This is a masked Aadhaar: it already shows XXXX XXXX instead of the first 8 digits.</span></label>}
        </>
      )}
      <div className="row">
        <button type="button" onClick={() => setCamera(true)}>{img ? '📷 Take it again' : '📷 Take a photo'}</button>
        <label className="tk-file">{img ? 'Choose another photo' : 'Choose a photo'}<input type="file" aria-label={label} accept="image/jpeg,image/png,image/webp" onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) pick(f) }} /></label>
      </div>
      {camera && <GuidedCamera shape={shape} title={label} onPhoto={pick} onClose={() => setCamera(false)} />}
      <Err>{err}</Err>
    </div>
  )
}

function BankAccount({ current, name, step, onSaved }) {
  const empty = { holder_name: name || '', account_number: '', confirm: '', ifsc: '' }
  const [f, setF] = useState(null)
  const act = useAction()
  const v = f || empty
  const mismatch = v.confirm && v.account_number.replace(/\s/g, '') !== v.confirm.replace(/\s/g, '')
  return (
    <div className="card stack">
      <b>{step ? '3. Bank account' : 'Bank account for payouts'}</b>
      <p className="small muted" style={{ margin: 0 }}>{name ? `The account must be in your own name: ${name}. ` : ''}{payOnline() ? 'Your share of each task is locked in your wallet until you enter the customer\'s happy code. When you withdraw, Razorpay sends it to this account. ' : ''}The account number is stored encrypted; only the last 4 digits are shown.{step && ' If you change it later, we check it again before money goes there.'}</p>
      {current?.bank_added && !f ? (
        <div className="spread"><span><b>{current.holder_name}</b> · ••••{current.account_last4} · {current.ifsc}</span><button className="ghost small" onClick={() => setF(empty)}>Change</button></div>
      ) : (
        <CheckedForm className="stack" autoComplete="off" check={() => [mismatch && ['[data-check=again]', "The two numbers don't match."]]} onSubmit={() => { act.run(async () => { await put('/payments/payout-account', { holder_name: v.holder_name, account_number: v.account_number, ifsc: v.ifsc }); setF(null); onSaved() }) }}>
          <label>Name on the account<input required minLength={3} value={v.holder_name} onChange={(e) => setF({ ...v, holder_name: e.target.value })} /></label>
          <label>Account number<input required inputMode="numeric" value={v.account_number} onChange={(e) => setF({ ...v, account_number: e.target.value.replace(/[^\d ]/g, '') })} /></label>
          <label>Account number again<input data-check="again" required inputMode="numeric" value={v.confirm} onPaste={(e) => e.preventDefault()} onChange={(e) => setF({ ...v, confirm: e.target.value.replace(/[^\d ]/g, '') })} /></label>
          <label>IFSC code<input required pattern="[A-Z]{4}0[A-Z0-9]{6}" data-msg="Enter the 11 characters of the IFSC code, for example HDFC0001234." maxLength={11} value={v.ifsc} onChange={(e) => setF({ ...v, ifsc: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="e.g. HDFC0001234" /></label>
          <button disabled={act.busy}>Save bank account</button>
          <Err>{act.error}</Err>
        </CheckedForm>
      )}
    </div>
  )
}

// ---------------- Admin → Helper approvals ----------------

const SHORT = { none: 'Not sent', submitted: '⏳ To check', approved: '✅ Approved', rejected: 'Sent back' }

export function KycCheck({ h, reload }) {
  const [d, setD] = useState(null)
  const act = useAction()
  if (!h.kyc) return null
  const { status, missing } = h.kyc
  const open = () => (d ? setD(null) : act.run(async () => setD(await get(`/admin/helpers/${h.user_id}/kyc`))))
  return (
    <div className="stack">
      <div className="spread">
        <span><b className="small">{payOnline() ? 'ID, PAN and bank account' : 'ID and PAN'}</b><br /><span className="small muted">{SHORT[status]}{missing.length ? ` · missing: ${missing.join(', ')}` : ''}{h.kyc.reason ? ` · ${h.kyc.reason}` : ''}</span></span>
        {status !== 'none' && <button type="button" className="ghost small" disabled={act.busy} onClick={open}>{d ? 'Close' : status === 'submitted' ? 'Check now' : 'Open'}</button>}
      </div>
      <Err>{act.error}</Err>
      {d && <KycPapers id={h.user_id} d={d} onDone={() => { setD(null); reload() }} />}
    </div>
  )
}

function KycPapers({ id, d, onDone }) {
  const [reason, setReason] = useState('')
  const act = useAction()
  const decide = (approve, why = '') => act.run(async () => { await post(`/admin/helpers/${id}/kyc/decide`, { approve, reason: why, seen: d.seen }); onDone() })
  return (
    <div className="kyc-check stack">
      <table><thead><tr><th /><th>Name</th><th>Number</th></tr></thead><tbody>
        <tr><td>{d.id_label}</td><td><b>{d.id_name}</b></td><td>ends {d.id_last4}</td></tr>
        <tr><td>PAN</td><td><b>{d.pan_name}</b></td><td>{d.pan_number}</td></tr>
        {payOnline() && <tr><td>Bank</td><td><b>{d.bank?.holder_name || 'Not added yet'}</b></td><td>{d.bank && <>ends {d.bank.account_last4}<br />{d.bank.ifsc}</>}</td></tr>}
      </tbody></table>
      <div className="kyc-papers">{d.id_url && <Paper path={d.id_url} name={d.id_label} />}{d.pan_url && <Paper path={d.pan_url} name="PAN card" />}</div>
      {d.status !== 'rejected' && (
        <>
          {d.status === 'submitted' && <p className="small" style={{ margin: 0 }}>Check that the photos are readable, that the names and numbers match the table, and that the face is the same as on the selfie.{payOnline() && ' The bank\'s own record of the account name isn\'t checked here.'}</p>}
          {d.id_type === 'aadhaar' && <div><button type="button" className="ghost small" disabled={act.busy} onClick={() => decide(false, 'The full Aadhaar number could be seen. Please cover the first 8 digits.')}>The full Aadhaar number can be seen: delete it and ask again</button></div>}
          <label>What should the helper correct?<input maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. The PAN photo is blurred" /></label>
          <div className="row">
            {d.status === 'submitted' && <button type="button" disabled={act.busy || d.missing.length > 0} onClick={() => decide(true)}>Approve these details</button>}
            <button type="button" className="ghost" disabled={act.busy || !reason.trim()} onClick={() => decide(false, reason)}>Send back and delete the photos</button>
          </div>
          {d.missing.length > 0 && <span className="small warn">Still missing: {d.missing.join(', ')}</span>}
        </>
      )}
      <Err>{act.error}</Err>
    </div>
  )
}

export function Paper({ path, name }) {
  const [src, setSrc] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => {
    let url, gone = false
    authedObjectUrl(path).then((u) => { url = u; if (gone) URL.revokeObjectURL(u); else setSrc(u) }, (e) => setErr(e.message))
    return () => { gone = true; if (url) URL.revokeObjectURL(url) }
  }, [path])
  return <figure><figcaption className="small muted">{name}</figcaption>{src ? <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={name} /></a> : <Err>{err}</Err>}</figure>
}
