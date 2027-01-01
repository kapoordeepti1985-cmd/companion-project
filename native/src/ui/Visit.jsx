// Parts of a visit that the customer and their family see.
import { Linking, View } from 'react-native'
import { C } from '../lib/theme.js'
import { when } from '../lib/words.js'
import { Btn, Card, Icon, Row, T } from './index.jsx'

export const Checks = ({ list }) => (list || []).map((c) => <Row key={c.kind}><Icon name="card-account-details-outline" size={18} color={C.ok} /><T small color={C.ok} style={{ flex: 1 }}>{`${c.label} passed`}</T></Row>)

const WHO = { customer: 'SOS pressed by the customer', helper: 'SOS pressed by the helper', family: 'SOS pressed by a family member' }
export function Alerts({ list }) {
  if (!list?.length) return null
  const a = list[list.length - 1]
  return <Card style={{ borderColor: C.bad, borderWidth: 2 }}><T bold color={C.bad}>{WHO[a.who]}</T><T small>{when(a.at)}</T><T>Call them now. If anyone is in danger, call 112.</T><Btn small kind="sos" icon="phone" onPress={() => Linking.openURL('tel:112')}>Call 112</Btn></Card>
}

const MOOD = { good: 'In good spirits', okay: 'Okay', low: 'Seemed low' }
const MEAL = { yes: 'Ate a meal', no: "Didn't eat", not_sure: 'Meal: not sure' }
const MEDS = { yes: 'Took the medicines due', no: "Didn't take the medicines due", not_sure: 'Medicines: not sure' }
export function Wellbeing({ w }) {
  if (!w) return null
  const list = [['emoticon-outline', MOOD[w.mood]], ['silverware-fork-knife', MEAL[w.meal]], ['pill', MEDS[w.medicines]]].filter(([, x]) => x)
  return (
    <View style={{ gap: 6 }}>
      {list.map(([icon, x]) => <Row key={icon}><Icon name={icon} size={19} color={C.muted} /><T>{x}</T></Row>)}
      {!!w.concern && <Card tone="sun"><T small bold>Please note</T><T raw>{w.concern}</T></Card>}
      <T small muted>What the helper noticed, not a medical check.</T>
    </View>
  )
}
