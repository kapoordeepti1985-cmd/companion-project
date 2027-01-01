import { router } from 'expo-router'
import { useState } from 'react'
import { Linking } from 'react-native'
import { post, siteSettings, useAction, useUser } from '../lib/api.js'
import { C } from '../lib/theme.js'
import { Btn, Card, Err, Field, H1, H2, Icon, LinkRow, Screen, Select, T } from '../ui/index.jsx'

const TOPICS = [['account', 'My account or documents'], ['companions', 'Becoming a helper'], ['payments', 'Prices and getting paid'], ['safety', 'Safety concern'], ['general', 'Something else']]
export default function Contact() {
  const user = useUser()
  const [f, setF] = useState({ name: '', email: user?.email || '', topic: 'account', message: '' })
  const [tried, setTried] = useState(false)
  const [sent, setSent] = useState(false)
  const act = useAction()
  const mail = siteSettings().support_email || 'info@mera-saathi.com'
  const set = (k) => (x) => setF((v) => ({ ...v, [k]: x }))
  const bad = { name: !f.name.trim() && 'Please fill this in.', email: !/^\S+@\S+\.\S+$/.test(f.email.trim()) && 'Enter a valid email address', message: f.message.trim().length < 10 && 'Write at least 10 letters.' }
  const go = () => {
    setTried(true)
    if (Object.values(bad).some(Boolean)) return
    act.run(async () => { await post('/site/contact', { app: 'companion', name: f.name.trim(), email: f.email.trim(), topic: f.topic, message: f.message.trim() }); setSent(true) })
  }
  return (
    <Screen>
      {sent ? <Card tone="ok" style={{ alignItems: 'center', paddingVertical: 28 }}><Icon name="check-circle" size={60} color={C.ok} /><H1>Thank you!</H1>
        <T center>Your message reached our team. We reply by email, usually within two working days.</T><T raw bold>{f.email.trim()}</T><Btn small onPress={() => router.back()}>OK</Btn></Card>
        : <Card style={{ gap: 14 }}>
          <Field label="Your name" maxLength={80} value={f.name} onChangeText={set('name')} autoComplete="name" error={tried && bad.name} />
          <Field label="Email" maxLength={200} value={f.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" error={tried && bad.email} />
          <Select label="What is it about?" value={f.topic} options={TOPICS} onChange={set('topic')} />
          <Field label="Message" multiline maxLength={3000} value={f.message} onChangeText={set('message')} error={tried && bad.message} />
          <Err>{act.error}</Err>
          <Btn busy={act.busy} onPress={go}>Send message</Btn>
        </Card>}
      <Card><H2>Urgent safety problem?</H2><T>If anyone is in danger, call 112 first.</T><Btn small kind="sos" icon="phone" onPress={() => Linking.openURL('tel:112')}>Call 112</Btn></Card>
      <Card style={{ paddingVertical: 2 }}>
        <LinkRow icon="email-outline" title={mail} onPress={() => Linking.openURL(`mailto:${mail}`)} />
        <LinkRow icon="gavel" title="Complaints" onPress={() => router.push('/legal/grievance')} last />
      </Card>
    </Screen>
  )
}
