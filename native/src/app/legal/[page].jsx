import { Stack, useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import { useLang } from '../../lib/i18n.js'
import { legalPage } from '../../lib/legal.js'
import { Card, H1, H2, Screen, T } from '../../ui/index.jsx'

export default function Legal() {
  const { page } = useLocalSearchParams()
  const doc = legalPage(page)
  const hindi = useLang() === 'hi'
  if (!doc) return <Screen><T>This page is not here.</T></Screen>
  return (
    <Screen>
      <Stack.Screen options={{ title: '' }} />
      <H1 raw>{doc.title}</H1>
      {hindi && <Card tone="sun"><T>This page is in English for now.</T></Card>}
      {doc.body.map(([h, t]) => <View key={h} style={{ gap: 4 }}><H2 raw>{h}</H2><T raw selectable>{t}</T></View>)}
    </Screen>
  )
}
