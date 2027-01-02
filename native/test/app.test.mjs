import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import test from 'node:test'
import hi from '../../web/shared/i18n/hi.js'
import { birthWrong } from '../src/lib/birth.js'
import { fillIn } from '../src/lib/fill.js'
import here from '../src/lib/hi-native.js'
import { timesWrong, toForm, toServer } from '../src/lib/times.js'
import { translator } from '../src/lib/translate.js'
import { freeTimes, total } from '../src/lib/booking.js'
import { paymentsOf } from '../src/lib/payments.js'
import { judgeJpeg } from '../src/lib/judge.js'
import { HINTS, PROBLEMS } from '../../web/companion/src/camera/shapes.js'
import { texts } from './texts.mjs'

const find = translator({ ...hi, ...here })

const ENGLISH = /[A-Za-z]{3}/   // what stays English inside a Hindi text: short forms only

test('every text on a screen has its Hindi', () => {
  const all = texts(new URL('..', import.meta.url).pathname)
  assert.ok(all.size > 150, `only ${all.size} texts found`)
  assert.deepEqual([...all].filter(([t]) => find(t) === t || ENGLISH.test(find(t).replace(/PAN|DELETE|UPI|SOS|IFSC|Aadhaar|GSTIN|\/family\/join\//g, ''))).map(([t, file]) => `${file}: ${t}`), [])
})
test('the camera says what is wrong with a photo', () => {
  for (const t of [...Object.values(HINTS), ...Object.values(PROBLEMS)]) assert.notEqual(find(t), t, t)
  const pic = (f) => readFileSync(new URL(`photos/${f}.jpg`, import.meta.url))
  for (const [f, shape, wrong] of [['card', 'card', null], ['card-glare', 'card', 'glare'], ['card-blurred', 'card', 'blur'], ['card-dark', 'card', 'dark'], ['table', 'card', 'card'],
    ['face', 'face', null], ['face-blurred', 'face', 'blur'], ['table', 'face', 'find']]) assert.equal(judgeJpeg(pic(f), shape), wrong, `${f} as ${shape}`)
})
test('nothing opens the website', () => {
  for (const f of globSync('src/**/*.{js,jsx}', { cwd: new URL('..', import.meta.url).pathname })) {
    const code = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
    assert.doesNotMatch(code, /react-native-webview|expo-web-browser/, f)
    for (const [line] of code.matchAll(/.*openURL.*/g)) assert.match(line, /tel:|mailto:|maps/, f)   // the phone's own dialler, mail and map
  }
})
test('changing parts and icons stay', () => {
  assert.equal(find('Up to 10 more regions.'), 'ज़्यादा से ज़्यादा 10 और इलाके।')
  assert.match(find('+ Not free today'), /^\+ .*[\u0900-\u097f]/)
  assert.equal(find('₹250 an hour'), '₹250 प्रति घंटा')
  assert.equal(find('Sector 50'), 'Sector 50')
})
test('the age is checked like on the server', () => {
  const day = new Date(2027, 0, 1)
  assert.equal(birthWrong({ d: '01', m: '01', y: '2009' }, day), null)          // 18 today
  assert.match(birthWrong({ d: '02', m: '01', y: '2009' }, day), /18 or older/)  // tomorrow
  assert.match(birthWrong({ d: '30', m: '02', y: '1995' }, day), /doesn't have that day/)
  assert.match(birthWrong({ d: '29', m: '02', y: '1995' }, day), /doesn't have that day/)
  assert.equal(birthWrong({ d: '29', m: '02', y: '1996' }, day), null)
})
test('free times go to the server and back unchanged', () => {
  const a = { weekly: [{ weekday: 0, start: '09:00', end: '18:00' }, { weekday: 5, start: '10:00', end: '24:00' }], dates: [{ first: '2027-02-01', last: '2027-02-03', start: '00:00', end: '24:00', available: false }] }
  assert.deepEqual(toServer(toForm(a)), a)
  assert.equal(toForm(a).differ, true)
  assert.equal(toForm({ weekly: [], dates: [] }).any, true)
  assert.equal(timesWrong({ ...toForm(a), week: toForm(a).week.map((x) => ({ ...x, on: false })) }), 'Choose at least one day.')
})
test('no placeholder is left in the legal pages, and no name is invented', async () => {
  const { legalPages } = await import('../../web/shared/legal.js')
  const all = JSON.stringify(legalPages({ brand: 'Saathi', what: 'bookings', deleteSteps: '', extraTerms: [['Payments', 'To [company name].']] }))
  for (const s of [{}, { company_name: 'X Ltd', grievance_officer: 'A B', grievance_designation: 'Officer', registered_address: 'Y', support_phone: '1', jurisdiction_city: 'Noida' }]) assert.doesNotMatch(fillIn(s)(all), /\[[A-Za-z ]+\]/)
  assert.match(fillIn({})(all), /The complaints team of Mera Saathi/)
})

test('a payment shows once, and only paid money counts', () => {
  const t = (x) => ({ task_id: x.status, service_name: 'Errands', helpers: [{ name: 'Ravi' }], pay_mode: 'direct', amount_paise: 30000, refund_paise: 0, updated_at: '2027-01-01T10:00:00Z', ...x })
  const list = paymentsOf([t({ status: 'completed' }), t({ status: 'done' }), t({ status: 'open' }), t({ status: 'cancelled' })], [])
  assert.deepEqual(list.map((p) => [p.status, p.spent]), [['Completed', 30000], ['To pay', 0]])
  const online = paymentsOf([t({ status: 'cancelled', pay_mode: 'online', refund_paise: 15000 })], [{ kind: 'recharge', amount_paise: 50000, at: '2027-01-01T09:00:00Z', status: 'paid' }])
  assert.equal(online.reduce((n, p) => n + p.spent, 0), 15000)
})
test('only start times that can still be booked are offered', () => {
  const cat = { lead_hours: 2, max_days_ahead: 30 }, now = Date.parse('2027-01-01T10:00:00+05:30')
  assert.equal(freeTimes('2027-01-01', cat, now)[0], '12:30')   // two hours and ten minutes
  assert.equal(freeTimes('2027-01-02', cat, now)[0], '06:00')
  assert.equal(freeTimes('2027-01-02', cat, now).at(-1), '21:30')
  assert.deepEqual(freeTimes('2027-02-01', cat, now), [])
  assert.equal(total({ price_paise: 29900, price_type: 'hourly' }, 2, 1), 59800)
  assert.equal(total({ price_paise: 129900, price_type: 'fixed' }, 4, 2), 259800)
})
