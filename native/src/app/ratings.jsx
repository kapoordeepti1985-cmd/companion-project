import { useLoad } from '../lib/api.js'
import { C } from '../lib/theme.js'
import { when } from '../lib/words.js'
import { Card, H2, Loading, Row, Screen, Stars, T } from '../ui/index.jsx'
import { Rate } from '../ui/Rate.jsx'

export default function Ratings() {
  const { data: d, error, offline, reload } = useLoad('/tasks/jobs/ratings')
  if (!d) return <Loading error={error} retry={reload} />
  const todo = d.jobs.filter((j) => j.gave_rating == null), done = d.jobs.filter((j) => j.rating != null || j.gave_rating != null)
  return (
    <Screen reload={reload} offline={offline}>
      <Card style={{ alignItems: 'center', paddingVertical: 22 }}>
        {d.ratings ? <><T raw bold color={C.navy} style={{ fontSize: 44, lineHeight: 54 }}>{d.rating}</T><Stars n={Math.round(d.rating)} size={28} />
          <T center muted>{`From ${d.ratings} ratings. Customers see it when they choose a helper.`}</T></> : <T center muted>No ratings yet. Customers can rate you once a job is completed.</T>}
      </Card>
      {todo.length > 0 && <H2>Rate your customers</H2>}
      {todo.map((j) => <Rate key={j.task_id} id={j.task_id} name={j.customer_name || 'the customer'} about={`${j.service_name} · ${when(j.starts_at)}`} done={reload} />)}
      {done.length > 0 && <H2>Your completed jobs</H2>}
      {done.map((j) => <Card key={j.task_id}>
        <T bold>{j.service_name}</T><T small muted>{when(j.starts_at)}</T>
        {j.rating != null ? <><Row><T raw bold>{j.customer_name}</T><Stars n={j.rating} /></Row>{!!j.review && <T raw>“{j.review}”</T>}</> : <T small muted>The customer hasn't rated you yet.</T>}
        {j.gave_rating != null && <Row><T small muted>You gave</T><Stars n={j.gave_rating} size={16} /></Row>}
      </Card>)}
    </Screen>
  )
}
