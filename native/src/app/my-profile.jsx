// The customer's own details.
import { useState } from 'react'
import { Image } from 'react-native'
import { phoneOk, phoneText } from '../../../web/shared/format.js'
import { del, picture, put, setUser, upload, useAction, useLoad, useUser } from '../lib/api.js'
import { asFile } from '../lib/photo.js'
import { C } from '../lib/theme.js'
import { ask, Btn, Card, Err, Field, H2, Loading, Screen, T } from '../ui/index.jsx'
import { Address, Password } from '../ui/MyDetails.jsx'
import { PhotoButtons } from '../ui/Photo.jsx'

export default function MyProfile() {
  const me = useLoad('/profiles/me')
  if (!me.data) return <Loading error={me.error} retry={me.reload} />
  return <Screen reload={me.reload} offline={me.offline}><Details me={me.data} reload={me.reload} /><Photo pic={me.data.photos?.[0]} reload={me.reload} /><Address /><Password /></Screen>
}
function Details({ me, reload }) {
  const user = useUser()
  const [f, setF] = useState({ name: me.display_name || '', phone: phoneText(user.phone) || '' })
  const [saved, setSaved] = useState(false)
  const act = useAction()
  const bad = { name: !f.name.trim() && 'Please fill this in.', phone: !phoneOk(f.phone) && 'Enter a 10-digit mobile number.' }
  const set = (k) => (x) => { setSaved(false); setF((v) => ({ ...v, [k]: x })) }
  const save = () => bad.name || bad.phone || act.run(async () => {
    if (f.phone !== phoneText(user.phone)) setUser({ ...user, ...await put('/auth/me/phone', { phone: f.phone }) })
    if (f.name.trim() !== me.display_name) await put('/profiles/me', { display_name: f.name.trim() })
    await reload(); setSaved(true)
  })
  return (
    <Card style={{ gap: 12 }}>
      <Field label="Your name" maxLength={40} value={f.name} onChangeText={set('name')} error={bad.name} />
      <Field label="Your mobile number" keyboardType="phone-pad" maxLength={25} value={f.phone} onChangeText={set('phone')} hint="A helper sees it only after they accept your booking." error={f.phone.length > 4 && bad.phone} />
      <Err>{act.error}</Err>{saved && <T bold color={C.ok}>Saved</T>}
      <Btn small busy={act.busy} onPress={save}>Save changes</Btn>
    </Card>
  )
}
function Photo({ pic, reload }) {
  const act = useAction()
  return (
    <Card><H2>My photo</H2>
      {pic && <Image source={{ uri: picture(pic.url) }} style={{ width: 96, height: 96, borderRadius: 16, backgroundColor: C.pale }} accessibilityLabel="My photo" />}
      <PhotoButtons shape="face" title="My photo" again={!!pic} onPhotos={async ([p]) => { await upload('/profiles/me/photos', { position: pic?.position ?? 0, file: await asFile(p) }); await reload() }} />
      {pic && <Btn small kind="bad" disabled={act.busy} onPress={() => ask('Delete this photo? It cannot be brought back.', 'Delete', () => act.run(async () => { await del(`/profiles/me/photos/${pic.position}`); await reload() }))}>Delete</Btn>}
      <Err>{act.error}</Err></Card>
  )
}
