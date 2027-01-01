import { useState } from 'react'
import { View } from 'react-native'
import { useAction } from '../lib/api.js'
import { useAlerts } from '../lib/alerts.js'
import { C } from '../lib/theme.js'
import { Btn, Card, Err, Icon, Row, T } from './index.jsx'

export default function AlertsCard() {
  const a = useAlerts(), act = useAction()
  const [tried, setTried] = useState(false)
  if (!a.state || a.state === 'none') return null
  if (a.state === 'on') return (
    <Card style={{ paddingVertical: 10 }}>
      <Row><Icon name="bell-ring" color={C.ok} /><T bold color={C.ok} style={{ flex: 1 }}>Job alerts are on</T>
        <Btn small kind="ghost" busy={act.busy} onPress={() => act.run(async () => { await a.test(); setTried(true) })}>Try it</Btn><Btn small kind="ghost" disabled={act.busy} onPress={() => act.run(a.turnOff)}>Turn off</Btn></Row>
      {tried && <T small>{'Lock your phone now. The alert comes in a few seconds. If you hear nothing, check the sound and "Do not disturb".'}</T>}
      <Err>{act.error}</Err>
    </Card>
  )
  return (
    <Card tone="sun">
      <Row><Icon name="bell-ring" color={C.go} size={30} /><View style={{ flex: 1 }}><T bold style={{ fontSize: 18 }}>Turn on job alerts</T></View></Row>
      <T>Your phone rings at once when a customer near you needs help, even when the app is closed. The first helper to accept gets the job.</T>
      {a.state === 'ask' ? <Btn kind="go" busy={act.busy} onPress={() => act.run(a.turnOn)}>Turn on alerts</Btn> : <Btn kind="go" onPress={a.settings}>Open the phone's settings</Btn>}
      <Err>{act.error}</Err>
    </Card>
  )
}
