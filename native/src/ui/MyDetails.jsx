// Address and password, the same for helpers and customers.
import { useState } from 'react'
import { post, put, setUser, useAction, useUser } from '../lib/api.js'
import { C } from '../lib/theme.js'
import { Btn, Card, CodeField, Err, Field, H2, Row, T } from './index.jsx'
import { Pincode } from './Pincode.jsx'

export function Address() {
  const user = useUser()
  const [f, setF] = useState(null)
  const [place, setPlace] = useState(null)
  const [tried, setTried] = useState(false)
  const act = useAction()
  const now = [user.address_line, user.district, user.state, user.pincode].filter(Boolean).join(', ')
  const save = () => { setTried(true); if (place) act.run(async () => { setUser({ ...user, ...await put('/auth/me/address', { pincode: f.pincode, address_line: f.line.trim() }) }); setF(null); setTried(false) }) }
  return (
    <Card style={{ gap: 12 }}>
      <H2>Address</H2>
      <T small muted>Private. Never shown on your profile.</T>
      {!f ? <>{now ? <T raw>{now}</T> : <T muted>No address added yet.</T>}<Btn small kind="ghost" onPress={() => setF({ pincode: user.pincode || '', line: user.address_line || '' })}>{now ? 'Change' : 'Add'}</Btn></> : <>
        <Pincode value={f.pincode} onChange={(pincode) => setF((x) => ({ ...x, pincode }))} onPlace={setPlace} error={tried && !place && 'Enter the 6 digits of the pincode.'} />
        <Field label="House, street, area (optional)" maxLength={200} value={f.line} onChangeText={(line) => setF((x) => ({ ...x, line }))} autoComplete="street-address" />
        <Row><Btn small kind="ghost" style={{ flex: 1 }} onPress={() => setF(null)}>Cancel</Btn><Btn small style={{ flex: 1 }} busy={act.busy} onPress={save}>Save address</Btn></Row>
      </>}
      <Err>{act.error}</Err>
    </Card>
  )
}

export function Password() {
  const user = useUser()
  const [f, setF] = useState(null)   // { code, password, dev }
  const [saved, setSaved] = useState(false)
  const [tried, setTried] = useState(false)
  const act = useAction()
  if (user.admin) return null   // admin accounts sign in with a code only
  const start = () => act.run(async () => { const r = await post('/auth/otp/request', { app: 'companion', email: user.email }); setSaved(false); setTried(false); setF({ code: '', password: '', dev: r.dev_code }) })
  const save = () => {
    setTried(true)
    if (f.code.length !== 6 || f.password.length < 8) return
    act.run(async () => { setUser((await put('/auth/me/password', { code: f.code, password: f.password })).user); setF(null); setSaved(true) })
  }
  return (
    <Card style={{ gap: 12 }}>
      <H2>Password</H2>
      {saved && <T bold color={C.ok}>Password saved. Other devices have been signed out.</T>}
      {!f ? <><T muted>{user.has_password ? 'You can log in with your password or with a code by email.' : 'You log in with a code by email. Set a password if you find that easier.'}</T>
        <Btn small kind="ghost" busy={act.busy} onPress={start}>{user.has_password ? 'Change password' : 'Set a password'}</Btn></> : <>
        <T>We sent a 6-digit code to</T><T bold raw style={{ marginTop: -8 }}>{user.email}</T>
        {f.dev && <T small color={C.warn}>{`Test mode, no email sent. Your code is ${f.dev}`}</T>}
        <CodeField length={6} label="Code" value={f.code} onChangeText={(code) => setF({ ...f, code })} error={tried && f.code.length !== 6 && 'Enter the 6 digits of the code.'} />
        <Field label="New password" secureTextEntry autoCapitalize="none" autoComplete="new-password" maxLength={200} value={f.password} onChangeText={(password) => setF({ ...f, password })} hint="At least 8 characters." error={tried && f.password.length < 8 && 'At least 8 characters.'} />
        <Row><Btn small kind="ghost" style={{ flex: 1 }} onPress={() => setF(null)}>Cancel</Btn><Btn small style={{ flex: 1 }} busy={act.busy} onPress={save}>Save password</Btn></Row>
      </>}
      <Err>{act.error}</Err>
    </Card>
  )
}
