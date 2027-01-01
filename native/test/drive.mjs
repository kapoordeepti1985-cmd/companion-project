// Uses the app on an Android emulator like a helper: registers, chooses services, is approved, gets a request, does the job.
// node test/drive.mjs, with the test copy of the services on port 8090 (.github/workflows/native.yml starts both).
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as people from './people.mjs'

const APP = 'com.merasaathi.app.nativetest'
const shots = join(new URL('.', import.meta.url).pathname, 'shots')
mkdirSync(shots, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1e8, timeout: 90000 })
const sql = (q) => execFileSync('psql', [process.env.DATABASE_URL, '-qtAc', q])
let n = 0
const shot = (name) => writeFileSync(join(shots, `${String(++n).padStart(2, '0')}-${name}.png`), adb('exec-out', 'screencap', '-p'))

// ---- what is on the screen: every part with its text and place
function screen() {
  let xml = ''
  for (let i = 0; i < 4 && !xml.includes('<hierarchy'); i++) try { adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); xml = String(adb('exec-out', 'cat', '/sdcard/ui.xml')) } catch { /* the screen was moving */ }
  const un = (s) => s.replace(/&#(\d+);/g, (_, c) => String.fromCodePoint(c)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  return [...xml.matchAll(/<node [^>]*>/g)].map(([t]) => {
    const at = (k) => un(t.match(new RegExp(` ${k}="([^"]*)"`))?.[1] || '')
    const [x1, y1, x2, y2] = at('bounds').match(/\d+/g).map(Number)
    return { text: at('text'), desc: at('content-desc'), cls: at('class'), x: (x1 + x2) >> 1, y: (y1 + y2) >> 1, h: y2 - y1 }
  }).filter((e) => e.h > 8)
}
const has = (want) => (e) => [e.text, e.desc].some((s) => (want instanceof RegExp ? want.test(s) : s === want))
async function see(want, { ms = 25000, scroll = false } = {}) {
  const end = Date.now() + ms
  for (let i = 0; Date.now() < end; i++) {
    const found = screen().filter(has(want))
    if (found.length) return found[found.length - 1]
    if (scroll) adb('shell', 'input', 'swipe', '540', '1500', '540', '800', '350')
    await sleep(500)
  }
  throw new Error(`✗ not on the screen: ${want}\n  there: ${screen().map((e) => e.text || e.desc).filter(Boolean).join(' | ').slice(0, 1500)}`)
}
async function tap(want, o) { const e = await see(want, o); adb('shell', 'input', 'tap', String(e.x), String(e.y)); await sleep(700) }
// Android's "input text" can lose letters while the keyboard is still opening, so what arrived is read back.
async function type(want, text, o) {
  await tap(want, o)
  for (let i = 0; i < 4; i++) {
    for (const part of text.match(/.{1,8}/g)) adb('shell', 'input', 'text', part.replace(/ /g, '%s'))
    await sleep(700)
    const all = screen()
    if (all.some((e) => e.text.includes(text))) return
    const there = all.find((e) => e.cls.endsWith('EditText') && has(want)({ text: '', desc: e.desc }))
    console.log(`  typed again: ${want} held "${there?.text}"`)
    adb('shell', 'input', 'keyevent', 'KEYCODE_MOVE_END'); adb('shell', 'input', 'keyevent', ...Array(40).fill('KEYCODE_DEL'))
  }
  throw new Error(`✗ could not type into ${want}`)
}
const hideKeys = async () => { if (/mInputShown=true/.test(String(adb('shell', 'dumpsys', 'input_method')))) { adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await sleep(700) } }
const ok = (what) => console.log(`✓ ${what}`)
const open = () => { adb('shell', 'am', 'force-stop', APP); adb('shell', 'monkey', '-p', APP, '-c', 'android.intent.category.LAUNCHER', '1') }

try {
  adb('reverse', 'tcp:8090', 'tcp:8090')
  open()
  await see('Email me a code', { ms: 90000 }); await sleep(1500); shot('start')
  const mail = `ravi${Date.now()}@example.com`
  await type('Email', mail); shot('email-typed'); await hideKeys()
  await tap('Email me a code')
  const code = (await see(/Your code is \d{6}/)).text.match(/\d{6}/)[0]
  await type('Code', code)
  await see('Create your helper account'); ok('the code works, and someone new gets the registration')
  await hideKeys(); await type('First name', 'Ravi'); await hideKeys()
  await tap(/Day/); await see('1'); shot('day'); await tap('5')
  await tap(/Month/); await tap('May')
  await type('Year', '1995'); await hideKeys()
  await tap(/^I am/); await tap('Man')
  await type('Mobile number', people.phone(), { scroll: true }); await hideKeys()
  await type('Pincode', '201301', { scroll: true }); await see(/Gautam Buddha Nagar/, { scroll: true }); shot('register-area')   // the sixth digit closes the keyboard
  await tap('Create my account', { scroll: true })
  await see('Which services do you want to provide?'); await sleep(1000); shot('services'); ok('registered')
  await tap(/Errands and shopping/, { scroll: true }); await see('Your price (₹)'); shot('service-chosen')
  await tap('Send for approval'); await see('Thank you!'); shot('thanks'); await tap('OK')
  await see('Approval pending'); shot('pending'); ok('sent for approval')

  const a = await people.admin(); await people.approve(a); await people.openBooking(a)
  const c = await people.customer(), job = await people.book(c)
  await see('New request near you', { ms: 60000 }); await sleep(800); shot('request'); ok('a new request fills the screen by itself')
  await tap('Accept'); await see('When you arrive'); await sleep(800); shot('job'); ok('accepted')
  sql(`update tasks set starts_at=now() where task_id='${job.task_id}'`)
  await type('Start code', (await people.task(c, job.task_id)).helpers[0].start_otp, { scroll: true }); shot('start-code'); await hideKeys()
  await tap('Start the task', { scroll: true })
  await type('Short report for the customer', 'Bought everything', { scroll: true }); shot('report'); await hideKeys()
  await tap('Mark as finished', { scroll: true })
  await see("Enter the customer's happy code", { scroll: true })
  await type('Happy code', (await people.task(c, job.task_id)).helpers[0].finish_otp, { scroll: true }); await hideKeys()
  await tap('Complete the job', { scroll: true }); await see('Job completed.', { scroll: true }); await sleep(600); shot('completed'); ok('started, finished and completed with the codes')

  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await tap('My jobs'); await see('Completed'); shot('my-jobs')
  await sleep(35000)   // the phone writes the sign-in to its storage within half a minute
  open(); await see('Requests', { ms: 60000 }); ok('still signed in after the app was closed')
  adb('reverse', '--remove', 'tcp:8090'); await tap('My jobs'); await see(/No internet connection/, { ms: 60000 }); await see('Errands and shopping'); shot('no-internet'); ok('the jobs can be read without internet')
  adb('reverse', 'tcp:8090', 'tcp:8090')
  await tap('Account'); await tap('हिन्दी'); await see('खाता'); shot('hindi-account')
  await tap('मेरी सेवाएँ'); await see('₹199 प्रति घंटा'); shot('hindi-services'); ok('Hindi')
  await tap('होम'); await tap('मेरा खाली समय', { scroll: true }); await sleep(1500); shot('hindi-free-times')
  console.log('All good')
} catch (e) {
  console.error(e.message)
  try { shot('failed') } catch { /* no phone */ }
  process.exit(1)
}
