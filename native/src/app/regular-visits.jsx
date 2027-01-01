// A customer wants the same helper every week.
import { router } from 'expo-router'
import { Pressable } from 'react-native'
import { post, useAction, useLoad } from '../lib/api.js'
import { C, SERVICE_ICONS } from '../lib/theme.js'
import { place, rupees, when } from '../lib/words.js'
import { ask, Btn, Card, Err, Icon, Loading, Pill, Row, Screen, T } from '../ui/index.jsx'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const STATE = { asked: ['Asked for you', 'sun'], active: ['Running', 'ok'], paused: ['Paused', 'grey'], declined: ['Not accepted', 'grey'], ended: ['Ended', 'grey'] }
export default function RegularVisits() {
  const { data, error, offline, reload } = useLoad('/tasks/plans')
  const act = useAction()
  if (!data) return <Loading error={error} retry={reload} />
  const go = (p, what) => act.run(async () => { try { await post(`/tasks/plans/${p.plan_id}/${what}`) } finally { await reload() } })
  return (
    <Screen reload={reload} offline={offline}>
      {!data.length && <Card style={{ alignItems: 'center', paddingVertical: 30 }}><Icon name="calendar-sync-outline" size={44} color={C.muted} /><T center muted>When a customer asks you to come every week, the request shows here.</T></Card>}
      <Err>{act.error}</Err>
      {data.map((p) => (
        <Card key={p.plan_id} tone={p.status === 'asked' ? 'sun' : undefined}>
          <Row><Icon name={SERVICE_ICONS[p.service_slug] || 'briefcase-outline'} size={26} /><T bold style={{ flex: 1 }}>{p.service_name}</T><Pill tone={STATE[p.status][1]}>{STATE[p.status][0]}</Pill></Row>
          <Row style={{ flexWrap: 'wrap', gap: 6 }}>{p.weekdays.map((d) => <Pill key={d}>{DAYS[d]}</Pill>)}</Row>
          <T>{p.start}{p.hours ? ` · ${p.hours} h` : ''}</T>
          <T bold color={C.ok}>{`${rupees(p.visit_paise)} a visit`}</T>
          <T raw>{p.customer_name}</T><T raw small muted>{place(p)}</T>
          {!!p.details && <T raw>{p.details}</T>}
          {p.status === 'asked' && <T small bold color={C.warn}>{`Answer by ${when(p.respond_by)}`}</T>}
          {p.next.map((n) => <Pressable key={n.task_id} accessibilityRole="button" onPress={() => router.push(`/job/${n.task_id}`)}><T bold color={C.brand}>{when(n.starts_at)}</T></Pressable>)}
          {p.status === 'asked' && <Row><Btn small style={{ flex: 1 }} busy={act.busy} onPress={() => go(p, 'accept')}>Accept</Btn><Btn small kind="ghost" style={{ flex: 1 }} disabled={act.busy} onPress={() => ask('Decline these regular visits?', 'Decline', () => go(p, 'decline'))}>Decline</Btn></Row>}
          {['active', 'paused'].includes(p.status) && <Btn small kind="bad" disabled={act.busy} onPress={() => ask('End these regular visits? The coming visits are cancelled.', 'End', () => go(p, 'end'))}>End</Btn>}
        </Card>))}
      {data.length > 0 && <T small muted>{'The customer pays you after each visit. If you can\'t make one visit, open it and choose "I can\'t make it".'}</T>}
    </Screen>
  )
}
