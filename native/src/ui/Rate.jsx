// How was the customer? Only other helpers (the stars) and our team see it.
import { useState } from 'react'
import { post, useAction } from '../lib/api.js'
import { Btn, Card, Err, Field, Stars, T } from './index.jsx'

export function Rate({ id, name, about, done }) {
  const [rating, setRating] = useState(0)
  const [body, setBody] = useState('')
  const act = useAction()
  return (
    <Card>
      {!!about && <T small muted>{about}</T>}
      <T bold>{`How was ${name} as a customer?`}</T>
      <Stars n={rating} onChange={setRating} size={38} />
      {rating > 0 && <><Field label="A few words (optional)" multiline maxLength={1000} value={body} onChangeText={setBody} hint="The customer doesn't see this. Helpers see only the stars; our team also reads your words." />
        <Btn busy={act.busy} onPress={() => act.run(async () => { await post(`/tasks/${id}/rate-customer`, { rating, body }); await done() })}>Send rating</Btn></>}
      <Err>{act.error}</Err>
    </Card>
  )
}
