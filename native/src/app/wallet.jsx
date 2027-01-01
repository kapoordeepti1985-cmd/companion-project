// Only while customers pay online (Admin → Features). Otherwise the customer pays the helper directly.
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { post, useAction, useLoad } from '../lib/api.js'
import { C } from '../lib/theme.js'
import { rupees, when } from '../lib/words.js'
import { Btn, Card, Err, Field, H2, Icon, Loading, Row, Screen, T } from '../ui/index.jsx'

const KINDS = { task_earning: 'Task earning', payout: 'Sent to your bank', payout_reversed: 'Payout failed, money put back', admin: 'Adjusted by admin' }
const money = (p) => rupees(p) || '₹0'
export default function Wallet() {
  const { data: w, error, offline, reload } = useLoad('/wallet/me')
  if (!w) return <Loading error={error} retry={reload} />
  return (
    <Screen reload={reload} offline={offline}>
      <Card tone="ok"><T bold>You can withdraw now</T><T raw bold color={C.ok} style={{ fontSize: 36, lineHeight: 46 }}>{money(w.available_paise)}</T><T small muted>From completed jobs, after our fee</T></Card>
      <Card><T bold>Yours after the job is done</T><T raw bold style={{ fontSize: 26, lineHeight: 36 }}>{money(w.locked_paise)}</T><T small muted>Paid by the customer. Unlocks when you enter their happy code</T>
        {(w.locked || []).map((j) => <Pressable key={j.task_id} accessibilityRole="button" onPress={() => router.push(`/job/${j.task_id}`)}><Row><Icon name="lock-outline" /><View style={{ flex: 1 }}><T bold>{j.title}</T><T small muted>{when(j.starts_at)}</T></View><T raw bold>{money(j.amount_paise)}</T></Row></Pressable>)}</Card>
      <Withdraw w={w} done={reload} />
      <H2>Wallet history</H2>
      {!w.ledger?.length && <T muted>Nothing yet.</T>}
      {(w.ledger || []).map((e) => <Card key={e.entry_id} style={{ paddingVertical: 12 }}><Row><View style={{ flex: 1 }}><T bold>{KINDS[e.kind] || 'Other'}</T><T small muted>{when(e.created_at)}</T>{!!e.note && <T raw small muted>{e.note}</T>}</View>
        <T raw bold color={e.amount_paise > 0 ? C.ok : C.text}>{e.amount_paise > 0 ? '+' : '−'}{money(Math.abs(e.amount_paise || 0))}</T></Row></Card>)}
    </Screen>
  )
}

function Withdraw({ w, done }) {
  const { data: bank, error } = useLoad('/payments/payout-account')
  const [v, setV] = useState('')
  const [bad, setBad] = useState(null)
  const [said, setSaid] = useState(null)
  const act = useAction()
  if (!bank) return <Err>{error}</Err>
  const min = w.min_withdraw_paise, paise = Math.round(Number(v) * 100)
  const go = () => {
    if (!(paise >= min && paise <= w.available_paise)) { setBad(`Enter a number between ${min / 100} and ${w.available_paise / 100}.`); return }
    act.run(async () => {
      const r = await post('/wallet/withdraw', { amount_paise: paise })
      setSaid(r.razorpay_status === 'checking' ? `Your withdrawal of ${rupees(paise)} is being checked with the bank. If it doesn't go through, the money comes back to your wallet.` : `${rupees(paise)} is on its way to ••••${bank.account_last4}. It usually arrives within a few hours.`)
      setV(''); await done()
    })
  }
  return (
    <Card>
      <H2>Withdraw to your bank</H2>
      {!bank.bank_added ? <><T>Add your bank account first.</T><Btn small kind="ghost" onPress={() => router.push('/papers')}>Add</Btn></>
        : w.available_paise < min ? <T muted>{`You can withdraw once you have ${rupees(min)} or more.`}</T> : <>
          <T raw small muted>{bank.holder_name} ••••{bank.account_last4}</T>
          <Field label="Amount (₹)" keyboardType="decimal-pad" value={v} onChangeText={(x) => { setV(x.replace(/[^\d.]/g, '')); setBad(null) }} error={bad} />
          <Row><Btn small kind="ghost" style={{ flex: 1 }} onPress={() => setV(String(w.available_paise / 100))}>All of it</Btn><Btn small style={{ flex: 1 }} busy={act.busy} onPress={go}>Withdraw</Btn></Row></>}
      {!!said && <T bold color={C.ok}>{said}</T>}
      <Err>{act.error}</Err>
    </Card>
  )
}
