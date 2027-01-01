// Stars and a few words: the helper about the customer (only other helpers and our team see it), and the customer about the helper.
import { useState } from 'react'
import { post, useAction } from '../lib/api.js'
import { Btn, Card, Err, Field, Stars, T } from './index.jsx'

export const Rate = ({ id, ...p }) => <StarForm {...p} title={`How was ${p.name} as a customer?`} hint="The customer doesn't see this. Helpers see only the stars; our team also reads your words." send={(x) => post(`/tasks/${id}/rate-customer`, x)} />
export const RateHelper = ({ id, h, ...p }) => <StarForm {...p} title={`How was ${h.name}?`} hint="Your helper can read this." send={(x) => post(`/tasks/${id}/review`, { helper_id: h.helper_id, ...x })} />

function StarForm({ title, hint, about, send, done }) {
  const [rating, setRating] = useState(0)
  const [body, setBody] = useState('')
  const act = useAction()
  return (
    <Card>
      {!!about && <T small muted>{about}</T>}
      <T bold>{title}</T>
      <Stars n={rating} onChange={setRating} size={38} />
      {rating > 0 && <><Field label="A few words (optional)" multiline maxLength={1000} value={body} onChangeText={setBody} hint={hint} />
        <Btn busy={act.busy} onPress={() => act.run(async () => { await send({ rating, body }); await done() })}>Send rating</Btn></>}
      <Err>{act.error}</Err>
    </Card>
  )
}
