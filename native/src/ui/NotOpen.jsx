// Only hiring helpers for now: booking opens area by area. The customer leaves a pincode and is told when it opens there.
import { useState } from 'react'
import { post, useAction, useUser } from '../lib/api.js'
import { C } from '../lib/theme.js'
import { Btn, Card, Err, H2, T } from './index.jsx'
import { Pincode } from './Pincode.jsx'

export default function NotOpen() {
  const [pincode, setPincode] = useState(useUser()?.pincode || '')
  const [place, setPlace] = useState(null)
  const [tried, setTried] = useState(false)
  const [asked, setAsked] = useState(false)
  const act = useAction()
  const go = () => { setTried(true); if (place) act.run(async () => { await post('/service-area/requests', { pincode }); setAsked(true) }) }
  return (
    <Card tone="sun" style={{ gap: 12 }}>
      <H2>Booking opens soon</H2>
      <T>We are adding helpers first, so that someone can come when you book. Then booking opens area by area.</T>
      {asked ? <T bold color={C.ok}>{`Thank you. We tell you by email when booking opens at ${pincode}.`}</T> : <>
        <Pincode label="Your pincode" value={pincode} onChange={setPincode} onPlace={setPlace} error={tried && !place && 'Enter the 6 digits of the pincode.'} />
        <Err>{act.error}</Err><Btn small busy={act.busy} onPress={go}>Tell me when it opens</Btn></>}
    </Card>
  )
}
