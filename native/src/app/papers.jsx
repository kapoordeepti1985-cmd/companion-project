// The helper's ID and PAN (and the bank account, only while customers pay online). The same rules as on the website: the full
// Aadhaar number is never kept, so its first 8 digits are covered before the photo is sent.
import { useState } from 'react'
import { asFile } from '../lib/photo.js'
import { get, payOnline, put, upload, useAction, useLoad } from '../lib/api.js'
import { C } from '../lib/theme.js'
import { Btn, Card, Err, Field, H2, Loading, Screen, Select, T, Tick } from '../ui/index.jsx'
import { PhotoField } from '../ui/Photo.jsx'
import { StepOf } from '../ui/Steps.jsx'
import { loadBoard } from '../lib/board.js'
import { goOn } from '../lib/registration.js'

const WHERE = {
  none: (online) => (online ? 'We need these before we can approve you and send you money.' : 'We need these before we can approve you.'),
  submitted: () => "Our team is checking your details. We'll tell you by email.",
  approved: (online) => (online ? 'Checked. Your earnings can be sent to your bank.' : 'Your ID and PAN are checked.'),
  rejected: () => 'Please correct this and send it again.',
}

export default function Papers() {
  const { data: k, error, offline, reload } = useLoad('/helpers/me/kyc')
  const me = useLoad('/helpers/me').data
  const [edit, setEdit] = useState(false)
  if (!k) return <Loading error={error} retry={reload} />
  const online = payOnline(), sent = ['submitted', 'approved'].includes(k.status)
  const saved = async () => {
    setEdit(false)
    const now = await get('/helpers/me/kyc').catch(() => null)
    if (now?.status === 'submitted' && !now.missing.length) { loadBoard(); await goOn() } else reload()
  }
  return (
    <Screen reload={edit ? undefined : reload} offline={offline}>
      <StepOf step="papers" missing={me?.registration_missing} />
      <Card tone={k.status === 'approved' ? 'ok' : k.status === 'submitted' ? 'sun' : undefined}>
        <T bold>{sent && k.missing.length ? `Almost done. Still missing: ${k.missing.join(', ')}.` : WHERE[k.status](online)}</T>
        {k.status === 'rejected' && <T raw bold color={C.bad}>{k.reason}</T>}
        <T small muted>{online ? 'Your ID, your PAN and your bank account must all be in the same name. Only you and our team can use these details. Customers never see them.' : 'Your ID and your PAN must be in the same name. Only you and our team can use these details. Customers never see them.'}</T>
        {!online && <T small>You don't need to add bank details. The customer pays you directly by UPI.</T>}
      </Card>
      {sent && !edit ? <Card>
        <T bold>{`${k.id_types[k.id_type]} ending ${k.id_last4}`}</T><T raw>{k.id_name}</T>
        <T bold>{`PAN ${k.pan_hint}`}</T><T raw>{k.pan_name}</T>
        {k.status === 'submitted' && <Btn small kind="ghost" onPress={() => setEdit(true)}>Send again</Btn>}
      </Card> : <IdForm k={k} onSaved={saved} />}
      {sent && online && <Bank name={k.id_name} onSaved={saved} />}
    </Screen>
  )
}

const PAN = /^[A-Z]{3}P[A-Z][0-9]{4}[A-Z]$/
function IdForm({ k, onSaved }) {
  const [f, setF] = useState({ id_type: k.id_type || 'aadhaar', id_name: k.id_name || '', id_last4: '', pan_name: k.pan_name || '', pan_number: '', agree: false })
  const [idPic, setIdPic] = useState(null)
  const [panPic, setPanPic] = useState(null)
  const [tried, setTried] = useState(false)
  const act = useAction()
  const set = (key, clean = (x) => x) => (x) => setF((v) => ({ ...v, [key]: clean(x) }))
  const aadhaar = f.id_type === 'aadhaar', label = k.id_types[f.id_type]
  const bad = {
    id_name: f.id_name.trim().length < 2 && 'Please fill this in.', last4: !(aadhaar ? /^\d{4}$/ : /^[A-Z0-9]{4}$/).test(f.id_last4) && (aadhaar ? 'Enter the last 4 digits.' : 'Enter the last 4 characters.'),
    idPic: !idPic && 'Add a photo of the card.', pan_name: f.pan_name.trim().length < 2 && 'Please fill this in.', pan: !PAN.test(f.pan_number) && 'Enter the 10 characters of your PAN, for example ABCPK1234F.',
    panPic: !panPic && 'Add a photo of the card.', agree: !f.agree && 'Tick this box so that we can keep these details.',
  }
  const wrong = Object.values(bad).some(Boolean)
  const save = () => {
    setTried(true)
    if (wrong) return
    act.run(async () => {
      await upload('/helpers/me/kyc', { ...f, id_name: f.id_name.trim(), pan_name: f.pan_name.trim(), covered: !!idPic.covered, id_file: await asFile(idPic), pan_file: await asFile(panPic) })
      await onSaved()
    })
  }
  return (
    <>
      <Card style={{ gap: 14 }}>
        <H2>{`1. ${label} card`}</H2>
        <Select label="ID" value={f.id_type} options={Object.entries(k.id_types)} onChange={(v) => { setF({ ...f, id_type: v, id_last4: '' }); setIdPic(null) }} />
        <Field label={`Name on the ${label} card, in English`} value={f.id_name} onChangeText={set('id_name')} maxLength={120} autoCapitalize="words" autoComplete="off" error={tried && bad.id_name} />
        <Field label={aadhaar ? 'Last 4 digits of the Aadhaar number' : `Last 4 characters of the ${label} number`} value={f.id_last4} maxLength={4} keyboardType={aadhaar ? 'number-pad' : 'default'} autoCapitalize="characters" autoComplete="off" placeholder={aadhaar ? '0000' : ''}
          onChangeText={set('id_last4', (x) => (aadhaar ? x.replace(/\D/g, '') : x.toUpperCase()))} hint={aadhaar && "The rules of Aadhaar don't let us keep the full number."} error={tried && bad.last4} />
        <PhotoField key={f.id_type} label={`Photo of the ${label} card`} cover={aadhaar} value={idPic} onChange={setIdPic} error={tried && bad.idPic} />
      </Card>
      <Card style={{ gap: 14 }}>
        <H2>2. PAN card</H2>
        <Field label="Name on the PAN card" value={f.pan_name} onChangeText={set('pan_name')} maxLength={120} autoCapitalize="words" autoComplete="off" error={tried && bad.pan_name} />
        <Field label="PAN number" value={f.pan_number} maxLength={10} autoCapitalize="characters" autoComplete="off" autoCorrect={false} placeholder="ABCPK1234F" onChangeText={set('pan_number', (x) => x.toUpperCase().replace(/[^A-Z0-9]/g, ''))} error={tried && bad.pan} />
        <PhotoField label="Photo of the PAN card" value={panPic} onChange={setPanPic} error={tried && bad.panPic} />
      </Card>
      <Card>
        <Tick on={f.agree} onPress={() => setF({ ...f, agree: !f.agree })}><T small>{payOnline() ? 'I agree that you keep these details to check who I am and to pay me. You delete them when my account is deleted for good.' : 'I agree that you keep these details to check who I am. You delete them when my account is deleted for good.'}</T></Tick>
        {tried && bad.agree && <T small color={C.bad}>{bad.agree}</T>}
        {tried && wrong && <Err>Please correct what is marked in red above.</Err>}
        <Err>{act.error}</Err>
        <Btn busy={act.busy} onPress={save}>Send ID and PAN</Btn>
      </Card>
    </>
  )
}

const digits = (x) => x.replace(/[^\d ]/g, '')
function Bank({ name, onSaved }) {
  const { data: b, error, reload } = useLoad('/payments/payout-account')
  const [f, setF] = useState(null)
  const [tried, setTried] = useState(false)
  const act = useAction()
  if (!b) return error ? <Err>{error}</Err> : null
  if (b.bank_added && !f) return <Card><H2>3. Bank account</H2><T raw bold>{b.holder_name}</T><T raw>••••{b.account_last4} · {b.ifsc}</T><Btn small kind="ghost" onPress={() => setF({})}>Change</Btn></Card>
  const v = { holder_name: name || '', account_number: '', confirm: '', ifsc: '', ...f }
  const set = (k, clean = (x) => x) => (x) => setF({ ...v, [k]: clean(x) })
  const bad = {
    name: v.holder_name.trim().length < 3 && 'Please fill this in.', number: !v.account_number.trim() && 'Please fill this in.',
    again: v.confirm.replace(/ /g, '') !== v.account_number.replace(/ /g, '') && "The two numbers don't match.", ifsc: !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v.ifsc) && 'Enter the 11 characters of the IFSC code, for example HDFC0001234.',
  }
  const save = () => {
    setTried(true)
    if (Object.values(bad).some(Boolean)) return
    act.run(async () => { await put('/payments/payout-account', { holder_name: v.holder_name.trim(), account_number: v.account_number, ifsc: v.ifsc }); setF(null); setTried(false); await reload(); await onSaved() })
  }
  return (
    <Card style={{ gap: 14 }}>
      <H2>3. Bank account</H2>
      <T small muted>The account number is stored encrypted; only the last 4 digits are shown.</T>
      <Field label="Name on the account" value={v.holder_name} onChangeText={set('holder_name')} autoComplete="off" error={tried && bad.name} />
      <Field label="Account number" value={v.account_number} onChangeText={set('account_number', digits)} keyboardType="number-pad" autoComplete="off" error={tried && bad.number} />
      <Field label="Account number again" value={v.confirm} onChangeText={set('confirm', digits)} keyboardType="number-pad" autoComplete="off" contextMenuHidden error={tried && bad.again} />
      <Field label="IFSC code" value={v.ifsc} maxLength={11} autoCapitalize="characters" autoComplete="off" autoCorrect={false} placeholder="HDFC0001234" onChangeText={set('ifsc', (x) => x.toUpperCase().replace(/[^A-Z0-9]/g, ''))} error={tried && bad.ifsc} />
      <Err>{act.error}</Err>
      <Btn busy={act.busy} onPress={save}>Save bank account</Btn>
    </Card>
  )
}
