// "Confirm your booking": everything that is still needed after picking a service, on one page. The day, time, address and phone
// are filled in when we know them; what most people don't need is under "More options". A visitor fills it in too, and only
// "Confirm booking" asks for the code from the email. The same rules as web/companion/src/helpers/BookForm.jsx.
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { dayLabel, phoneOk, phoneText } from '../../../../web/shared/format.js'
import { del, feature, getUser, hiring, payOnline, post, put, setUser, useAction, useLoad, useUser } from '../../lib/api.js'
import { dayName, EMPTY, firstChoice, freeTimes, getDraft, hoursOf, NEW_PERSON, newId, openDays, setDraft, time12, total } from '../../lib/booking.js'
import { C, SERVICE_ICONS } from '../../lib/theme.js'
import { DAYS, rupees } from '../../lib/words.js'
import { ask, Btn, Card, Chip, CodeField, Err, Field, H2, Icon, Loading, Row, Screen, Select, Sheet, T, Tick } from '../../ui/index.jsx'
import NotOpen from '../../ui/NotOpen.jsx'
import { Pincode } from '../../ui/Pincode.jsx'

const PLACE = ['address', 'area', 'landmark', 'pincode']
const pickKeys = (o, keys) => Object.fromEntries(keys.map((k) => [k, o?.[k] || '']))
const mailOk = (e) => /^\S+@\S+\.\S+$/.test(e.trim())

export default function BookService() {
  const { slug, helper } = useLocalSearchParams()
  const user = useUser()
  const cat = useLoad('/service-catalogue'), people = useLoad(user ? '/tasks/people' : null), mine = useLoad(user ? '/tasks/mine' : null)
  if (hiring()) return <Screen><NotOpen /></Screen>
  const item = cat.data?.services.find((s) => s.slug === slug)
  if (!cat.data || (user && !(people.data && mine.data))) return <Loading error={cat.error || people.error || mine.error} retry={() => [cat, people, mine].forEach((x) => x.reload())} />
  if (!item || !openDays(cat.data).length) return <Screen><T>This service isn't available. Please go back and pick another one.</T></Screen>
  return <Form key={slug} item={item} cat={cat.data} wanted={helper || null} people={people.data || []} reloadPeople={people.reload} last={(mine.data || []).find((t) => !t.visit_for && t.kind === 'task')} />
}

function Form({ item, cat, wanted, people, reloadPeople, last }) {
  const user = useUser()
  const home = last || (user?.address_line ? { address: user.address_line, pincode: user.pincode } : null)
  const [f, setF] = useState(() => {
    const d = getDraft()
    const x = { ...EMPTY, ...firstChoice(cat), phone: phoneText(user?.phone) || '', who: 'me', ...pickKeys(home, PLACE), ...d, hours: d?.slug === item.slug ? d.hours : 0, slug: item.slug }
    return freeTimes(x.day, cat).includes(x.start) ? x : { ...x, ...firstChoice(cat) }
  })
  const [liked, setLiked] = useState(wanted)   // the helper they picked in Browse Helpers: nobody else is asked
  const [place, setPlace] = useState(null)
  const [more, setMore] = useState(false)
  const [tried, setTried] = useState(false)
  const [login, setLogin] = useState(false)
  const act = useAction()
  const sent = useRef({})
  const set = (k) => (x) => setF((v) => ({ ...v, [k]: x }))
  useEffect(() => { setDraft(f) }, [f])
  const wasIn = useRef(!!user)
  useEffect(() => {   // just signed in on this page: what they typed stays, what was empty is filled in
    if (!user || wasIn.current) return
    wasIn.current = true
    setF((v) => ({ ...v, phone: v.phone || phoneText(user.phone) || '' }))
  }, [user])

  const perHour = item.price_type === 'hourly', hours = hoursOf(item, f.hours), business = !!item.for_business, helpers = business ? f.helpers : 1
  const canRepeat = !business && !payOnline() && feature('visit_plans'), repeat = canRepeat && f.weekly
  const one = !business && (!!liked || repeat)
  const pin = place?.pincode === f.pincode || (place && f.pincode.length === 6) ? f.pincode : ''
  const area = useLoad(pin ? `/service-area?pincode=${pin}` : null), away = area.data?.served === false && area.data.pincode === pin
  const near = useLoad(pin && !business && !one ? `/helpers/near/${item.slug}?pincode=${pin}&day=${f.day}&start=${f.start}&hours=${perHour ? hours : 0}` : null)
  const rows = useLoad(pin && one ? `/helpers/for/${item.slug}?pincode=${pin}` : null)
  const pick = one && rows.data ? (liked ? rows.data.find((h) => h.helper_id === liked) : rows.data[0]) || 'none' : null
  const priced = one && pick?.helper_id ? { ...item, price_paise: pick.price_paise } : item, sum = total(priced, hours, helpers), known = !one || !!pick?.helper_id
  const days = openDays(cat), free = freeTimes(f.day, cat), three = days.slice(0, 3)
  const named = f.who !== 'me' && f.person.name.trim()

  const bad = {
    address: f.address.trim().length < 5 && 'Write the house or flat, the building and the street.', pincode: !place && 'Enter the 6 digits of the pincode.', phone: !phoneOk(f.phone) && 'Enter a 10-digit mobile number.',
    name: !user && !f.name.trim() && 'Please fill this in.', email: !user && !mailOk(f.email) && 'Enter a valid email address', company: business && !f.company_name.trim() && 'Please fill this in.',
    person: f.who !== 'me' && !business && !f.person.name.trim() && 'Please fill this in.', days: repeat && !f.days.length && 'Choose the days of the week.',
  }
  const wrong = Object.values(bad).some(Boolean)
  const problem = () => (!free.includes(f.start) ? 'That start time has just gone. Please choose another one.' : away ? "We don't work at this pincode yet." : one && !pick ? 'Please check the pincode, then try again.'
    : pick === 'none' ? (liked ? "The helper you picked doesn't work near this pincode. You can ask all helpers near you instead." : 'There is no helper for weekly visits near this pincode yet. Please choose "Just once".')
      : !one && near.data?.helpers === 0 ? 'No helper near you is free at that time. Please try another day or time.' : null)
  const submit = () => {
    setTried(true)
    if (bad.person || bad.days) setMore(true)
    if (wrong) return
    const p = problem()
    act.setError(p)
    if (!p) { if (user) book(); else setLogin(true) }
  }
  const go = (to) => { setDraft(null); router.dismissAll?.(); router.replace('/home'); router.push(to) }
  const book = () => act.run(async () => {
    const me = getUser()
    if (f.phone !== phoneText(me.phone)) setUser({ ...me, ...await put('/auth/me/phone', { phone: f.phone }) })
    let person = null
    if (!business && f.who !== 'me') {
      const details = { ...f.person, ...pickKeys(f, PLACE) }
      person = (f.who === 'new' ? await post('/tasks/people', details) : await put(`/tasks/people/${f.who}`, details)).person_id
      if (f.who === 'new') { set('who')(person); reloadPeople() }   // if the booking fails, they are not saved twice
    }
    const same = { service_slug: item.slug, person_id: person, start: f.start, hours, details: f.details, ...pickKeys(f, PLACE), photos_ok: f.photos_ok, unit_price_paise: priced.price_paise }
    if (repeat) { await post('/tasks/plans', { ...same, helper_id: pick.helper_id, weekdays: f.days, starts_on: f.day }); go('/regular-visits'); return }
    const order = { ...same, day: f.day, helpers, helper_id: one ? pick.helper_id : null, company_name: f.company_name, gstin: f.gstin }
    // the same booking keeps its number, so a second tap or a lost answer never books twice
    const key = JSON.stringify(order)
    if (sent.current.key !== key) sent.current = { key, id: newId() }
    try { go(`/booking/${(await post('/tasks', payOnline() ? order : { ...order, request_id: sent.current.id })).task_id}?new=1`) } catch (e) {
      if (e.status === 409) { near.reload(); rows.reload() }   // the price changed, or nobody is free any more
      throw e.status === 402 ? new Error('There is not enough money in your wallet for this booking, and the app cannot take payments yet.') : e
    }
  })
  const who = (id) => {
    const p = people.find((x) => x.person_id === id)
    setF((v) => ({ ...v, who: id, person: p ? { ...NEW_PERSON, ...pickKeys(p, Object.keys(NEW_PERSON)), phone: phoneText(p.phone) || '', emergency_phone: phoneText(p.emergency_phone) || '' } : NEW_PERSON, ...(p ? pickKeys(p, PLACE) : id === 'me' && home ? pickKeys(home, PLACE) : {}) }))
  }
  const about = (k) => (x) => setF((v) => ({ ...v, person: { ...v.person, [k]: x } }))

  return (
    <Screen footer={<>
      <Err>{tried && wrong ? 'Please correct what is marked in red.' : act.error}</Err>
      <Row><View style={{ flex: 1 }}>{known ? <><T raw bold style={{ fontSize: 22, lineHeight: 30 }}>{rupees(sum)}</T><T small muted>{repeat ? 'for each visit' : perHour ? `${rupees(priced.price_paise)} × ${hours} h` : 'full price'}</T></> : <T small muted>Enter your pincode to see the price</T>}</View>
        <Btn style={{ flex: 1.3 }} busy={act.busy} disabled={away} onPress={submit}>{away ? 'Not available here' : 'Confirm booking'}</Btn></Row></>}>
      <Stack.Screen options={{ title: '' }} />
      <Card tone="pale"><Row><Icon name={SERVICE_ICONS[item.slug] || 'briefcase-outline'} size={32} /><View style={{ flex: 1 }}><T bold style={{ fontSize: 18 }}>{item.name}</T>{!!item.description && <T small muted>{item.description}</T>}</View></Row></Card>

      <Card style={{ gap: 12 }}>
        <T bold>When?</T>
        <Row style={{ flexWrap: 'wrap', gap: 8 }}>{three.map((d) => <Chip key={d} on={d === f.day} onPress={() => setF({ ...f, day: d, start: freeTimes(d, cat).includes(f.start) ? f.start : freeTimes(d, cat)[0] })}>{dayName(d)}</Chip>)}</Row>
        {days.length > 3 && <Select label="Other day" value={three.includes(f.day) ? null : f.day} options={days.slice(3).map((d) => [d, dayLabel(d)])} onChange={(d) => setF({ ...f, day: d, start: freeTimes(d, cat).includes(f.start) ? f.start : freeTimes(d, cat)[0] })} />}
        <Select label="Start time" value={f.start} options={free.map((t) => [t, time12(t)])} onChange={set('start')} />
        {perHour && <Stepper label="For how long?" value={hours} min={item.min_hours || 1} max={12} text={hours === 1 ? '1 hour' : `${hours} hours`} onChange={set('hours')} />}
        {business && <Stepper label="How many helpers?" value={f.helpers} min={1} max={25} text={String(f.helpers)} onChange={set('helpers')} />}
      </Card>

      <Card style={{ gap: 12 }}>
        {business && <Field label="Company name" maxLength={120} value={f.company_name} onChangeText={set('company_name')} error={tried && bad.company} />}
        <Field label={named ? `${named}'s address` : 'Address'} placeholder="House / flat, building, street" maxLength={300} autoComplete="street-address" value={f.address} onChangeText={set('address')} error={tried && bad.address} />
        <Pincode value={f.pincode} onChange={set('pincode')} onPlace={setPlace} error={tried && bad.pincode} />
        <Field label="Your mobile number" keyboardType="phone-pad" maxLength={25} placeholder="98765 43210" value={f.phone} onChangeText={set('phone')} hint="A helper sees it only after they accept your booking." error={tried && bad.phone} />
        {!user && <><Field label="Your name" maxLength={40} autoComplete="name" value={f.name} onChangeText={set('name')} error={tried && bad.name} />
          <Field label="Your email" maxLength={200} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" placeholder="you@example.com" value={f.email} onChangeText={set('email')} error={tried && bad.email} /></>}
      </Card>

      {away && <Away key={pin} pincode={pin} slug={item.slug} />}
      {!away && !one && !!pin && !business && near.data && (near.data.helpers
        ? <Card tone="ok"><T bold>{near.data.helpers === 1 ? 'We ask 1 helper near you.' : `We ask ${near.data.helpers} helpers near you at the same time.`}</T><T small>{near.data.helpers === 1 ? 'We tell you as soon as they accept.' : 'The first to accept comes to you.'}</T></Card>
        : <Card tone="sun"><T bold>No helper near you is free at that time.</T><T small>Please try another day or time.</T></Card>)}
      {!away && one && pick && <Card tone={pick === 'none' ? 'sun' : 'ok'}>
        {pick === 'none' ? <T>{liked ? "The helper you picked doesn't work near this pincode." : 'There is no helper for weekly visits near this pincode yet. Please choose "Just once".'}</T>
          : <><T small muted>{liked ? 'You picked' : 'Your helper every week'}</T><Row><T raw bold style={{ flex: 1, fontSize: 18 }}>{pick.name}</T><T raw>{pick.rating ? `★ ${pick.rating} (${pick.ratings})` : ''}</T></Row></>}
        {liked && <Btn small kind="ghost" onPress={() => setLiked(null)}>Ask all helpers near you instead</Btn>}</Card>}

      <Pressable accessibilityRole="button" accessibilityState={{ expanded: more }} onPress={() => setMore(!more)}><Card><Row><View style={{ flex: 1 }}><T bold>More options</T><T small muted>{business ? 'Instructions, GSTIN' : 'For a parent, instructions, landmark'}</T></View><Icon name={more ? 'chevron-up' : 'chevron-down'} /></Row></Card></Pressable>
      {more && <Card style={{ gap: 14 }}>
        {!business && <>
          <T bold>Who is it for?</T>
          <Row style={{ flexWrap: 'wrap', gap: 8 }}><Chip on={f.who === 'me'} onPress={() => who('me')}>Me</Chip>{people.map((p) => <NameChip key={p.person_id} on={f.who === p.person_id} onPress={() => who(p.person_id)}>{p.name}</NameChip>)}<Chip on={f.who === 'new'} onPress={() => who('new')}>Someone else, like a parent</Chip></Row>
          {f.who !== 'me' && <>
            <Field label="Their name" maxLength={60} value={f.person.name} onChangeText={about('name')} error={tried && bad.person} />
            <Field label="They are your" placeholder="Mother, father…" maxLength={30} value={f.person.relation} onChangeText={about('relation')} />
            <Field label="Their phone (optional)" keyboardType="phone-pad" maxLength={25} value={f.person.phone} onChangeText={about('phone')} />
            <Field label="Language they speak" placeholder="Hindi, Punjabi…" maxLength={60} value={f.person.language} onChangeText={about('language')} />
            <Field label="Anything the helper should know? (optional)" multiline maxLength={600} value={f.person.notes} onChangeText={about('notes')} />
            <Field label="Emergency contact (optional)" placeholder="Name" maxLength={60} value={f.person.emergency_name} onChangeText={about('emergency_name')} />
            <Field label="Emergency phone (optional)" keyboardType="phone-pad" maxLength={25} value={f.person.emergency_phone} onChangeText={about('emergency_phone')} />
            <T small muted>Please tell them you're sharing this. Only the helper who accepts sees it, until the job is over. We save it for your next booking.</T>
            {f.who !== 'new' && <Btn small kind="bad" onPress={() => ask('Remove this person from your list? Bookings already made stay as they are.', 'Remove', () => act.run(async () => { await del(`/tasks/people/${f.who}`); who('me'); await reloadPeople() }))}>Remove from my list</Btn>}
          </>}
        </>}
        {canRepeat && <><T bold>How often?</T>
          <Row style={{ flexWrap: 'wrap', gap: 8 }}><Chip on={!f.weekly} onPress={() => set('weekly')(false)}>Just once</Chip><Chip on={f.weekly} onPress={() => setF({ ...f, weekly: true, days: f.days.length ? f.days : [(new Date(f.day).getUTCDay() + 6) % 7] })}>Every week, same helper</Chip></Row>
          {repeat && <Row style={{ flexWrap: 'wrap', gap: 8 }}>{DAYS.map((d, i) => <Chip key={d} on={f.days.includes(i)} onPress={() => set('days')(f.days.includes(i) ? f.days.filter((x) => x !== i) : [...f.days, i].sort())}>{d}</Chip>)}</Row>}
          {tried && !!bad.days && <T small color={C.bad}>{bad.days}</T>}</>}
        <Field label="What should the helper do?" placeholder={item.slug === 'hospital_visit' ? 'Hospital or clinic, department and appointment time' : 'Anything the helper should know'} multiline maxLength={1000} value={f.details} onChangeText={set('details')} />
        <Field label="Landmark" placeholder="Near…" maxLength={120} value={f.landmark} onChangeText={set('landmark')} />
        {business && <Field label="GSTIN" maxLength={15} autoCapitalize="characters" value={f.gstin} onChangeText={(x) => set('gstin')(x.toUpperCase())} />}
        {!business && feature('visit_photos') && <Tick on={f.photos_ok} onPress={() => set('photos_ok')(!f.photos_ok)}><T bold>Send me photos from the visit</T><T small muted>{f.who === 'me' ? 'Only you and our team can see them.' : 'Please ask them first. Only you, family you share the visits with and our team can see them.'}</T></Tick>}
      </Card>}

      <Card>{payOnline() ? <T small>We hold your money until the job is done. The helper is paid only when you give them your happy code.</T>
        : repeat ? <T small>Pay the helper when each visit is complete, then give them your code. Skip, pause or stop at any time.</T>
          : <><T bold>Pay when the service is complete. Nothing to pay now.</T><T small>Pay the helper by UPI or cash, then give them your code to complete the job. Cancelling is free until it starts.</T></>}
        {!user && <T small muted>By confirming you say that you are 18 or older and agree to the terms and the privacy policy.</T>}</Card>
      {!user && <Row style={{ justifyContent: 'center', gap: 22 }}>{[['Terms', '/legal/terms'], ['Privacy', '/legal/privacy']].map(([text, to]) => <Pressable key={to} accessibilityRole="link" hitSlop={10} onPress={() => router.push(to)}><T small bold color={C.brand}>{text}</T></Pressable>)}</Row>}
      {login && <Login f={f} onClose={() => setLogin(false)} onIn={() => { setLogin(false); book() }} />}
    </Screen>
  )
}

const NameChip = ({ on, onPress, children }) => <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1.5, borderColor: on ? C.brand : '#b9cdec', backgroundColor: on ? C.brand : '#fff', justifyContent: 'center' }}><T raw bold color={on ? '#fff' : C.brand}>{children}</T></Pressable>

function Stepper({ label, value, min, max, text, onChange }) {
  const b = (icon, n, say) => <Pressable accessibilityRole="button" accessibilityLabel={say} disabled={n < min || n > max} onPress={() => onChange(n)} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center', opacity: n < min || n > max ? 0.4 : 1 }}><Icon name={icon} /></Pressable>
  return <Row><T bold style={{ flex: 1 }}>{label}</T>{b('minus', value - 1, 'Less')}<T bold center style={{ minWidth: 74 }}>{text}</T>{b('plus', value + 1, 'More')}</Row>
}

function Away({ pincode, slug }) {   // outside Admin → Services & prices → Where we work
  const user = useUser()
  const [asked, setAsked] = useState(false)
  const act = useAction()
  if (asked) return <Card tone="ok"><T bold color={C.ok}>{`Thank you. We'll send you a message when we work at ${pincode}.`}</T></Card>
  return (
    <Card tone="sun"><T bold>{`We don't work at ${pincode} yet.`}</T><T small>{user ? "Ask for your area and we'll tell you as soon as you can book here." : 'We are adding new areas. Please try another pincode, or write to us through the Contact page.'}</T>
      {user && <Btn small busy={act.busy} onPress={() => act.run(async () => { await post('/service-area/requests', { pincode, service_slug: slug }); setAsked(true) })}>Tell me when you do</Btn>}<Err>{act.error}</Err></Card>
  )
}

// A visitor pressed "Confirm booking": only the code from the email is left. A new customer's account is made from what they typed.
function Login({ f, onClose, onIn }) {
  const [code, setCode] = useState('')
  const [dev, setDev] = useState(null)
  const [helper, setHelper] = useState(false)
  const token = useRef(null), act = useAction(), email = f.email.trim()
  const askCode = () => act.run(async () => { setCode(''); setDev((await post('/auth/otp/request', { app: 'companion', email })).dev_code || null) })
  useEffect(() => { askCode() }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const check = (c) => act.run(async () => {
    let r = token.current ? { needs_signup: true, signup_token: token.current } : await post('/auth/otp/verify', { app: 'companion', email, code: c })
    if (r.needs_signup) { token.current = r.signup_token; r = await post('/auth/signup', { signup_token: r.signup_token, role: 'seeker', adult: true, display_name: f.name.trim(), phone: f.phone }) }
    if (r.user.role !== 'seeker') { await post('/auth/logout').catch(() => {}); setHelper(true); return }
    setUser(r.user)
    onIn()
  })
  return (
    <Sheet open onClose={onClose} title="Check your email">
      {helper ? <><T>This email belongs to a helper account, and helper accounts can't book. Please use another email to book.</T><Btn onPress={onClose}>Use another email</Btn></> : <>
        <T>We sent a 6-digit code to</T><T bold raw style={{ marginTop: -8 }}>{email}</T><T small muted>If you can't see it, look in your spam folder.</T>
        {dev && <T small color={C.warn}>{`Test mode, no email sent. Your code is ${dev}`}</T>}
        <CodeField length={6} label="Code" value={code} onChangeText={(c) => { setCode(c); if (c.length === 6) check(c) }} textContentType="oneTimeCode" />
        <Err>{act.error}</Err>
        <Btn busy={act.busy} disabled={code.length !== 6} onPress={() => check(code)}>Confirm my booking</Btn>
        <Row><Btn small kind="ghost" style={{ flex: 1 }} disabled={act.busy} onPress={askCode}>Send a new code</Btn><Btn small kind="ghost" style={{ flex: 1 }} onPress={onClose}>Use another email</Btn></Row>
      </>}
    </Sheet>
  )
}
