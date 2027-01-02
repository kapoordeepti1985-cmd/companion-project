// Uses the app on an Android emulator like a helper (registers, chooses services, is approved, gets a request, does the job)
// and then like a new customer (books without signing in first, sees who comes, gets the happy code, rates).
// node test/drive.mjs, with the test copy of the services on port 8090 (.github/workflows/native.yml starts both).
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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
    return { text: at('text'), desc: at('content-desc'), cls: at('class'), x: (x1 + x2) >> 1, y: (y1 + y2) >> 1, x1, y1, w: x2 - x1, h: y2 - y1 }
  }).filter((e) => e.h > 8)
}
const has = (want) => (e) => [e.text, e.desc].some((s) => (want instanceof RegExp ? want.test(s) : s === want))
async function see(want, { scroll = false, ms = scroll ? 50000 : 25000, first = false } = {}) {
  const end = Date.now() + ms
  for (let i = 0; Date.now() < end; i++) {
    const all = screen(), found = all.filter(has(want))
    const slow = all.some((e) => /^(Pixel Launcher|System UI).*isn't responding/.test(e.text)) && all.find(has('Wait'))   // the test phone's own screen is slow, not the app
    if (slow) { adb('shell', 'input', 'tap', String(slow.x), String(slow.y)); await sleep(1500); continue }
    const e = found[first ? 0 : found.length - 1]
    if (e && (!scroll || e.y < 2150 || i > 6)) return e   // at the very bottom a tap belongs to the phone's own bar
    if (scroll) { adb('shell', 'input', 'swipe', '540', '1500', '540', '900', '700'); await sleep(500) }   // slow, so that the page has stopped when it is read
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
    const box = (all) => all.find((e) => e.cls.endsWith('EditText') && has(want)({ text: '', desc: e.desc }))   // this field, not another one with the same words
    const all = screen()
    if (o?.goesOn && !all.some(has(want))) return   // the last digit opens the next page
    let there = box(all)
    if (!there) { await hideKeys(); there = box(screen()) }
    if (there?.text.includes(text)) return
    console.log(`  typed again: ${want} held "${there?.text}"`)
    await tap(want, { ...o, scroll: false })
    adb('shell', 'input', 'keyevent', 'KEYCODE_MOVE_END'); adb('shell', 'input', 'keyevent', ...Array(40).fill('KEYCODE_DEL'))
  }
  throw new Error(`✗ could not type into ${want}`)
}
const keysShown = () => /mInputShown=true/.test(String(adb('shell', 'dumpsys', 'input_method')))
const hideKeys = async () => { if (keysShown() && (await sleep(600), keysShown())) {   // twice: a keyboard that is just closing would make "back" leave the app
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await sleep(700) } }
const ok = (what) => console.log(`✓ ${what}`)
const open = () => { adb('shell', 'am', 'force-stop', APP); adb('shell', 'monkey', '-p', APP, '-c', 'android.intent.category.LAUNCHER', '1') }

// The phone's own photo picker: takes the newest picture.
async function pick(button, o) {
  await tap(button, o)
  const e = await see(/^(Photo|Media|Image)\b.*(taken|\d)/i, { first: true }); shot('picker')
  adb('shell', 'input', 'tap', String(e.x), String(e.y)); await sleep(1500)
  const add = screen().find(has(/^(Add|Done|Select)\b/)); if (add) { adb('shell', 'input', 'tap', String(add.x), String(add.y)); await sleep(1500) }
}
const notes = () => String(adb('shell', 'dumpsys', 'notification', '--noredact'))
// Android's question, which comes late on a slow phone, or the camera at once when it was answered before.
const allowCamera = async () => {
  for (let i = 0; i < 15; i++) {
    const all = screen(), e = all.find(has(/^(While using the app|Allow)$/i))
    if (e) { adb('shell', 'input', 'tap', String(e.x), String(e.y)); await sleep(1500); return }
    if (all.some(has(/^Put (your face|the whole)/)) && i > 2) return
    await sleep(1000)
  }
}
// What Firebase would deliver (Google's own sending is not part of this test).
const push = (d) => adb('shell', `am broadcast -a com.google.android.c2dm.intent.RECEIVE -n ${APP}/com.google.firebase.iid.FirebaseInstanceIdReceiver ${Object.entries(d).map(([k, v]) => `--es ${k} '${v}'`).join(' ')}`)
async function until(f, what) { for (let i = 0; i < 20; i++) { if (f()) return; await sleep(1000) } throw new Error(`✗ ${what}`) }

// A part that the rest doesn't need: if it fails, the run goes on and reports it at the end.
const failed = []
const upTo = async () => { await tap('My jobs'); await tap('Errands and shopping') }   // the open job
async function part(name, f, back) {
  try { await f() } catch (e) { console.error(`✗ ${name}\n${e.message}`); failed.push(name); try { shot(`failed-${name.replace(/\W+/g, '-')}`) } catch { /* no phone */ } open(); await see(back, { ms: 60000 }) }
}

try {
  // only root may act as Firebase; the phone is away for some seconds while it switches
  for (let i = 0; ; i++) {
    try { adb('root'); await sleep(3000); adb('wait-for-device'); if (String(adb('shell', 'id', '-u')).trim() === '0') break } catch (e) { if (i > 10) throw e; await sleep(3000) }
  }
  const dir = mkdtempSync(join(tmpdir(), 'saathi-'))
  execFileSync('python3', [join(shots, '../pictures.py'), 'make', dir])
  adb('push', join(dir, 'card.jpg'), '/sdcard/Pictures/card.jpg'); adb('shell', 'content', 'call', '--method', 'scan_volume', '--uri', 'content://media', '--arg', 'external_primary')
  adb('reverse', 'tcp:8090', 'tcp:8090')
  const a = await people.admin(); await people.call(a, 'PUT', '/admin/features', { key: 'helper_kyc', enabled: true }); await people.call(a, 'PUT', '/admin/features', { key: 'helper_police', enabled: true })
  open()
  await see('Email me a code', { ms: 90000 }); await sleep(1500); shot('start')
  const mail = `ravi${Date.now()}@example.com`
  await type('Email', mail); shot('email-typed'); await hideKeys()
  await tap('Email me a code')
  const code = (await see(/Your code is \d{6}/)).text.match(/\d{6}/)[0]
  await type('Code', code, { goesOn: true })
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
  await tap('Save and continue'); await see('Registration: step 2 of 4'); ok('after the services the ID is asked for')
  open(); await see('Finish your registration', { ms: 60000 }); shot('unfinished'); ok('still signed in when the app is closed right away, and the registration goes on at the open step')

  await part('alerts', async () => {
  await tap('Turn on alerts', { scroll: true }); await tap('Allow'); await sleep(1500); if (screen().some(has('Allow'))) await tap('Allow'); await see('Job alerts are on', { ms: 60000, scroll: true }); shot('alerts-on'); ok('alerts are on, with an address from Firebase')
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME'); await sleep(1500); adb('shell', 'am', 'kill', APP); await sleep(1500)
  push({ tag: 't1', title: 'New request near you', body: 'Errands and shopping', ring: 'true' })
  await until(() => /New request near you/.test(notes()), 'no alert while the app is closed'); console.log(notes().split('\n').filter((l) => /NotificationRecord\(.*nativetest|android\.title=.*New request/.test(l)).map((l) => '  ' + l.trim().slice(0, 220)).join('\n'))
  adb('shell', 'cmd', 'statusbar', 'expand-notifications'); await see('New request near you', { ms: 15000 }); shot('alert-while-closed')
  push({ tag: 't1', over: 'true' }); await until(() => !/New request near you/.test(notes()), 'the alert stays after someone else took the job'); ok('an alert rings while the app is closed, and goes away when the job is taken')
  adb('shell', 'cmd', 'statusbar', 'collapse'); open(); await see('Finish your registration', { ms: 60000 })
  }, 'Finish your registration')

  const [me] = (await people.call(a, 'GET', '/admin/helpers')).data
  await part('ID and PAN', async () => {
  await tap('Continue registration', { scroll: true }); await see('1. Aadhaar card'); await sleep(1000); shot('papers')
  await type('Name on the Aadhaar card, in English', 'Ravi Test', { scroll: true }); await hideKeys()
  await type('Last 4 digits of the Aadhaar number', '2222', { scroll: true }); await hideKeys()
  await pick('Choose a photo', { scroll: true, first: true })
  const pic = await see('Photo to cover'); await sleep(1000)
  const at = (x, y) => [String(Math.round(pic.x1 + pic.w * x)), String(Math.round(pic.y1 + pic.h * y))]
  adb('shell', 'input', 'swipe', ...at(0.03, 0.72), ...at(0.6, 0.96), '900'); await sleep(800); shot('cover')
  await tap('Use this photo'); await see('✓ Covered', { scroll: true })
  await type('Name on the PAN card', 'Ravi Test', { scroll: true }); await hideKeys()
  await type('PAN number', 'ABCPK1234F', { scroll: true }); await hideKeys()
  await tap('Take a photo', { scroll: true }); await allowCamera(); await see('Put the whole card in the frame'); await sleep(2500); shot('camera-card'); await tap('Take the photo')   // the PAN card with our camera
  await see('Try again', { ms: 60000 }); await see(/^Use (this photo|it anyway)$/, { ms: 60000 }); await sleep(3000); shot('camera-card-taken'); await tap(/^Use (this photo|it anyway)$/)
  await tap(/^I agree/, { scroll: true }); shot('papers-filled')
  await tap('Send ID and PAN', { scroll: true }); await see('Registration: step 3 of 4'); shot('papers-sent')
  const kyc = (await people.call(a, 'GET', `/admin/helpers/${me.user_id}/kyc`)).data
  writeFileSync(join(dir, 'got.jpg'), await people.file(a, kyc.id_url))
  console.log('  ' + String(execFileSync('python3', [join(shots, '../pictures.py'), 'check', join(dir, 'got.jpg')])).trim()); ok('ID and PAN sent, with the Aadhaar number covered')
  }, 'Finish your registration')
  await part('police check', async () => {
  open(); await see('Finish your registration', { ms: 60000 }); await tap('Continue registration', { scroll: true })
  await type("Father's or husband's name, in English", 'Mohan Test', { scroll: true }); await hideKeys()
  await type('Where you live now', 'B-14 Sector 50 Noida 201301', { scroll: true }); await hideKeys()
  await tap('My permanent address is the same', { scroll: true })
  await tap(/^Which paper shows your address/, { scroll: true }); await sleep(800); await tap(/Voter/i)
  await pick('Choose a photo', { scroll: true, first: true }); await see('Take again', { scroll: true })
  await see('Take a photo', { scroll: true }); await pick('Choose a photo');   // the face: its buttons must be on the screen, or the first photo is chosen again
  await tap(/^I agree/, { scroll: true }); shot('police-filled')
  await tap('Send the details', { scroll: true }); await see('Registration: step 4 of 4'); ok('details for the police check sent')
  }, 'Finish your registration')
  await part('selfie with the camera', async () => {
  open(); await see('Finish your registration', { ms: 60000 }); await tap('Continue registration', { scroll: true })
  await tap('Start the selfie check'); await see('Your pose:'); shot('pose'); await tap('Take a photo')
  await allowCamera(); await see('Put your face in the oval'); await sleep(2500); shot('camera-face'); await tap('Take the photo')
  await see("We can't see your whole face in this photo.", { ms: 60000 }); shot('camera-try-again'); ok('the camera sees that no face is in the photo')   // the emulator's camera shows a made-up room
  await tap('Try again'); await see('Put your face in the oval'); await sleep(2500); await tap('Take the photo'); await tap('Use it anyway', { ms: 60000 })
  await see('Thank you!'); shot('thanks'); await tap('OK'); await see('Approval pending'); shot('pending'); ok('a selfie with the camera; only now it waits for approval')
  }, /Finish your registration|Approval pending/)
  if (failed.length) {   // the rest needs a finished registration
    const own = await people.signIn(mail), form = new FormData(); form.set('challenge', 'smile'); form.set('file', new Blob([readFileSync(join(dir, 'card.jpg'))], { type: 'image/jpeg' }), 's.jpg')
    await fetch('http://localhost:8090/verification/selfie', { method: 'POST', headers: { cookie: own.cookie, 'X-Requested-With': 'fetch' }, body: form }); open()
  }
  const home1 = /Finish your registration|Approval pending/
  await part('photo of the helper', async () => {
  await tap('Account'); await tap('My photo and checks', { scroll: true }); await see('My photo'); await pick('Choose a photo', { first: true }); await see('Delete'); shot('profile'); ok('a photo of the helper')
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await tap('Home')
  }, home1)

  await people.approve(a); await people.openBooking(a)
  const c = await people.customer(), job = await people.book(c, { photos_ok: true })
  await see('New request near you', { ms: 60000 }); await see(/Sector 50|201301/); await sleep(800); shot('request'); ok('a new request fills the screen by itself')
  await tap('Accept'); await see('When you arrive'); await sleep(800); shot('job'); ok('accepted')
  await part('chat', async () => {
  await tap('Chat with the customer', { scroll: true }); await tap('Asha'); await type('Type a message', 'I will come at 11'); shot('chat-keyboard'); await tap('Send')
  const [talk] = (await people.call(c, 'GET', '/conversations')).data
  await people.call(c, 'POST', `/conversations/${talk.conversation_id}/messages`, { body: 'Please ring the bell' }); await see('Please ring the bell', { ms: 8000 }); await hideKeys(); shot('chat'); ok('chat, both ways')
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await sleep(800); adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await see('When you arrive', { scroll: true })
  }, 'Requests')
  if (!screen().some(has('When you arrive'))) await upTo()
  sql(`update tasks set starts_at=now() where task_id='${job.task_id}'`)
  await type('Start code', (await people.task(c, job.task_id)).helpers[0].start_otp, { scroll: true }); shot('start-code'); await hideKeys()
  await tap('Start the task', { scroll: true })
  await part('visit photos', async () => {
  await see('Photos for the family', { scroll: true }); await pick('Choose photos', { scroll: true }); await see('Photo of the visit'); shot('visit-photos'); ok('photos of the visit')
  }, 'Requests')
  if (failed.includes('visit photos')) await upTo()
  await type('Short report for the customer', 'Bought everything', { scroll: true }); shot('report'); await hideKeys()
  await tap('Mark as finished', { scroll: true })
  await see("Enter the customer's happy code", { scroll: true })
  await type('Happy code', (await people.task(c, job.task_id)).helpers[0].finish_otp, { scroll: true }); await hideKeys()
  await tap('Complete the job', { scroll: true }); await see('Job completed.', { scroll: true }); await sleep(600); shot('completed'); ok('started, finished and completed with the codes')

  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await tap('My jobs'); await see('Completed'); shot('my-jobs')
  // in this test a sign-in must be renewed after one minute (ACCESS_TOKEN_MINUTES; 30 on the live server)
  for (let i = 0; i < 2; i++) {
    adb('shell', 'am', 'force-stop', APP); await sleep(70000)
    open(); await see('Requests', { ms: 60000 }); adb('shell', 'am', 'force-stop', APP)   // closed again as soon as the sign-in was renewed
    open(); await see('Requests', { ms: 60000 })
  }
  ok('still signed in after the app was closed for longer than one sign-in lasts')
  adb('shell', 'am', 'force-stop', APP); await sleep(70000)
  await fetch('http://localhost:8090/__busy/on'); open(); await see('My jobs', { ms: 60000 }); shot('server-busy'); await fetch('http://localhost:8090/__busy/off')
  open(); await see('Requests', { ms: 60000 }); ok('a busy server signs nobody out')
  adb('reverse', '--remove', 'tcp:8090'); open(); await see('Requests', { ms: 60000 }); await tap('My jobs'); await see(/No internet connection/, { ms: 60000 }); await see('Errands and shopping'); shot('no-internet'); ok('opens without internet, still signed in, and the jobs can be read')
  adb('reverse', 'tcp:8090', 'tcp:8090')
  await part('ratings and privacy', async () => {
  await tap('Account'); await tap('Ratings', { scroll: true }); await sleep(1500); shot('ratings'); adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
  await tap('Privacy policy', { scroll: true }); await see('Who we are'); shot('privacy'); adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); ok('ratings and the privacy policy')
  }, 'Requests')
  open(); await see('Requests', { ms: 60000 }); await tap('Account'); await tap('हिन्दी'); await see('खाता'); shot('hindi-account')
  await tap('मेरी सेवाएँ'); await see('₹199 प्रति घंटा'); shot('hindi-services'); ok('Hindi')
  await tap('होम'); await tap('मेरा खाली समय', { scroll: true }); await sleep(1500); shot('hindi-free-times')

  await part('a customer', async () => {
  open(); await see('होम', { ms: 60000 }); await tap('खाता'); await tap('English'); await tap('Sign out', { scroll: true }); await tap(/^sign out$/i)
  for (let i = 0; i < 3 && screen().some(has('Sign out?')); i++) await tap(/^sign out$/i)   // a tap while the question still opens is lost
  await see('Need help at home?'); await sleep(800); shot('visitor'); await tap('Book a helper'); await see('What do you need help with?'); await sleep(800); shot('choose-service'); ok('someone who is not signed in sees the services')
  await tap('Errands and shopping'); await see('Confirm booking'); shot('booking-form')
  await type('Address', 'B-14 Tower 2', { scroll: true }); await hideKeys()
  await type('Pincode', '201301', { scroll: true }); await see(/Gautam Buddha Nagar/, { scroll: true }); await hideKeys()
  await type('Your mobile number', people.phone(), { scroll: true }); await hideKeys()
  await type('Your name', 'Kavita', { scroll: true }); await hideKeys()
  const mine = `kavita${Date.now()}@example.com`
  await type('Your email', mine, { scroll: true }); await hideKeys(); await see(/^We ask .* near you/, { scroll: true }); shot('booking-filled')
  await tap('Confirm booking'); const sent = (await see(/Your code is \d{6}/)).text.match(/\d{6}/)[0]; shot('booking-code')
  await type('Code', sent, { goesOn: true }); await see('Thank you for your booking!', { ms: 40000 }); await hideKeys(); await sleep(800); shot('booked'); ok('booked, and the account was made on the way')
  const ravi = await people.signIn(mail), kavita = await people.signIn(mine), [t] = (await people.call(kavita, 'GET', '/tasks/mine')).data, code = async (k) => ({ otp: (await people.task(kavita, t.task_id)).helpers[0][k] })
  await people.call(ravi, 'POST', `/tasks/${t.task_id}/take`); await see('Confirmed'); await sleep(800); shot('booking-confirmed'); ok('the customer sees by itself that a helper comes')
  sql(`update tasks set starts_at=now() where task_id='${t.task_id}'`)
  await people.call(ravi, 'POST', `/tasks/${t.task_id}/start`, await code('start_otp')); await people.call(ravi, 'POST', `/tasks/${t.task_id}/finish`, { note: 'Bought everything', wellbeing: null })
  const happy = await code('finish_otp'); await see('Your happy code', { scroll: true }); await see(happy.otp.split('').join(' '), { scroll: true }); shot('happy-code'); ok('the happy code shows when the helper has finished')
  await people.call(ravi, 'POST', `/tasks/${t.task_id}/finish-code`, happy); await see('How was Ravi?', { scroll: true }); await tap(/^5 stars?$/i, { scroll: true }); await tap('Send rating', { scroll: true }); await see('You gave', { scroll: true }); shot('rated'); ok('completed and rated')
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await see('Welcome, Kavita!'); await sleep(800); shot('customer-home'); await tap('My bookings'); await see('Completed'); shot('customer-bookings')
  await tap('Account'); await see('Payments'); shot('customer-account'); await tap('Payments'); await see('Total spent'); shot('customer-payments'); adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); await tap('हिन्दी'); await tap('होम'); await sleep(1200); shot('customer-hindi'); ok('the customer\'s home, bookings, payments and Hindi')
  }, /./)
  if (failed.length) throw new Error(`Not good: ${failed.join(', ')}`)
  console.log('All good')
} catch (e) {
  console.error(e.message)
  try { shot('failed') } catch { /* no phone */ }
  process.exit(1)
}
