// The people visits are booked for, and the family who follows the visits. An invite is a link; the one who gets it can open it
// in a browser, or paste it here.
import { router } from 'expo-router'
import { useState } from 'react'
import { Image, Share, View } from 'react-native'
import { del, get, hiring, picture, post, SITE, useAction, useLoad } from '../lib/api.js'
import { C } from '../lib/theme.js'
import { bookingStatus, startsAt, when } from '../lib/words.js'
import { ask, Btn, Card, Err, Field, H1, Loading, Pill, Row, Screen, T } from '../ui/index.jsx'
import Sos from '../ui/Sos.jsx'
import { Alerts, Checks, Wellbeing } from '../ui/Visit.jsx'

export default function Family() {
  const { data, error, offline, reload } = useLoad('/tasks/family')
  const act = useAction()
  if (!data) return <Loading error={error} retry={reload} />
  return (
    <Screen reload={reload} offline={offline}>
      {!data.length && <Card><T muted>When you book a visit for a parent or someone else, their visits and reports show here, and you can share them with your family.</T>{!hiring() && <Btn small onPress={() => router.push('/book')}>Book a visit</Btn>}</Card>}
      {data.map((p) => <View key={p.person_id} style={{ gap: 12 }}>
        <H1 raw>{p.name}{p.relation ? ` (${p.relation})` : ''}</H1>
        {p.role !== 'owner' && <><T small muted>{`Shared by ${p.owner_name}`}</T><Btn small kind="ghost" onPress={() => ask('Stop following these visits?', 'Stop following', () => act.run(async () => { await del(`/tasks/family/${p.owner_id}/${p.person_id}`); await reload() }))}>Stop following</Btn></>}
        <T bold>Coming visits</T>
        {!p.coming.length && <T muted>None booked.</T>}
        {p.coming.map((v) => <Visit key={v.task_id} v={v} />)}
        {p.past.length > 0 && <T bold>Past visits</T>}
        {p.past.map((v) => <Visit key={v.task_id} v={v} />)}
        {p.role === 'owner' && <Members p={p} reload={reload} />}
      </View>)}
      <Err>{act.error}</Err>
      <Join done={reload} />
    </Screen>
  )
}

function Visit({ v }) {
  const [text, tone] = v.status === 'done' ? ['Finished', 'ok'] : bookingStatus(v)
  return (
    <Card>
      <Row><T bold style={{ flex: 1 }}>{v.service_name}</T><Pill tone={tone}>{text}</Pill></Row><T small muted>{startsAt(v)}</T>
      <Alerts list={v.alerts} />
      {v.helpers.map((h) => <View key={h.helper_id} style={{ gap: 6 }}><T raw bold>{h.name}</T><Checks list={h.checks} />{!!h.started_at && <T small>{`Started ${when(h.started_at)}`}</T>}{!!h.finished_at && <T small>{`Finished ${when(h.finished_at)}`}</T>}{!!h.finish_note && <><T small bold>Report</T><T raw>{h.finish_note}</T></>}<Wellbeing w={h.wellbeing} /></View>)}
      {v.photos?.length > 0 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{v.photos.map((p) => <Image key={p.photo_id} source={{ uri: picture(p.url) }} style={{ width: 120, height: 120, borderRadius: 12, backgroundColor: C.bg }} accessibilityLabel="Photo of the visit" />)}</View>}
      {['assigned', 'in_progress'].includes(v.status) && <Sos id={v.task_id} />}
    </Card>
  )
}

function Members({ p, reload }) {
  const act = useAction()
  const invite = () => act.run(async () => { const { code } = await post(`/tasks/people/${p.person_id}/invite`); await Share.share({ message: `Follow the visits to ${p.name} with me: ${SITE}/family/join/${code}` }) })
  return (
    <Card><T bold>{`Family who can follow ${p.name}'s visits`}</T>
      {p.members.map((m) => <Row key={m.member_id}><T raw style={{ flex: 1 }}>{m.name}</T><Btn small kind="ghost" disabled={act.busy} onPress={() => ask('Stop sharing with this person?', 'Remove', () => act.run(async () => { await del(`/tasks/people/${p.person_id}/members/${m.member_id}`); await reload() }))}>Remove</Btn></Row>)}
      <T small muted>They see the visits, reports and photos, and can press SOS. They don't see prices, and they can't book or cancel.</T>
      <Err>{act.error}</Err><Btn small kind="ghost" icon="share-variant" busy={act.busy} onPress={invite}>Invite a family member</Btn>
      <T small muted>The link lets one person in and works for 7 days. Make a new one for each person.</T></Card>
  )
}

function Join({ done }) {
  const [link, setLink] = useState('')
  const [found, setFound] = useState(null)
  const act = useAction(), code = link.trim().split('/').pop()
  return (
    <Card><T bold>Did someone invite you?</T>
      <Field label="Paste the link here" autoCapitalize="none" autoCorrect={false} value={link} onChangeText={(x) => { setLink(x); setFound(null) }} />
      {found && <T>{found.mine ? 'This is your own invite. Send the link to someone in your family.' : `${found.from} invited you to follow the visits to ${found.person}.`}</T>}
      <Err>{act.error}</Err>
      {found && !found.mine ? <Btn small busy={act.busy} onPress={() => act.run(async () => { await post(`/tasks/invites/${encodeURIComponent(code)}`); setLink(''); setFound(null); await done() })}>Accept</Btn>
        : <Btn small kind="ghost" busy={act.busy} disabled={!code} onPress={() => act.run(async () => setFound(await get(`/tasks/invites/${encodeURIComponent(code)}`)))}>Open the invite</Btn>}</Card>
  )
}
