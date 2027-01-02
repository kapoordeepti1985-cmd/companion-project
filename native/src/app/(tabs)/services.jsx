// What the helper offers: services with their own price, the areas they can work in, and a few words about them. The first
// time it also asks when they can work, and sends everything for approval.
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { phoneOk, phoneText } from '../../../../web/shared/format.js'
import { payOnline, put, setUser, useAction, useLoad, useUser } from '../../lib/api.js'
import { loadBoard } from '../../lib/board.js'
import { addNames } from '../../lib/i18n.js'
import { nextStep } from '../../lib/registration.js'
import { C, SERVICE_ICONS } from '../../lib/theme.js'
import { timesWrong, toForm, toServer } from '../../lib/times.js'
import { howLong, rupees } from '../../lib/words.js'
import { Btn, Card, Err, Field, H1, H2, Icon, Loading, Pill, Row, Screen, T, Tick } from '../../ui/index.jsx'
import { Pincode } from '../../ui/Pincode.jsx'
import { StepOf } from '../../ui/Steps.jsx'
import { Times } from '../../ui/Times.jsx'

const MOST = 10
const first = (d, user) => ({
  skills: d.profile?.skills || [], other: !!d.profile?.other_service, otherName: d.profile?.other_service || '',
  rupees: Object.fromEntries(d.services.map((s) => [s.slug, String((d.prices[s.slug] ?? s.price_paise) / 100)])),
  pincode: d.profile?.pincode || user?.pincode || '', regions: d.regions.filter((r) => r.pincode !== d.profile?.pincode),
  phone: phoneText(d.phone), about: d.profile?.about || '', college: d.profile?.college || '', times: toForm(d.availability),
})

export default function Services() {
  const user = useUser()
  const { data: d, error, offline, reload, put: keep } = useLoad('/helpers/me')
  const [f, setF] = useState(null)
  const [home, setHome] = useState(undefined)
  const [tried, setTried] = useState(false)
  const act = useAction()
  useEffect(() => { if (d) addNames(d.services) }, [d])
  if (!d) return <Loading error={error} retry={reload} />
  const v = f || first(d, user), isNew = !d.profile, steps = isNew && !!d.registration_missing   // more steps follow
  const set = (patch) => setF((x) => ({ ...(x || v), ...patch }))
  const chosen = d.services.filter((s) => v.skills.includes(s.slug) && !s.for_business)
  const priceWrong = (s) => { const n = Number(v.rupees[s.slug]) * 100; return !(n >= s.min_price_paise && n <= s.max_price_paise) && `Enter a number between ${s.min_price_paise / 100} and ${s.max_price_paise / 100}.` }
  const bad = {
    none: !v.skills.length && !v.other && 'Tick at least one service you can do.', other: v.other && v.otherName.replace(/[^\p{L}]/gu, '').length < 2 && 'Please fill this in.',
    price: chosen.some(priceWrong), home: !home && 'Enter the 6 digits of the pincode.', phone: !phoneOk(v.phone) && 'Enter a 10-digit mobile number.', times: isNew && timesWrong(v.times),
  }
  const wrong = Object.values(bad).some(Boolean)
  const save = () => {
    setTried(true)
    if (wrong) return
    act.run(async () => {
      if (v.phone !== phoneText(d.phone)) setUser({ ...user, ...await put('/auth/me/phone', { phone: v.phone }) })
      const saved = await put('/helpers/me', { skills: v.skills, other_service: v.other ? v.otherName.trim() : '', pincode: v.pincode, work_pincodes: v.regions.map((r) => r.pincode), college: v.college, about: v.about,
        prices: Object.fromEntries(chosen.map((s) => [s.slug, Math.round(Number(v.rupees[s.slug]) * 100)])), ...(isNew && { availability: toServer(v.times) }) })
      keep(saved)
      setF(null); setTried(false); loadBoard()
      const next = nextStep(saved.registration_missing)
      router.push(next ? next[3] : saved.registration_missing?.length ? '/' : '/thanks')
    })
  }
  const groups = [...new Set(d.services.map((s) => s.category_name))]
  const fee = payOnline() ? d.fee_percent : 0
  return (
    <Screen top reload={f ? undefined : reload} offline={offline} footer={(isNew || f) && <>
      {tried && wrong && <T small bold center color={C.bad}>Please correct what is marked in red above.</T>}
      <Err>{act.error}</Err>
      <Btn busy={act.busy} onPress={save}>{steps ? 'Save and continue' : isNew ? 'Send for approval' : 'Save'}</Btn></>}>
      <H1>{isNew ? 'Which services do you want to provide?' : 'My services'}</H1>
      {steps && <StepOf step="services" missing={d.registration_missing} />}
      {steps ? <T muted>Tick every service you can do and set your price. Then choose the regions and times you can work. After this we ask for your ID, your PAN and a selfie.</T> : isNew ? <T muted>Tick every service you can do and set your price. Then choose the regions and times you can work, and send it for approval.</T>
        : <Row style={{ flexWrap: 'wrap' }}><Pill tone={d.profile.status === 'approved' ? 'ok' : 'sun'}>{{ approved: 'Approved', pending: d.registration_missing?.length ? 'Registration not finished' : 'Approval pending', paused: 'Paused', rejected: 'Not approved' }[d.profile.status]}</Pill>{d.trust.rating != null && <Pill tone="grey">{`★ ${d.trust.rating}`}</Pill>}<Pill tone="grey">{`${d.trust.tasks_done} tasks done`}</Pill></Row>}
      {fee > 0 ? <Card tone="pale"><T small>{`Tick a service to set your price. You can change it any time; bookings already made keep their price. We keep ${fee}% of what the customer pays, and the rest is yours.`}</T></Card>
        : <Card tone="ok"><T bold color={C.ok}>It's free for now: you keep the full amount.</T><T small>The customer pays you directly when the service is complete. A fee may come later, and we'll tell you before it starts.</T></Card>}
      {tried && bad.none && <Err>{bad.none}</Err>}
      {groups.map((g) => (
        <View key={g} style={{ gap: 10 }}>
          <H2>{g}</H2>
          {d.services.filter((s) => s.category_name === g).map((s) => {
            const on = v.skills.includes(s.slug), price = Math.round(Number(v.rupees[s.slug]) * 100) || 0
            const info = [s.price_type === 'hourly' ? s.min_hours > 1 && `at least ${s.min_hours} hours` : howLong(s.duration_minutes), s.needs_badge && 'needs care clearance', s.for_business && 'business shift'].filter(Boolean)
            return (
              <Card key={s.slug} style={[{ paddingVertical: 10 }, on && { borderColor: C.brand, borderWidth: 2 }]}>
                <Tick on={on} onPress={() => set({ skills: on ? v.skills.filter((x) => x !== s.slug) : [...v.skills, s.slug] })}>
                  <Row><View style={{ flex: 1 }}><T bold>{s.name}</T><T small muted>{`${rupees(on && !s.for_business ? price : s.price_paise)}${s.price_type === 'hourly' ? ' an hour' : ''}`}</T>{info.map((x) => <T key={x} small muted>{x}</T>)}</View><Icon name={SERVICE_ICONS[s.slug] || 'briefcase-outline'} size={28} /></Row>
                </Tick>
                {on && !s.for_business && <>
                  <Field label="Your price (₹)" keyboardType="number-pad" maxLength={6} value={v.rupees[s.slug]} onChangeText={(x) => set({ rupees: { ...v.rupees, [s.slug]: x.replace(/\D/g, '') } })} error={tried && priceWrong(s)}
                    hint={`You can ask ${rupees(s.min_price_paise)} to ${rupees(s.max_price_paise)}`} />
                  {fee > 0 && <T small bold color={C.ok}>{`You earn ${rupees(price - Math.round(price * fee / 100))}`}</T>}
                </>}
              </Card>
            )
          })}
        </View>
      ))}
      <Card style={[{ paddingVertical: 10 }, v.other && { borderColor: C.brand, borderWidth: 2 }]}>
        <Tick on={v.other} onPress={() => set({ other: !v.other })}><View><T bold>Other</T><T small muted>A service that isn't in this list</T></View></Tick>
        {v.other && <Field label="Which service can you provide? (required)" placeholder="For example: yoga teacher" maxLength={80} value={v.otherName} onChangeText={(otherName) => set({ otherName })} error={tried && bad.other} hint="We send this to our team. If we add the service, you can tick it here and set your price." />}
      </Card>
      <H2>Regions where you can work</H2>
      <Card style={{ gap: 14 }}>
        <Pincode label="Your home pincode" value={v.pincode} onChange={(pincode) => set({ pincode })} onPlace={setHome} error={tried && bad.home} />
        {v.regions.map((r) => <Row key={r.pincode}><Icon name="map-marker-outline" /><T raw style={{ flex: 1 }}>{r.district} {r.pincode}</T><Btn small kind="ghost" onPress={() => set({ regions: v.regions.filter((x) => x.pincode !== r.pincode) })}>Remove</Btn></Row>)}
        {v.regions.length < MOST && <AddRegion onAdd={(r) => { if (r.pincode !== v.pincode && !v.regions.some((x) => x.pincode === r.pincode)) set({ regions: [...v.regions, r] }) }} />}
      </Card>
      {isNew && <><H2>When can you work?</H2><Times value={v.times} onChange={(times) => set({ times })} error={tried && bad.times} /></>}
      <H2>About you</H2>
      <Card style={{ gap: 14 }}>
        <Field label="Your mobile number" keyboardType="phone-pad" maxLength={25} value={v.phone} onChangeText={(phone) => set({ phone })} placeholder="98765 43210" hint="Customers see it only after you accept their job." error={tried && bad.phone} />
        <Field label="About you" multiline maxLength={600} value={v.about} onChangeText={(about) => set({ about })} placeholder="Languages you speak, and your experience." />
        <Field label="College and course (if you study)" maxLength={120} value={v.college} onChangeText={(college) => set({ college })} />
      </Card>
    </Screen>
  )
}

function AddRegion({ onAdd }) {
  const [pin, setPin] = useState('')
  return <Pincode label="Add another region (its pincode)" value={pin} onChange={setPin} onPlace={(p) => { if (p) { onAdd({ pincode: p.pincode, district: p.district, state: p.state }); setPin('') } }} hint={`Up to ${MOST} more regions.`} />
}
