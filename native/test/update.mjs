// node test/update.mjs before.apk after.apk, on an emulator (.github/workflows/native-update.yml): a helper signs in to the earlier app,
// gets the native app as an update, and opens it.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as people from './people.mjs'

const APP = 'com.merasaathi.app', [before, after] = process.argv.slice(2)
const shots = join(new URL('.', import.meta.url).pathname, 'shots'); mkdirSync(shots, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1e8, timeout: 180000 })
let n = 0
const shot = (name) => writeFileSync(join(shots, `${++n}-${name}.png`), adb('exec-out', 'screencap', '-p'))
function screen() {
  let xml = ''
  for (let i = 0; i < 4 && !xml.includes('<hierarchy'); i++) try { adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml'); xml = String(adb('exec-out', 'cat', '/sdcard/ui.xml')) } catch { /* moving */ }
  return [...xml.matchAll(/<node [^>]*>/g)].map(([t]) => {
    const at = (k) => t.match(new RegExp(` ${k}="([^"]*)"`))?.[1] || '', [x1, y1, x2, y2] = at('bounds').match(/\d+/g).map(Number)
    return { text: at('text') || at('content-desc'), cls: at('class'), x: (x1 + x2) >> 1, y: (y1 + y2) >> 1, h: y2 - y1 }
  }).filter((e) => e.h > 8)
}
async function see(want, ms = 60000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(700)) {
    const all = screen(), slow = all.some((e) => /isn.*t responding/.test(e.text)) && all.find((e) => e.text === 'Wait')
    if (slow) { adb('shell', 'input', 'tap', String(slow.x), String(slow.y)); continue }
    const e = all.find((x) => want(x)); if (e) return e
  }
  throw new Error(`✗ not there: ${want}\n  ${screen().map((e) => e.text).filter(Boolean).join(' | ').slice(0, 1500)}`)
}
const words = (re) => (e) => re.test(e.text)
const open = () => adb('shell', 'monkey', '-p', APP, '-c', 'android.intent.category.LAUNCHER', '1')
const version = () => String(adb('shell', 'dumpsys', 'package', APP)).match(/versionCode=(\d+)/)[1]
try {
  adb('reverse', 'tcp:8090', 'tcp:8090')
  const mail = `ravi${Date.now()}@example.com`, me = await people.helper(mail)
  await people.call(me, 'PUT', '/helpers/me', { skills: ['errands'], pincode: '201301' })
  // the website asks for the code and signs in by itself, inside the earlier app: what matters is what that app keeps on the phone
  const index = join(new URL('.', import.meta.url).pathname, '../dist/index.html')
  writeFileSync(index, readFileSync(index, 'utf8').replace('<head>', `<head><script>(async () => {
    if (localStorage.testSignIn) return
    const ask = async (p, b) => (await fetch(p, { method: 'POST', headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' }, body: JSON.stringify({ app: 'companion', email: '${mail}', ...b }) })).json()
    const r = await ask('/auth/otp/verify', { code: (await ask('/auth/otp/request', {})).dev_code })
    if (r.user) { localStorage.testSignIn = 1; location.reload() }
  })()</script>`))
  adb('install', '-r', before); open(); await sleep(30000); shot('before'); console.log('version', version(), '|', screen().map((e) => e.text).filter(Boolean).join(' | ').slice(0, 600))
  await see(words(/Approval pending|waiting for approval/i)); console.log('✓ signed in to the earlier app')
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME'); await sleep(40000); adb('shell', 'am', 'force-stop', APP)
  adb('install', '-r', after); console.log('✓ installs over the earlier app, version', version())
  open(); await sleep(12000); await see(words(/Approval pending|Email me a code/)); shot('after')
  console.log(screen().some(words(/Approval pending/)) ? '✓ still signed in after the update' : '! opens, but asks to sign in once after the update')
  console.log('All good')
} catch (e) { console.error(e.message); try { shot('failed') } catch { /* no phone */ } process.exit(1) }
