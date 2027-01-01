// The helper themself: photo, selfie check, what was checked, address and password.
import { useState } from 'react'
import { Image, View } from 'react-native'
import { del, feature, get, picture, put, upload, useAction, useLoad } from '../lib/api.js'
import { asFile } from '../lib/photo.js'
import { C } from '../lib/theme.js'
import { ask, Btn, Card, Err, H2, Icon, Loading, Pill, Row, Screen, T, Tick } from '../ui/index.jsx'
import { Address, Password } from '../ui/MyDetails.jsx'
import { PhotoButtons } from '../ui/Photo.jsx'

export default function Profile() {
  const me = useLoad('/profiles/me'), helper = useLoad('/helpers/me')
  const reload = () => Promise.all([me.reload(), helper.reload()])
  if (!me.data || !helper.data) return <Loading error={me.error || helper.error} retry={reload} />
  return (
    <Screen reload={reload} offline={me.offline}>
      <Photos me={me.data} reload={reload} />
      {helper.data.profile && feature('helper_browse') && <OnWebsite state={helper.data.photo_state} reload={helper.reload} />}
      <Selfie verified={helper.data.selfie_verified} approved={helper.data.profile?.status === 'approved'} />
      <Trust d={helper.data} />
      <Address />
      <Password />
    </Screen>
  )
}

const MOST = 6
function Photos({ me, reload }) {
  const act = useAction()
  const all = [...(me.photos || [])].sort((a, b) => a.position - b.position)
  const free = [...Array(MOST).keys()].find((i) => !all.some((p) => p.position === i))
  return (
    <Card>
      <H2>My photo</H2>
      {!all.length && <T muted>Customers like to see who is coming. Add a clear photo of your face.</T>}
      {all.length > 0 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{all.map((p) => (
        <View key={p.position} style={{ gap: 4, alignItems: 'center' }}>
          <Image source={{ uri: picture(p.url) }} style={{ width: 96, height: 96, borderRadius: 16, backgroundColor: C.pale }} accessibilityLabel="My photo" />
          <Btn small kind="ghost" disabled={act.busy} onPress={() => ask('Delete this photo? It cannot be brought back.', 'Delete', () => act.run(async () => { await del(`/profiles/me/photos/${p.position}`); await reload() }))}>Delete</Btn>
        </View>))}</View>}
      {free !== undefined && <PhotoButtons onPhotos={async ([p]) => { await upload('/profiles/me/photos', { position: free, file: await asFile(p) }); await reload() }} />}
      <Err>{act.error}</Err>
    </Card>
  )
}

const SHOWN = {
  none: 'Add a photo of yourself first.', off: 'Your photo is not on the website. Only people who are signed in can see it.',
  waiting: 'Our team looks at your photo first. Then it shows on the website.', shown: 'Your photo is on the website. Everyone can see it.',
}
function OnWebsite({ state, reload }) {
  const act = useAction()
  const on = ['waiting', 'shown'].includes(state)
  return (
    <Card>
      <H2>Your photo on the Browse helpers page</H2>
      <T>{SHOWN[state]}</T>
      {state !== 'none' && <Tick on={on} onPress={() => act.run(async () => { await put('/helpers/me/photo', { show: !on }); await reload() })}>I agree to show my photo to everyone who visits the website</Tick>}
      <T small muted>The page always shows your first name, city, rating, services and what you write under "About you". Never your surname, phone number or address. You can switch the photo off at any time.</T>
      <Err>{act.error}</Err>
    </Card>
  )
}

function Selfie({ verified, approved }) {
  const { data, reload } = useLoad('/verification/me')
  const [pose, setPose] = useState(null)
  const act = useAction()
  if (verified) return <Card tone="ok"><Row><Icon name="check-decagram" color={C.ok} size={30} /><T bold color={C.ok}>Selfie verified</T></Row></Card>
  const waiting = data?.status === 'pending'
  return (
    <Card>
      <H2>Selfie check</H2>
      {waiting ? <T>Your selfie is waiting for review.</T> : <>
        <T>{approved ? 'Take a live selfie doing a pose. We need it to check who you are.' : "Take a live selfie doing a pose. It's needed for approval."}</T>
        {data?.status === 'rejected' && <T color={C.bad}>{data.reason ? `Your last selfie wasn't approved: ${data.reason}. You can try again.` : "Your last selfie wasn't approved. You can try again."}</T>}
        {!pose ? <Btn small busy={act.busy} onPress={() => act.run(async () => setPose((await get('/verification/challenge')).challenge))}>Start the selfie check</Btn> : <>
          <Card tone="sun"><T small bold>Your pose:</T><T bold style={{ fontSize: 19, lineHeight: 27 }}>{pose}</T></Card>
          <T small muted>Your whole face in good light, no sunglasses. Do the pose while you take the photo.</T>
          <PhotoButtons front onPhotos={async ([p]) => { await upload('/verification/selfie', { challenge: pose, file: await asFile(p) }); setPose(null); await reload() }} />
        </>}
      </>}
      <T small muted>Only our team sees the selfie. It is deleted after the check.</T>
      <Err>{act.error}</Err>
    </Card>
  )
}

const CHECK = { passed: ['Passed', 'ok'], failed: ['Not passed', 'bad'], pending: ['In progress', 'sun'], out_of_date: ['Out of date', 'sun'], none: ['Not done yet', 'grey'] }
function Trust({ d }) {
  return (
    <Card>
      <H2>Your checks</H2>
      {d.checks.map((c) => <View key={c.kind} style={{ gap: 3 }}><Row><T bold style={{ flex: 1 }}>{c.label}</T><Pill tone={CHECK[c.state][1]}>{CHECK[c.state][0]}</Pill></Row>{c.required && <T small muted>needed for care work</T>}</View>)}
      <T small muted>Our team does these checks with you. Never send ID papers in the chat. Customers see the checks you passed.</T>
    </Card>
  )
}
