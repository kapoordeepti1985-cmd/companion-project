// The selfie check: a live photo with a pose that the server chooses.
import { useState } from 'react'
import { get, upload, useAction, useLoad } from '../lib/api.js'
import { asFile } from '../lib/photo.js'
import { C } from '../lib/theme.js'
import { Btn, Card, Err, H2, Icon, Row, T } from './index.jsx'
import { PhotoButtons } from './Photo.jsx'

export default function Selfie({ verified, approved, onSent }) {
  const { data, reload } = useLoad('/verification/me')
  const [pose, setPose] = useState(null)
  const act = useAction()
  if (verified) return <Card tone="ok"><Row><Icon name="check-decagram" color={C.ok} size={30} /><T bold color={C.ok}>Selfie verified</T></Row></Card>
  const waiting = data?.status === 'pending'
  return (
    <Card>
      <H2>Selfie check</H2>
      {waiting ? <T>Your selfie is waiting for review.</T> : <>
        <T>{approved ? 'Take a live selfie doing a pose. We need it to check who you are.' : "Take a live selfie doing a pose. It's needed for approval."}</T>
        {data?.status === 'rejected' && <T color={C.bad}>{data.reason ? `Your last selfie wasn't approved: ${data.reason}. You can try again.` : "Your last selfie wasn't approved. You can try again."}</T>}
        {!pose ? <Btn small busy={act.busy} onPress={() => act.run(async () => setPose((await get('/verification/challenge')).challenge))}>Start the selfie check</Btn> : <>
          <Card tone="sun"><T small bold>Your pose:</T><T bold style={{ fontSize: 19, lineHeight: 27 }}>{pose}</T></Card>
          <T small muted>Your whole face in good light, no sunglasses. Do the pose while you take the photo.</T>
          <PhotoButtons shape="selfie" title="Selfie check" pose={pose} onPhotos={async ([p]) => { await upload('/verification/selfie', { challenge: pose, file: await asFile(p) }); setPose(null); await (onSent || reload)() }} />
        </>}
      </>}
      <T small muted>Only our team sees the selfie. It is deleted after the check.</T>
      <Err>{act.error}</Err>
    </Card>
  )
}
