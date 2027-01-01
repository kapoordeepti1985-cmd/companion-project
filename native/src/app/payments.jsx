// Paid directly: the price of each completed job, because that money never passes through us. Online: what was paid and came back.
import { router } from 'expo-router'
import { Pressable, View } from 'react-native'
import { payOnline, useLoad } from '../lib/api.js'
import { paymentsOf } from '../lib/payments.js'
import { C } from '../lib/theme.js'
import { rupees, when } from '../lib/words.js'
import { Card, Loading, Pill, Row, Screen, T } from '../ui/index.jsx'

export default function Payments() {
  const mine = useLoad('/tasks/mine'), history = useLoad('/payments/history'), wallet = useLoad(payOnline() ? '/wallet/me' : null)
  const reload = () => Promise.all([mine.reload(), history.reload(), wallet.reload()])
  if (!mine.data || !history.data) return <Loading error={mine.error || history.error} retry={reload} />
  const list = paymentsOf(mine.data, history.data.items)
  return (
    <Screen reload={reload} offline={mine.offline}>
      <Card tone="pale"><T bold>Total spent</T><T raw bold color={C.navy} style={{ fontSize: 34, lineHeight: 44 }}>{rupees(list.reduce((n, p) => n + p.spent, 0)) || '₹0'}</T>
        {!!wallet.data && <Row><T style={{ flex: 1 }}>In your wallet</T><T raw bold>{rupees(wallet.data.available_paise) || '₹0'}</T></Row>}
        <T small muted>{payOnline() ? 'You pay online when you book. We hold the money until the job is done.' : 'You pay your helper directly after each job, by UPI or cash. The amounts here are the prices of your completed bookings.'}</T></Card>
      {!list.length && <Card><T muted center>No payments yet.</T></Card>}
      {list.map((p) => <Pressable key={p.key} accessibilityRole={p.to ? 'button' : undefined} disabled={!p.to} onPress={() => router.push(p.to)}><Card style={{ paddingVertical: 12 }}>
        <Row><View style={{ flex: 1 }}><T bold>{p.title}</T><T small muted>{when(p.at)}</T>{!!p.how && <T small>{p.how}</T>}{!!p.ref && <T raw small muted>{p.ref}</T>}</View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}><T raw bold color={p.back ? C.ok : C.text}>{p.back ? '+' : ''}{rupees(p.amount)}</T><Pill tone={p.tone}>{p.status}</Pill></View></Row></Card></Pressable>)}
    </Screen>
  )
}
