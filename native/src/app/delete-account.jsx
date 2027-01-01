// The stores require a way to ask for this inside the app. The account is closed at once; an admin then deletes the data.
import { useState } from 'react'
import { api, signOut, useAction, useLoad } from '../lib/api.js'
import { Btn, Card, Err, Field, Loading, Screen, T } from '../ui/index.jsx'

export default function DeleteAccount() {
  const { data, error, reload } = useLoad('/auth/me/deletion-check')
  const [reason, setReason] = useState('')
  const [typed, setTyped] = useState('')
  const act = useAction()
  if (!data) return <Loading error={error} retry={reload} />
  if (!data.can_delete) return <Screen><Card><T bold>First, please settle these:</T>{data.blockers.map((b) => <T key={b}>{b}</T>)}</Card></Screen>
  return (
    <Screen>
      <Card style={{ gap: 14 }}>
        <T>Your account is deactivated straight away and our team deletes it, usually within 7 days.</T>
        <T small muted>You are signed out on every device and can't sign in again. We email you when your data is deleted. Records of past bookings are kept as the law requires, without your name.</T>
        <Field label="Why are you leaving? (optional)" multiline maxLength={500} value={reason} onChangeText={setReason} />
        <Field label="Type DELETE to confirm" value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} />
        <Err>{act.error}</Err>
        <Btn kind="bad" busy={act.busy} disabled={typed.trim().toUpperCase() !== 'DELETE'} onPress={() => act.run(async () => { await api('DELETE', '/auth/me', { confirm: typed, reason: reason.trim() || null }); await signOut() })}>Deactivate and ask to delete</Btn>
      </Card>
    </Screen>
  )
}
