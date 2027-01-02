// "Finish your registration": the steps with their ticks. They can stop after any step and go on later from here.
import { router } from 'expo-router'
import { View } from 'react-native'
import { nextStep, useSteps } from '../lib/registration.js'
import { C } from '../lib/theme.js'
import { Btn, Card, H2, Icon, Row, T } from './index.jsx'

export default function Steps({ missing }) {
  const next = nextStep(missing), steps = useSteps() || []
  if (!next) return missing?.length ? (   // a step that came after this version of the app
    <Card tone="sun"><H2>Finish your registration</H2><T>One more step is needed. Please update the app. Or finish on our website: sign in there with the same email.</T></Card>
  ) : null
  return (
    <Card tone="sun" style={{ gap: 14 }}>
      <H2>Finish your registration</H2>
      <T>We can check and approve you only when all steps are done.</T>
      {steps.map(([key, icon, title]) => {
        const done = !missing.includes(key)
        return <Row key={key}><Icon name={done ? 'check-circle' : icon} color={done ? C.ok : key === next[0] ? C.brand : C.muted} />
          <View style={{ flex: 1 }}><T bold={key === next[0]} muted={!done && key !== next[0]}>{title}</T></View>{done && <T small bold color={C.ok}>Done</T>}</Row>
      })}
      <Btn onPress={() => router.push(next[3])}>Continue registration</Btn>
    </Card>
  )
}
export function StepOf({ step, missing }) {
  const steps = useSteps()
  if (!steps || !missing?.includes(step)) return null
  return <T small bold color={C.brand}>{`Registration: step ${steps.findIndex(([k]) => k === step) + 1} of ${steps.length}`}</T>
}
