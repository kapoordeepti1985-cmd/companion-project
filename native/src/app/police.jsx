// What our team needs to have a helper's police check done. A step of the registration; what is asked and allowed comes from the
// server (/helpers/me/police). The back of an Aadhaar card carries the number too, so it is covered like on the ID page.
import { useState } from 'react'
import { upload, useAction, useLoad } from '../lib/api.js'
import { loadBoard } from '../lib/board.js'
import { asFile } from '../lib/photo.js'
import { goOn } from '../lib/registration.js'
import { C } from '../lib/theme.js'
import { Btn, Card, Err, Field, H2, Loading, Screen, Select, T, Tick } from '../ui/index.jsx'
import { PhotoField } from '../ui/Photo.jsx'
import { StepOf } from '../ui/Steps.jsx'

export default function Police() {
  const { data: d, error, offline, reload } = useLoad('/helpers/me/police')
  const me = useLoad('/helpers/me').data
  const [edit, setEdit] = useState(false)
  if (!d) return <Loading error={error} retry={reload} />
  const sent = d.status === 'sent' && !edit
  return (
    <Screen offline={offline}>
      <StepOf step="police" missing={me?.registration_missing} />
      <Card tone={sent ? 'ok' : undefined}>
        <T bold>{sent ? 'Your details for the police check are with our team.' : d.status === 'rejected' ? 'Please correct this and send it again.' : 'Our team has the police check done for you. For that we need these details.'}</T>
        {d.status === 'rejected' && <T raw bold color={C.bad}>{d.reason}</T>}
        <T small muted>Only you and our team can use these details. Customers never see them.</T>
        {sent && <Btn small kind="ghost" onPress={() => setEdit(true)}>Send again</Btn>}
      </Card>
      {!sent && <Form d={d} onSaved={async () => { loadBoard(); await goOn() }} />}
    </Screen>
  )
}

const noPin = (x) => (!/(^|\D)[1-9]\d{2} ?\d{3}(\D|$)/.test(x) || x.trim().length < 15) && 'Please write the full address with its 6-digit pincode.'
function Form({ d, onSaved }) {
  const [f, setF] = useState({ relative_name: d.relative_name || '', current_address: d.current_address || '', permanent_address: d.permanent_address || '', proof_type: d.proof_type || '', agree: false })
  const [same, setSame] = useState(!!d.current_address && d.current_address === d.permanent_address)
  const [pic, setPic] = useState(null)
  const [face, setFace] = useState(null)
  const [tried, setTried] = useState(false)
  const act = useAction()
  const set = (key) => (x) => setF((v) => ({ ...v, [key]: x }))
  const aadhaar = f.proof_type === 'aadhaar'
  const bad = {
    name: (f.relative_name.trim().length < 2 && 'Please fill this in.') || (/[^\x20-\x7e]/.test(f.relative_name) && 'Please write the name in English letters.'), now: noPin(f.current_address), home: !same && noPin(f.permanent_address),
    type: !f.proof_type && 'Please choose one.', pic: !pic && 'Add a photo of the paper.', face: !face && 'Add a photo of your face.', agree: !f.agree && 'Tick this box so that the police check can be done.',
  }
  const wrong = Object.values(bad).some(Boolean)
  const save = () => {
    setTried(true)
    if (wrong) return
    act.run(async () => {
      const now = f.current_address.trim()
      await upload('/helpers/me/police', { ...f, relative_name: f.relative_name.trim(), current_address: now, permanent_address: same ? now : f.permanent_address.trim(), covered: !!pic.covered, proof_file: await asFile(pic), photo_file: await asFile(face) })
      await onSaved()
    })
  }
  return (
    <>
      <Card style={{ gap: 14 }}>
        <Field label="Father's or husband's name, in English" value={f.relative_name} onChangeText={set('relative_name')} maxLength={120} autoCapitalize="words" autoComplete="off" error={tried && bad.name} />
        <Field label="Where you live now" placeholder="House, street, area, city and pincode" multiline maxLength={400} value={f.current_address} onChangeText={set('current_address')} error={tried && bad.now} />
        <Tick on={same} onPress={() => setSame(!same)}><T>My permanent address is the same</T></Tick>
        {!same && <Field label="Permanent address" placeholder="House, street, area, city and pincode" multiline maxLength={400} value={f.permanent_address} onChangeText={set('permanent_address')} error={tried && bad.home} />}
      </Card>
      <Card style={{ gap: 14 }}>
        <H2>Proof of address</H2>
        <Select label="Which paper shows your address?" value={f.proof_type} options={Object.entries(d.proof_types)} onChange={(v) => { set('proof_type')(v); setPic(null) }} error={tried && bad.type} />
        {aadhaar && <T small muted>Take the side that shows your address. Cover the first 8 digits of the number if they are on it.</T>}
        {!!f.proof_type && <PhotoField key={f.proof_type} label="Photo of the proof of address" shape={['aadhaar', 'voter_id', 'driving_licence', 'passport'].includes(f.proof_type) ? 'card' : 'paper'} cover={aadhaar} value={pic} onChange={setPic} error={tried && bad.pic} />}
      </Card>
      <Card style={{ gap: 14 }}>
        <H2>Your photo for the police check</H2>
        <T small muted>A clear photo of your face from the front, like a passport photo.</T>
        <PhotoField label="Photo of your face" shape="face" value={face} onChange={setFace} error={tried && bad.face} />
      </Card>
      <Card>
        <Tick on={f.agree} onPress={() => setF({ ...f, agree: !f.agree })}><T small>I agree that your team gives these details, my ID and my photo to the police to check my record. You delete them when my account is deleted for good.</T></Tick>
        {tried && bad.agree && <T small color={C.bad}>{bad.agree}</T>}
        {tried && wrong && <Err>Please correct what is marked in red above.</Err>}
        <Err>{act.error}</Err>
        <Btn busy={act.busy} onPress={save}>Send the details</Btn>
      </Card>
    </>
  )
}
