// One booking in a list.
import { router } from 'expo-router'
import { Pressable, View } from 'react-native'
import { C, SERVICE_ICONS } from '../lib/theme.js'
import { bookingStatus, helperNames, rupees, startsAt } from '../lib/words.js'
import { Card, Icon, Pill, Row, T } from './index.jsx'

export default function Booking({ t }) {
  const [text, tone] = bookingStatus(t), who = helperNames(t)
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push(`/booking/${t.task_id}`)}>
      <Card style={{ gap: 6 }}>
        <Row><Icon name={SERVICE_ICONS[t.service_slug] || 'briefcase-outline'} /><T bold style={{ flex: 1 }}>{t.service_name}</T><Icon name="chevron-right" color={C.muted} /></Row>
        <T small muted>{startsAt(t)}</T>
        {!!who && <T small>{`Helper: ${who}`}</T>}
        {!!t.visit_for && <T small>{`For ${t.visit_for.name}`}</T>}
        <Row style={{ justifyContent: 'space-between' }}><View><Pill tone={tone}>{text}</Pill></View><T raw bold>{rupees(t.amount_paise)}</T></Row>
      </Card>
    </Pressable>
  )
}
