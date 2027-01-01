// Someone who signed in with a customer account: this app is for helpers, and the same email can become a helper account.
import { useState } from 'react'
import { phoneOk, phoneText } from '../../../web/shared/format.js'
import { post, setUser, signOut, useAction, useUser } from '../lib/api.js'
import { Birth, GENDERS } from '../ui/Birth.jsx'
import { ask, Btn, Card, Err, Field, Screen, Select, T } from '../ui/index.jsx'
import { Pincode } from '../ui/Pincode.jsx'

export default function StartWorking() {
  const user = useUser()
  const [f, setF] = useState({ gender: '', phone: phoneText(user?.phone), pincode: user?.pincode || '' })
  const [born, setBorn] = useState(['', 'x'])
  const [place, setPlace] = useState(null)
  const [tried, setTried] = useState(false)
  const act = useAction()
  if (!user) return null
  const set = (k) => (x) => setF((v) => ({ ...v, [k]: x }))
  const wrong = (!user.date_of_birth && born[1]) || (!user.gender && !f.gender) || !phoneOk(f.phone) || !place
  const go = () => {
    setTried(true)
    if (!wrong) act.run(async () => setUser((await post('/auth/me/become-helper', { date_of_birth: born[0] || null, gender: f.gender || null, pincode: f.pincode, phone: f.phone })).user))
  }
  return (
    <Screen>
      <Card tone="pale"><T bold>This app is for helpers.</T><T>You are signed in with a customer account:</T><T bold raw>{user.email}</T></Card>
      <T>Earn by helping people near your home. Next, you choose your services and see what you earn for each one.</T>
      <Card style={{ gap: 14 }}>
        {!user.date_of_birth && <Birth onChange={setBorn} tried={tried} />}
        {!user.gender && <Select label="I am" value={f.gender} onChange={set('gender')} options={GENDERS} error={tried && !f.gender && 'Please choose one.'} />}
        <Field label="Your mobile number" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" maxLength={25} placeholder="98765 43210" hint="Customers see it only after you accept their job." error={tried && !phoneOk(f.phone) && 'Enter a 10-digit mobile number.'} />
        <Pincode label="Your pincode" value={f.pincode} onChange={set('pincode')} onPlace={setPlace} error={tried && !place && 'Enter the 6 digits of the pincode.'} />
        <T small muted>You can't book help with it any more. To keep booking too, sign out and register as a helper with another email.</T>
        {tried && wrong && <Err>Please correct what is marked in red above.</Err>}
        <Err>{act.error}</Err>
        <Btn busy={act.busy} onPress={go}>Continue and choose services</Btn>
      </Card>
      <Btn kind="ghost" onPress={() => ask('Sign out?', 'Sign out', signOut)}>Sign out</Btn>
    </Screen>
  )
}
