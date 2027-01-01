import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { ScrollView } from 'react-native'
import { hiring, useLoad } from '../../lib/api.js'
import { C } from '../../lib/theme.js'
import { LIVE } from '../../lib/words.js'
import Booking from '../../ui/Booking.jsx'
import { Btn, Card, Chip, H1, Icon, Loading, Screen, T } from '../../ui/index.jsx'

const GROUPS = [['All', () => true], ['Active', (t) => LIVE.includes(t.status)], ['Completed', (t) => t.status === 'completed'], ['Cancelled', (t) => ['cancelled', 'expired'].includes(t.status)]]
export default function Bookings() {
  const { data, error, offline, reload } = useLoad('/tasks/mine')
  const [g, setG] = useState(0)
  useFocusEffect(useCallback(() => { reload() }, [reload]))
  if (!data) return <Loading error={error} retry={reload} />
  const list = data.filter(GROUPS[g][1])
  return (
    <Screen top reload={reload} offline={offline}>
      <H1>My bookings</H1>
      {data.length > 0 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>{GROUPS.map(([name], i) => <Chip key={name} on={i === g} onPress={() => setG(i)}>{name}</Chip>)}</ScrollView>}
      {!list.length && <Card style={{ alignItems: 'center', paddingVertical: 30 }}><Icon name="calendar-blank-outline" size={44} color={C.muted} /><T muted>{data.length ? 'Nothing here.' : 'No bookings yet.'}</T>{!hiring() && <Btn small onPress={() => router.push('/book')}>Book a helper</Btn>}</Card>}
      {list.map((t) => <Booking key={t.task_id} t={t} />)}
    </Screen>
  )
}
