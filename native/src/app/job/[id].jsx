// One job, step by step: go there, start with the customer's code, finish with a report, then the happy code.
import * as Location from 'expo-location'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Image, Linking, Platform, View } from 'react-native'
import { phoneText } from '../../../../web/shared/format.js'
import { del, payOnline, picture, post, upload, useAction, useLoad } from '../../lib/api.js'
import { loadBoard } from '../../lib/board.js'
import { asFile } from '../../lib/photo.js'
import { C, SERVICE_ICONS } from '../../lib/theme.js'
import { rupees, startsAt, STATUS } from '../../lib/words.js'
import { ask, Btn, Card, CodeField, Err, Field, H1, Icon, Loading, Pill, Row, Screen, Select, Sheet, Stars, T } from '../../ui/index.jsx'
import { PhotoButtons } from '../../ui/Photo.jsx'
import { Rate } from '../../ui/Rate.jsx'

const call = (n) => Linking.openURL(`tel:${n}`)
const map = (where) => Linking.openURL(Platform.OS === 'ios' ? `http://maps.apple.com/?q=${encodeURIComponent(where)}` : Platform.OS === 'android' ? `geo:0,0?q=${encodeURIComponent(where)}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}`)

export default function Job() {
  const { id } = useLocalSearchParams()
  const { data: t, error, offline, reload } = useLoad(`/tasks/${id}`)
  const act = useAction()
  if (!t) return <Loading error={error} retry={reload} />
  const st = t.my_status, pay = rupees(t.my_share_paise), direct = t.pay_mode === 'direct', who = t.customer_name || 'the customer'
  const where = [t.address, t.area, t.landmark, t.city, t.pincode].filter(Boolean).join(', ')
  const leave = () => ask(t.for_me ? 'Cancel this job? The customer will have to find someone else.' : 'Step back from this task? It opens again for other helpers.', "I can't make it",
    () => act.run(async () => { await post(`/tasks/${id}/leave`); loadBoard(); router.back() }))
  return (
    <Screen reload={reload} offline={offline}>
      <Card>
        <Row><Icon name={SERVICE_ICONS[t.service_slug] || 'briefcase-outline'} size={30} /><H1 style={{ flex: 1 }}>{t.service_name}</H1></Row>
        <Pill tone={STATUS[t.status]?.[1]}>{STATUS[t.status]?.[0] || t.status}</Pill>
        <Row><Icon name="calendar-clock" color={C.muted} /><T style={{ flex: 1 }}>{startsAt(t)}</T></Row>
        <Row><Icon name="account-outline" color={C.muted} /><T raw style={{ flex: 1 }}>{who}{t.company_name ? ` (${t.company_name})` : ''}</T></Row>
        <Row><Icon name="map-marker-outline" color={C.muted} /><T raw style={{ flex: 1 }}>{where}</T></Row>
        {!!t.details && <T raw>{t.details}</T>}
        <T bold color={C.ok} style={{ fontSize: 18 }}>{direct ? `The customer pays you ${pay} when the service is complete` : `You earn ${pay}`}</T>
        {!direct && ['assigned', 'started', 'finished'].includes(st) && <T small>{t.status === 'disputed' ? 'The customer reported a problem, so your pay is on hold. Our team will contact you.' : `The customer has paid. Your ${pay} is locked in your wallet until the job is done and you enter their happy code.`}</T>}
        {!!t.customer_score?.ratings && <T small muted>{`Helpers gave this customer ⭐ ${t.customer_score.rating} (${t.customer_score.ratings})`}</T>}
        {st && ['assigned', 'started'].includes(st) && <Row>
          {!!t.customer_phone && <Btn small icon="phone" style={{ flex: 1 }} onPress={() => call(t.customer_phone)}>Call</Btn>}
          {!!t.address && <Btn small kind="ghost" icon="directions" style={{ flex: 1 }} onPress={() => map(where)}>Map</Btn>}
        </Row>}
      </Card>
      {t.visit_for && <Card>
        <T bold>{`Visiting ${t.visit_for.name}`}</T>
        {!!t.visit_for.language && <T>{`Speaks ${t.visit_for.language}`}</T>}
        {!!t.visit_for.notes && <><T bold small>Good to know:</T><T raw>{t.visit_for.notes}</T></>}
        {!!t.visit_for.phone && <Btn small kind="ghost" icon="phone" onPress={() => call(t.visit_for.phone)}>{phoneText(t.visit_for.phone)}</Btn>}
      </Card>}
      {t.alerts?.length > 0 && <Card style={{ borderColor: C.bad }}><T bold color={C.bad}>SOS was pressed during a visit. Call them now. In danger, call 112.</T></Card>}
      <Err>{act.error}</Err>
      {st === 'assigned' && <CodeStep title="When you arrive" text="Ask the customer for the 4-digit start code on their booking. Five wrong codes and the customer gets a new one." label="Start code" button="Start the task" send={(otp) => post(`/tasks/${id}/start`, { otp })} done={reload} />}
      {st === 'started' && t.photos_ok && <Photos id={id} list={t.photos || []} done={reload} />}
      {st === 'started' && <Finish t={t} done={reload} />}
      {st === 'finished' && !t.my_code_ok && ['in_progress', 'done'].includes(t.status) && <CodeStep title="Enter the customer's happy code" label="Happy code" button="Complete the job" done={reload} send={(otp) => post(`/tasks/${id}/finish-code`, { otp })}
        text={direct ? `Collect ${pay} from the customer, by UPI or cash, and ask for their happy code. The job is complete only when you enter it.` : `We sent it to the customer by email, and it's on their booking. It completes the job and unlocks your ${pay}.`} />}
      {st === 'finished' && t.my_code_ok && t.status !== 'completed' && <Card tone="ok"><T bold color={C.ok}>Happy code accepted.</T><T>The job completes when every helper on it has finished and entered their code.</T></Card>}
      {st === 'paid' && <Card tone="ok"><Row><Icon name="check-circle" color={C.ok} size={30} /><T bold color={C.ok} style={{ fontSize: 18 }}>Job completed.</T></Row>{direct && <T>{`The customer pays you ${pay} directly.`}</T>}{!direct && payOnline() && <Btn small kind="ghost" icon="wallet-outline" onPress={() => router.push('/wallet')}>Open my wallet</Btn>}</Card>}
      {st && t.status === 'completed' && (t.customer_rated ? <Card><T raw bold>{who}</T><Stars n={t.customer_rated} /></Card> : <Rate id={id} name={who} done={reload} />)}
      {['assigned', 'started'].includes(st) && <Sos id={id} />}
      {!!st && <Btn kind="ghost" icon="chat-outline" onPress={() => router.push('/chats')}>Chat with the customer</Btn>}
      {st === 'assigned' && <Btn kind="bad" busy={act.busy} onPress={leave}>I can't make it</Btn>}
    </Screen>
  )
}

function CodeStep({ title, text, label, button, send, done }) {
  const [otp, setOtp] = useState('')
  const [bad, setBad] = useState(null)
  const act = useAction()
  const go = () => (otp.length === 4 ? act.run(async () => { await send(otp); await done() }) : setBad('Enter the 4 digits of the code.'))
  return (
    <Card tone="pale">
      <T bold style={{ fontSize: 18 }}>{title}</T><T>{text}</T>
      <CodeField length={4} accessibilityLabel={label} value={otp} onChangeText={(x) => { setOtp(x); setBad(null) }} error={bad} />
      <Err>{act.error}</Err>
      <Btn busy={act.busy} onPress={go}>{button}</Btn>
    </Card>
  )
}

const MOST = 8
function Photos({ id, list, done }) {
  const act = useAction()
  return (
    <Card>
      <T bold style={{ fontSize: 18 }}>Photos for the family</T>
      <T small muted>The customer asked for photos. Ask the person before you take one, and never take photos of papers, medicines with a name on them, or while they are dressing or washing.</T>
      {list.length > 0 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{list.map((p) => <View key={p.photo_id} style={{ gap: 4 }}>
        <Image source={{ uri: picture(p.url) }} style={{ width: 96, height: 96, borderRadius: 12, backgroundColor: C.bg }} accessibilityLabel="Photo of the visit" />
        <Btn small kind="ghost" disabled={act.busy} onPress={() => ask('Delete this photo? It cannot be brought back.', 'Delete', () => act.run(async () => { await del(`/tasks/${id}/photos/${p.photo_id}`); await done() }))}>Delete</Btn></View>)}</View>}
      {list.length < MOST && <PhotoButtons most={MOST - list.length} onPhotos={async (all) => { try { for (const p of all) await upload(`/tasks/${id}/photos`, { file: await asFile(p) }) } finally { await done() } }} />}
      <Err>{act.error}</Err>
    </Card>
  )
}

const YN = [['', 'Skip'], ['yes', 'Yes'], ['no', 'No'], ['not_sure', 'Not sure']]
function Finish({ t, done }) {
  const [note, setNote] = useState('')
  const [well, setWell] = useState({})
  const [bad, setBad] = useState(null)
  const act = useAction()
  const pick = (k) => ({ value: well[k] || '', onChange: (v) => setWell((w) => ({ ...w, [k]: v })) })
  const go = () => (note.trim().length >= 3 ? act.run(async () => { await post(`/tasks/${t.task_id}/finish`, { note: note.trim(), wellbeing: well }); await done() }) : setBad('Please fill this in.'))
  return (
    <Card tone="pale" style={{ gap: 14 }}>
      <T bold style={{ fontSize: 18 }}>Finish the task</T>
      {t.care && t.visit_for && <>
        <T bold>{`How was ${t.visit_for.name}?`}</T>
        <Select label="Mood" options={[['', 'Skip'], ['good', 'In good spirits'], ['okay', 'Okay'], ['low', 'Seemed low']]} {...pick('mood')} />
        <Select label="Ate a meal?" options={YN} {...pick('meal')} />
        <Select label="Took the medicines due?" options={YN} {...pick('medicines')} />
        <Field label="Anything the family should know today? (optional)" multiline maxLength={500} value={well.concern || ''} onChangeText={(concern) => setWell((w) => ({ ...w, concern }))} hint="Write what you saw. Don't give medicines or medical advice." />
      </>}
      <Field label="Short report for the customer" placeholder="What you did, anything they should know." multiline maxLength={1000} value={note} onChangeText={(x) => { setNote(x); setBad(null) }} error={bad} />
      <Err>{act.error}</Err>
      <Btn busy={act.busy} onPress={go}>Mark as finished</Btn>
      <T small muted>The customer then gets a happy code by email and on their booking. Ask them for it to complete the job.</T>
    </Card>
  )
}

function Sos({ id }) {
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState(false)
  const act = useAction()
  const where = async () => {   // never holds the alert up: without an answer in 5 seconds it goes without the place
    try {
      if (!(await Location.requestForegroundPermissionsAsync()).granted) return null
      return (await Promise.race([Location.getCurrentPositionAsync({}), new Promise((r) => setTimeout(r, 5000))]))?.coords || null
    } catch { return null }
  }
  const send = () => act.run(async () => { const c = await where(); await post(`/tasks/${id}/sos`, { lat: c?.latitude ?? null, lon: c?.longitude ?? null }); setSent(true) })
  return (
    <>
      <Btn kind="sos" icon="alert-octagon-outline" onPress={() => { setSent(false); setOpen(true) }}>SOS</Btn>
      <Sheet open={open} onClose={() => setOpen(false)} title="Is someone in danger?">
        <View style={{ gap: 12 }}>
          <T><T bold>Call 112 first.</T> <T>We can't send an ambulance or the police.</T></T>
          <Row><Btn kind="sos" style={{ flex: 1 }} onPress={() => call('112')}>Call 112</Btn><Btn kind="bad" style={{ flex: 1 }} onPress={() => call('108')}>Ambulance 108</Btn></Row>
          {sent ? <Card tone="ok"><T bold color={C.ok}>Alert sent</T></Card> : <Btn kind="ghost" busy={act.busy} onPress={send}>Then alert everyone on this visit</Btn>}
          <Err>{act.error}</Err>
        </View>
      </Sheet>
    </>
  )
}
