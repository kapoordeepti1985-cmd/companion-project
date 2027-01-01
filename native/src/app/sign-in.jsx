// Email → 6-digit code (or password). Only the first time: a short registration. The same rules as the website.
import { router } from 'expo-router'
import { useState } from 'react'
import { Image, Pressable, View } from 'react-native'
import { phoneOk } from '../../../web/shared/format.js'
import { hiring, post, setUser, useAction } from '../lib/api.js'
import { C } from '../lib/theme.js'
import { Birth, GENDERS } from '../ui/Birth.jsx'
import { Btn, Card, Chip, CodeField, Err, Field, H1, Icon, Row, Screen, Select, T } from '../ui/index.jsx'
import LangPick from '../ui/LangPick.jsx'
import { Pincode } from '../ui/Pincode.jsx'

const POINTS = [['hand-coin-outline', 'Joining is free'], ['tag-outline', 'You set your price'], ['map-marker-outline', 'You choose the areas']]
const wrongEmail = (e) => (/^\S+@\S+\.\S+$/.test(e.trim()) ? null : 'Enter a valid email address')

export default function SignIn() {
  const [email, setEmail] = useState('')
  const [step, setStep] = useState('email')   // email, password, code, register
  const [token, setToken] = useState(null)
  return (
    <Screen top key={step === 'register' ? 'register' : 'in'}>{/* the registration begins at its heading, not where the page before was scrolled to */}
      <Row style={{ justifyContent: 'space-between' }}><Row><Image source={require('../../assets/splash.png')} style={{ width: 42, height: 42 }} accessible={false} /><H1 raw>Saathi</H1></Row><LangPick /></Row>
      {step !== 'register' && <View style={{ gap: 8, marginVertical: 8 }}>
        {!hiring() && <Card tone="pale"><T bold style={{ fontSize: 18 }}>Need help at home?</T><T>Choose a service and a helper near you comes to your home.</T><Btn kind="go" icon="calendar-check-outline" onPress={() => router.push('/book')}>Book a helper</Btn></Card>}
        <H1 style={{ fontSize: 30, lineHeight: 42 }}>{hiring() ? 'Become a helper near your home' : 'Sign in, or become a helper'}</H1>
        {POINTS.map(([icon, text]) => <Row key={text}><Icon name={icon} color={C.go} /><T>{text}</T></Row>)}
      </View>}
      {step === 'register' ? <Register email={email} token={token} onBack={() => setStep('email')} />
        : <Card>{step === 'code' ? <Code email={email} onNew={(t) => { setToken(t); setStep('register') }} onStep={setStep} /> : <Email email={email} setEmail={setEmail} withPassword={step === 'password'} onStep={setStep} />}</Card>}
      {step === 'email' && <T small muted center>New or already registered: it is the same. We email you a code, and the code signs you in.</T>}
      <Row style={{ justifyContent: 'center', gap: 22 }}>{[['Terms', '/legal/terms'], ['Privacy', '/legal/privacy'], ['Contact us', '/contact']].map(([text, to]) => <Pressable key={to} accessibilityRole="link" hitSlop={10} onPress={() => router.push(to)}><T small bold color={C.brand}>{text}</T></Pressable>)}</Row>
    </Screen>
  )
}

let devCode = null   // only from a server on a developer's computer
const askCode = async (email) => { devCode = (await post('/auth/otp/request', { app: 'companion', email: email.trim() })).dev_code || null }

function Email({ email, setEmail, withPassword, onStep }) {
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)
  const act = useAction()
  const go = () => {
    setTried(true)
    if (wrongEmail(email) || (withPassword && !password)) return
    act.run(async () => {
      if (withPassword) setUser((await post('/auth/password/login', { app: 'companion', email: email.trim(), password })).user)
      else { await askCode(email); onStep('code') }
    })
  }
  return (
    <>
      <Field label="Email" placeholder="you@example.com" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="username" onSubmitEditing={withPassword ? undefined : go} error={tried && wrongEmail(email)} />
      {withPassword && <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" onSubmitEditing={go} error={tried && !password && 'Please fill this in.'} />}
      <Err>{act.error}</Err>
      <Btn busy={act.busy} onPress={go}>{withPassword ? 'Log in' : 'Email me a code'}</Btn>
      <Btn kind="ghost" small onPress={() => { act.setError(null); setTried(false); onStep(withPassword ? 'email' : 'password') }}>{withPassword ? 'New here, or forgot it? Get a code by email' : 'Use my password instead'}</Btn>
    </>
  )
}

function Code({ email, onNew, onStep }) {
  const [code, setCode] = useState('')
  const [bad, setBad] = useState(null)
  const [again, setAgain] = useState(false)
  const act = useAction()
  const check = (c) => act.run(async () => {
    const r = await post('/auth/otp/verify', { app: 'companion', email: email.trim(), code: c })
    if (r.needs_signup) onNew(r.signup_token); else setUser(r.user)
  })
  const type = (c) => { setCode(c); setBad(null); if (c.length === 6) check(c) }
  return (
    <>
      <T>We sent a 6-digit code to</T><T bold raw style={{ marginTop: -8 }}>{email.trim()}</T>
      <T small muted>If you can't see it, look in your spam folder.</T>
      {devCode && <T small color={C.warn} testID="dev-code">{`Test mode, no email sent. Your code is ${devCode}`}</T>}
      <CodeField length={6} label="Code" value={code} onChangeText={type} autoFocus error={bad} textContentType="oneTimeCode" />
      <Err>{act.error}</Err>
      {again && !act.error && <T small bold color={C.ok}>We sent a new code.</T>}
      <Btn busy={act.busy} onPress={() => (code.length === 6 ? check(code) : setBad('Enter the 6 digits of the code.'))}>Continue</Btn>
      <Btn kind="ghost" small onPress={() => act.run(async () => { await askCode(email); setCode(''); setAgain(true) })}>Send a new code</Btn>
      <Btn kind="ghost" small onPress={() => onStep('email')}>Use another email</Btn>
    </>
  )
}

function Register({ email, token, onBack }) {
  const [customer, setCustomer] = useState(false)
  const [f, setF] = useState({ name: '', gender: '', phone: '', pincode: '' })
  const [born, setBorn] = useState(['', 'x'])
  const [place, setPlace] = useState(null)
  const [tried, setTried] = useState(false)
  const act = useAction()
  const set = (k) => (x) => setF((v) => ({ ...v, [k]: x }))
  const bad = { name: !f.name.trim() && 'Please fill this in.', gender: !customer && !f.gender && 'Please choose one.', phone: !phoneOk(f.phone) && 'Enter a 10-digit mobile number.', pincode: !customer && !place && 'Enter the 6 digits of the pincode.' }
  const wrong = (!customer && born[1]) || Object.values(bad).some(Boolean)
  const go = () => {
    setTried(true)
    if (wrong) return
    if (customer) act.run(async () => setUser((await post('/auth/signup', { signup_token: token, role: 'seeker', adult: true, display_name: f.name.trim(), phone: f.phone })).user))
    else act.run(async () => setUser((await post('/auth/signup', { signup_token: token, role: 'companion', display_name: f.name.trim(), date_of_birth: born[0], gender: f.gender, phone: f.phone, pincode: f.pincode })).user))
  }
  return (
    <>
      <H1>{customer ? 'Create your account' : 'Create your helper account'}</H1>
      <T muted>You fill this in only once. Next time, your email and the code are enough.</T>
      <Card style={{ gap: 14 }}>
        <T small muted raw>{email.trim()}</T>
        {!hiring() && <View style={{ gap: 6 }}><T small bold>I want to</T><Row style={{ flexWrap: 'wrap', gap: 8 }}><Chip on={!customer} onPress={() => setCustomer(false)}>Work as a helper</Chip><Chip on={customer} onPress={() => setCustomer(true)}>Book a helper</Chip></Row></View>}
        <Field label="First name" value={f.name} onChangeText={set('name')} maxLength={40} autoComplete="given-name" error={tried && bad.name} />
        {!customer && <Birth onChange={setBorn} tried={tried} />}
        {!customer && <Select label="I am" value={f.gender} onChange={set('gender')} options={GENDERS} error={tried && bad.gender} />}
        <Field label="Mobile number" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" maxLength={25} placeholder="98765 43210" autoComplete="tel" hint={customer ? 'A helper sees it only after they accept your booking.' : 'Private. A customer sees it only after you accept their job.'} error={tried && bad.phone} />
        {!customer && <Pincode value={f.pincode} onChange={set('pincode')} onPlace={setPlace} error={tried && bad.pincode} />}
        <T small muted>You must be 18 or older. By continuing you agree to the community rules.</T>
        {tried && wrong && <Err>Please correct what is marked in red above.</Err>}
        <Err>{act.error}</Err>
        <Btn busy={act.busy} onPress={go}>Create my account</Btn>
        <Btn kind="ghost" small onPress={onBack}>I have an account with another email</Btn>
      </Card>
    </>
  )
}
