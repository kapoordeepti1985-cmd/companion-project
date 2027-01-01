// SOS during a visit: first the phone number, then an alert to everyone on the visit and our team.
import * as Location from 'expo-location'
import { useState } from 'react'
import { Linking, View } from 'react-native'
import { post, useAction } from '../lib/api.js'
import { C } from '../lib/theme.js'
import { Btn, Card, Err, Row, Sheet, T } from './index.jsx'

const call = (n) => Linking.openURL(`tel:${n}`)
export default function Sos({ id }) {
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState(false)
  const act = useAction()
  const where = async () => {   // never holds the alert up: without an answer in 5 seconds it goes without the place
    try {
      if (!(await Location.requestForegroundPermissionsAsync()).granted) return null
      return (await Promise.race([Location.getCurrentPositionAsync({}), new Promise((r) => setTimeout(r, 5000))]))?.coords || null
    } catch { return null }
  }
  const send = () => act.run(async () => { const c = await where(); await post(`/tasks/${id}/sos`, { lat: c?.latitude ?? null, lon: c?.longitude ?? null }); setSent(true) })
  return (
    <>
      <Btn kind="sos" icon="alert-octagon-outline" onPress={() => { setSent(false); setOpen(true) }}>SOS</Btn>
      <Sheet open={open} onClose={() => setOpen(false)} title="Is someone in danger?">
        <View style={{ gap: 12 }}>
          <T><T bold>Call 112 first.</T> <T>We can't send an ambulance or the police.</T></T>
          <Row><Btn kind="sos" style={{ flex: 1 }} onPress={() => call('112')}>Call 112</Btn><Btn kind="bad" style={{ flex: 1 }} onPress={() => call('108')}>Ambulance 108</Btn></Row>
          {sent ? <Card tone="ok"><T bold color={C.ok}>Alert sent</T></Card> : <Btn kind="ghost" busy={act.busy} onPress={send}>Then alert everyone on this visit</Btn>}
          <Err>{act.error}</Err>
        </View>
      </Sheet>
    </>
  )
}
