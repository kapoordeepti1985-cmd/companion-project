import { router, useFocusEffect } from 'expo-router'
import { useCallback } from 'react'
import { Pressable } from 'react-native'
import { useLoad } from '../../lib/api.js'
import { C, SERVICE_ICONS } from '../../lib/theme.js'
import { rupees, startsAt, STATUS } from '../../lib/words.js'
import { Btn, Card, H1, H2, Icon, Loading, Pill, Row, Screen, T } from '../../ui/index.jsx'

const OVER = ['completed', 'cancelled', 'expired']
export default function Jobs() {
  const { data, error, offline, reload } = useLoad('/tasks/jobs/mine')
  useFocusEffect(useCallback(() => { reload() }, [reload]))
  if (!data) return <Loading error={error} retry={reload} />
  const now = data.filter((t) => !OVER.includes(t.status)).reverse(), old = data.filter((t) => OVER.includes(t.status))   // the next one first
  const row = (t) => (
    <Pressable key={t.task_id} accessibilityRole="button" onPress={() => router.push(`/job/${t.task_id}`)}>
      <Card>
        <Row><Icon name={SERVICE_ICONS[t.service_slug] || 'briefcase-outline'} size={26} /><T bold style={{ flex: 1 }}>{t.service_name}</T><Icon name="chevron-right" color={C.muted} /></Row>
        <T small muted>{startsAt(t)}</T>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><Pill tone={STATUS[t.status]?.[1]}>{STATUS[t.status]?.[0] || t.status}</Pill><T bold color={C.ok}>{rupees(t.my_share_paise)}</T></Row>
      </Card>
    </Pressable>
  )
  return (
    <Screen top reload={reload} offline={offline}>
      <H1>My jobs</H1>
      {!data.length && <Card style={{ alignItems: 'center', paddingVertical: 30 }}><Icon name="calendar-blank-outline" size={44} color={C.muted} /><T center muted>You haven't taken a task yet.</T><Btn small kind="ghost" onPress={() => router.navigate('/')}>See tasks near you</Btn></Card>}
      {now.map(row)}
      {old.length > 0 && <H2>Finished and cancelled</H2>}
      {old.map(row)}
    </Screen>
  )
}
