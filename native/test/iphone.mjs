// Uses the app on a simulated iPhone (.github/workflows/native-iphone.yml): someone new books a service and sees who comes, then a
// helper signs in and looks at the job. The taps are made by Maestro (maestro.dev). Android's run (drive.mjs) goes through more.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import * as people from './people.mjs'

const APP = 'com.merasaathi.app.nativetest'
const shots = join(new URL('.', import.meta.url).pathname, 'shots'), dir = mkdtempSync(join(tmpdir(), 'saathi-'))
mkdirSync(shots, { recursive: true })
let n = 0
const q = JSON.stringify
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const any = (s) => q(`[^A-Za-z]*${esc(s)}.*`)   // a button's name begins with its icon
const see = (s) => `- extendedWaitUntil: { visible: ${any(s)}, timeout: 240000 }`
const find = (s) => `- scrollUntilVisible: { element: { text: ${any(s)} }, direction: DOWN, timeout: 40000, speed: 30, centerElement: true }`
const tap = (s) => `- tapOn: { text: ${any(s)}, retryTapIfNoChange: false }`
const last = (s) => `- tapOn: { text: ${q(esc(s))}, index: 1 }`   // the field, after its label of the same name
const type = (s, text) => [last(s), `- inputText: ${q(text)}`, '- swipe: { start: "50%, 32%", end: "50%, 27%", duration: 300 }']   // a pull closes the keyboard
const shot = (name) => ['- waitForAnimationToEnd: { timeout: 3000 }', `- takeScreenshot: ${q(`${String(++n).padStart(2, '0')}-${name}`)}`]
const failed = []   // the next part is tried all the same: a Mac run takes long
function there() {   // what the phone tells a screen reader, and so Maestro
  try { return [...new Set([...String(execFileSync('maestro', ['hierarchy'], { maxBuffer: 1e9, timeout: 200000, stdio: ['ignore', 'pipe', 'ignore'] })).matchAll(/"(?:accessibilityText|text|title|hintText|value)" ?: ?"([^"]+)"/g)].map((m) => m[1]))].join(' | ').slice(0, 3000) } catch (e) { return e.message }
}
function collect() {   // Maestro keeps its pictures in a folder of the run; older versions put them where they are started
  const kept = join(homedir(), '.maestro', 'tests')
  for (const f of existsSync(kept) ? readdirSync(kept, { recursive: true }) : []) { const name = f.split('/').at(-1); if (/^\d\d-.*\.png$/.test(name)) copyFileSync(join(kept, f), join(shots, name)) }
}
function flow(what, steps, fresh = false) {
  const f = join(dir, 'flow.yaml')
  writeFileSync(f, [`appId: ${APP}`, '---', ...(fresh ? ['- launchApp: { clearState: true }'] : []), ...steps.flat()].join('\n'))
  try { execFileSync('maestro', ['test', f], { stdio: 'inherit', timeout: 900000, cwd: shots }) } catch (e) { execFileSync('xcrun', ['simctl', 'io', 'booted', 'screenshot', join(shots, `${++n}-failed.png`)]); failed.push(what); console.log(`✗ ${what}\n  there: ${there()}`); return } finally { collect() }
  console.log(`✓ ${what}`)
}

try {
  const a = await people.admin(), mail = `ravi${Date.now()}@example.com`, ravi = await people.helper(mail)
  await people.call(ravi, 'PUT', '/helpers/me', { skills: ['errands'], pincode: '201301' })
  await people.call(a, 'POST', `/admin/helpers/${ravi.user_id}/decide`, { status: 'approved', badges: [], note: '' }); await people.openBooking(a)
  await new Promise((r) => setTimeout(r, 31000))   // the services read the switches again every half minute

  // the first start on GitHub's Mac is slow: watch it, and only then begin
  execFileSync('xcrun', ['simctl', 'launch', 'booted', APP]); const began = Date.now()
  for (let i = 0; i < 2; i++) { await new Promise((r) => setTimeout(r, 10000)); execFileSync('xcrun', ['simctl', 'io', 'booted', 'screenshot', join(shots, `start-after-${Math.round((Date.now() - began) / 1000)}s.png`)], { stdio: 'ignore' }) }
  console.log(String(execFileSync('xcrun', ['simctl', 'spawn', 'booted', 'log', 'show', '--last', '2m', '--style', 'compact', '--predicate', 'process == "Saathi" OR subsystem == "com.facebook.react.log"'], { maxBuffer: 1e9 })).split('\n').filter((l) => /react|error|fault|javascript/i.test(l)).slice(0, 60).join('\n').slice(0, 9000))

  const mine = `kavita${Date.now()}@example.com`
  flow('someone who is not signed in sees the services', [see('Need help at home?'), shot('start'), tap('Book a helper'), see('What do you need help with?'), shot('choose-service'), tap('Errands and shopping')], true)
  flow('the booking form is filled in', [see('Confirm booking'), shot('booking-form'), find('Address'), type('Address', 'B-14 Tower 2'), shot('keyboard'), find('Pincode'), type('Pincode', '201301'), find('Your mobile number'), type('Your mobile number', people.phone()), find('Your name'), type('Your name', 'Kavita'), find('Your email'), type('Your email', mine), shot('booking-filled')])
  flow('the code comes by email', [tap('Confirm booking')])
  flow('the code is typed in', [see('Test mode'), shot('booking-code'), '- copyTextFrom: { text: ".*Your code is.*" }', last('Code'), '- inputText: ${maestro.copiedText.match(/[0-9]{6}/)[0]}', see('Thank you for your booking!'), shot('booked')])
  const kavita = await people.signIn(mine), [t] = (await people.call(kavita, 'GET', '/tasks/mine')).data
  await people.call(ravi, 'POST', `/tasks/${t.task_id}/take`)
  flow('the customer sees by itself that a helper comes', [see('Confirmed'), shot('confirmed')])
  flow('home, bookings and account', ['- launchApp', see('Welcome, Kavita!'), shot('home'), tap('My bookings'), see('My bookings'), shot('bookings'), tap('Account'), see('My profile'), shot('account'), find('Sign out'), tap('Sign out'), see('Sign out?'), shot('question'), '- tapOn: { text: "Sign out", index: 0 }', see('Need help at home?')])
  flow('a helper signs in and opens the job', [type('Email', mail), tap('Email me a code'), see('Test mode'), '- copyTextFrom: { text: ".*Your code is.*" }', last('Code'), '- inputText: ${maestro.copiedText.match(/[0-9]{6}/)[0]}', see('Requests'), shot('helper-home'), tap('My jobs'), see('Errands and shopping'), tap('Errands and shopping'), see('When you arrive'), shot('job')])
  if (failed.length) throw new Error(`✗ ${failed.length} failed: ${failed.join('; ')}`)
  console.log('All good')
} catch (e) { console.error(e.message); process.exit(1) }
