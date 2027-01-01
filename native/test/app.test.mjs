import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import test from 'node:test'
import hi from '../../web/shared/i18n/hi.js'
import { birthWrong } from '../src/lib/birth.js'
import { fillIn } from '../src/lib/fill.js'
import here from '../src/lib/hi-native.js'
import { timesWrong, toForm, toServer } from '../src/lib/times.js'
import { translator } from '../src/lib/translate.js'
import { texts } from './texts.mjs'

const find = translator({ ...hi, ...here })

const ENGLISH = /[A-Za-z]{3}/   // what stays English inside a Hindi text: short forms only

test('every text on a screen has its Hindi', () => {
  const all = texts(new URL('..', import.meta.url).pathname)
  assert.ok(all.size > 150, `only ${all.size} texts found`)
  assert.deepEqual([...all].filter(([t]) => find(t) === t || ENGLISH.test(find(t).replace(/PAN|DELETE|UPI|SOS|IFSC|Aadhaar/g, ''))).map(([t, file]) => `${file}: ${t}`), [])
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
