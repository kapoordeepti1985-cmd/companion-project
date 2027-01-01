import { router } from 'expo-router'
import { Pressable } from 'react-native'
import { useLoad } from '../lib/api.js'
import { when } from '../lib/words.js'
import { Card, H2, Loading, Row, Screen, Stars, T } from '../ui/index.jsx'
import { RateHelper } from '../ui/Rate.jsx'

export default function MyRatings() {
  const { data, error, offline, reload } = useLoad('/tasks/mine')
  if (!data) return <Loading error={error} retry={reload} />
  const all = data.flatMap((t) => t.helpers.map((h) => ({ t, h })))
  const todo = all.filter(({ t, h }) => t.status === 'completed' && h.my_rating == null), given = all.filter(({ h }) => h.my_rating != null)
  return (
    <Screen reload={reload} offline={offline}>
      <T muted>Rate the services you have taken. It helps other customers choose a good helper.</T>
      {!todo.length && !given.length && <Card><T muted center>Nothing to rate yet. A service shows here once it is completed.</T></Card>}
      {todo.map(({ t, h }) => <RateHelper key={t.task_id + h.helper_id} id={t.task_id} h={h} about={`${t.service_name} · ${when(t.starts_at)}`} done={reload} />)}
      {given.length > 0 && <H2>Your ratings</H2>}
      {given.map(({ t, h }) => <Pressable key={t.task_id + h.helper_id} accessibilityRole="button" onPress={() => router.push(`/booking/${t.task_id}`)}><Card><T bold>{t.service_name}</T><Row><T raw>{h.name}</T><Stars n={h.my_rating} /></Row>{!!h.my_review && <T raw small muted>“{h.my_review}”</T>}</Card></Pressable>)}
      <T small muted>Helpers can rate customers too. Only helpers and our team see those ratings.</T>
    </Screen>
  )
}
