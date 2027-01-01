// Opens the test app on an Android emulator or iPhone simulator and uses it like a person: node test/drive.mjs android|ios
// The app shows the website built from this branch (web/dist/companion) with the live website's public data.
// Read-only: nothing is ever sent to the live website, only public pages are read.
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'

const platform = process.argv[2]
const LIVE = 'https://mera-saathi.com'
const here = new URL('.', import.meta.url).pathname
const dist = join(here, '../../web/dist/companion')
const shots = join(here, 'shots')
mkdirSync(shots, { recursive: true })
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/json' }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- the page asks here what to do next, and answers
let todo = null, waiting = null
const REMOTE = `<script>(async () => { for (;;) { try {
  const r = await fetch('/__next'); const js = await r.text()
  if (!js) { await new Promise((x) => setTimeout(x, 200)); continue }
  let out; try { out = await (0, eval)(js) } catch (e) { out = 'ERROR ' + e.message }
  await fetch('/__done', { method: 'POST', body: JSON.stringify(out ?? null) })
} catch { await new Promise((x) => setTimeout(x, 500)) } } })()</script>`
function page(js, ms = 20000) {
  return new Promise((ok, no) => {
    const t = setTimeout(() => { todo = waiting = null; no(new Error(`The page did not answer: ${js}`)) }, ms)
    waiting = (v) => { clearTimeout(t); waiting = null; ok(v) }
    todo = js
  })
}
async function until(what, js, ms = 30000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    last = await page(js, 25000).catch((e) => e.message)
    if (last === true) { console.log(`✓ ${what}`); return }
    await sleep(400)
  }
  shot('failed')
  throw new Error(`✗ ${what} (last answer: ${last})`)
}

const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0]
  if (path === '/__next') { const js = todo; todo = null; return res.end(js || '') }
  if (path === '/__done') { let b = ''; for await (const c of req) b += c; waiting?.(JSON.parse(b)); return res.end() }
  const file = path !== '/' && extname(path) && TYPES[extname(path)]
  const wantsPage = (req.headers.accept || '').includes('text/html')
  try {
    if (file && !path.startsWith('/media/')) { const body = readFileSync(join(dist, path)); res.setHeader('Content-Type', file); return res.end(body) }
    if (wantsPage) { res.setHeader('Content-Type', 'text/html'); return res.end(readFileSync(join(dist, 'index.html'), 'utf8').replace('<head>', `<head>${REMOTE}`)) }
    if (path.startsWith('/auth/')) { res.statusCode = 401; return res.end('{"detail":"Sign in first"}') }
    if (req.method !== 'GET') { res.statusCode = 204; return res.end() }
    const r = await fetch(LIVE + req.url, { headers: { 'X-Requested-With': 'fetch' }, signal: AbortSignal.timeout(15000) })
    res.statusCode = r.status
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json')
    res.end(Buffer.from(await r.arrayBuffer()))
  } catch (e) { res.statusCode = 502; res.end(JSON.stringify({ detail: e.message })) }
})
const listen = () => new Promise((ok) => server.listen(5180, '0.0.0.0', ok))
const stop = () => new Promise((ok) => { server.close(ok); server.closeAllConnections() })

// ---- the phone
const APP = platform === 'ios' ? 'com.merasaathi.app' : 'com.merasaathi.app.test'
const sh = (cmd, ...a) => execFileSync(cmd, a, { maxBuffer: 1e8, timeout: 180000 })   // a phone that crashed never answers
const adb = (...a) => sh('adb', ...a)
const sim = (...a) => sh('xcrun', 'simctl', ...a)
const open = () => (platform === 'ios' ? sim('launch', '--terminate-running-process', 'booted', APP)
  : (adb('shell', 'am', 'force-stop', APP), adb('shell', 'am', 'start', '-W', '-n', `${APP}/com.merasaathi.app.MainActivity`)))
const shot = (name) => {
  const f = join(shots, `${platform}-${name}.png`)
  if (platform === 'ios') sim('io', 'booted', 'screenshot', f)
  else writeFileSync(f, adb('exec-out', 'screencap', '-p'))
}
const back = () => adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
const inFront = () => String(adb('shell', 'dumpsys', 'activity', 'activities')).match(/(topResumedActivity|ResumedActivity).*/)?.[0].includes(APP)

// a page that is just closing can take the order with it, so ask a second time
const go = (to) => { const js = `setTimeout(() => location.assign('${to}'), 300), true`; return page(js).catch(() => page(js)) }
const tap = (href) => page(`document.querySelector('.app-tabs a[href="${href}"]').click()`)
try {
  await listen()
  if (platform === 'android') adb('reverse', 'tcp:5180', 'tcp:5180')
  open()
  await until('the app opens the website', `!!document.querySelector('.app-tabs') && document.querySelectorAll('.app-tabs a').length >= 4`, 120000)
  await until('the page knows which phone it is on', `Capacitor.getPlatform() === '${platform}'`)
  await until('the phone tools are connected', `['App', 'Share', 'Browser'].every((p) => Capacitor.Plugins[p])`)
  await until('the phone answers the page', `Capacitor.Plugins.App.getInfo().then((i) => i.id === '${APP}')`)
  await page(`for (const v of ['v1', 'v2']) localStorage.setItem('cookie-consent-' + v, '{"essential":true}')`)
  await sleep(3000)
  shot('0-first-open')
  open()
  await until('it opens again', `!!document.querySelector('.app-tabs')`, 60000)
  console.log('safe area:', await page(`JSON.stringify({ top: getComputedStyle(document.body).paddingTop, bottom: getComputedStyle(document.body).paddingBottom, h: innerHeight, w: innerWidth, bar: document.querySelector('.app-tabs').getBoundingClientRect().bottom })`))
  await sleep(4000)
  shot('1-home')
  await tap('/our-services')
  await until('no page is wider than the phone', `document.documentElement.scrollWidth <= innerWidth && (document.querySelector('.lp-nav')?.scrollWidth ?? 0) <= innerWidth`)
  await until('the Services button works', `location.pathname === '/our-services'`)
  await sleep(4000)
  shot('2-services')
  if (platform === 'android') { back(); await until('back goes to the page before', `location.pathname === '/'`) }
  // while the live website only hires helpers (Admin → Helpers by area) there is a Join button instead of Book
  const booking = await page(`!!document.querySelector('.app-tabs a[href="/book"]')`)
  console.log(booking ? 'the website takes bookings' : 'the website is hiring helpers')
  if (!booking) {
    for (const [href, name] of [['/become-a-helper', 'Join'], ['/contact', 'Contact']]) {
      await tap(href)
      await until(`the ${name} button works`, `location.pathname === '${href}' && document.querySelector('h1, h2')?.innerText.length > 3`)
      await sleep(4000)
      shot(`3-${name.toLowerCase()}`)
    }
    if (platform === 'android') { back(); await until('back goes from Contact to Join', `location.pathname === '/become-a-helper'`) }
    // the same pages in Hindi, for the Hindi store page
    for (const [href, name] of [['/', 'home'], ['/our-services', 'services'], ['/become-a-helper', 'join'], ['/contact', 'contact']]) {
      await go(`${href}?lang=hi`)
      await sleep(1500)
      await until(`${name} in Hindi`, `location.pathname === '${href}' && !!document.querySelector('.app-tabs') && /[\u0900-\u097f]/.test(document.querySelector('.app-tabs').innerText)`)
      await sleep(4000)
      shot(`hi-${name}`)
    }
    await go('/?lang=en')
    await sleep(1500)
    await until('back to English', `location.pathname === '/' && /Home/.test(document.querySelector('.app-tabs')?.innerText)`)
  }
  if (booking) await tap('/book')
  if (booking) await until('the Book button opens the booking', `!!document.querySelector('.bp-back')`)
  if (booking) { await sleep(4000); shot('3-book') }
  if (booking && platform === 'android') {
    await page(`document.querySelector('.bp [class^="sp-"] button, .bp button[class^="sp-"], .bp .sp-list button')?.click()`)
    back()
    await until('back closes the booking or its step', `!document.querySelector('.bp-back') || !document.querySelector('.bp-at-confirm')`)
    await page(`document.querySelector('.bp-ico[aria-label=Close]')?.click()`)
    await until('the booking is closed', `!document.querySelector('.bp-back') && location.pathname === '/'`)
  }
  await tap(platform === 'android' || !booking ? '/signin' : '/')
  if (booking && platform === 'ios') { await page(`document.querySelector('.bp-ico[aria-label=Close]')?.click()`); await tap('/signin') }
  await until('the Sign in button works', `location.pathname === '/signin'`)
  await sleep(1500)
  shot('4-sign-in')
  if (platform === 'android') {
    await tap('/')
    await until('home again', `location.pathname === '/'`)
    back()
    await sleep(2500)
    if (inFront()) throw new Error('✗ back on the home page should leave the app')
    console.log('✓ back on the home page leaves the app')
  }
  if (platform === 'android') {   // a request comes while the app is closed (the test app's TestAlert stands in for the server)
    await until('the app has its alerts', `!!Capacitor.Plugins.JobAlerts && Capacitor.Plugins.JobAlerts.status().then((s) => ['unavailable', 'prompt', 'granted'].includes(s.state))`)
    adb('shell', 'pm', 'grant', APP, 'android.permission.POST_NOTIFICATIONS')
    open()   // in front again, as when a helper taps "Turn on alerts"
    await until('Firebase knows this phone', `Capacitor.Plugins.JobAlerts.enable().then((r) => { window.__token = r.token; return r.state === 'granted' && r.token?.length > 100 })`, 90000)
    if (process.env.REAL_ALERT) writeFileSync(process.env.REAL_ALERT, await page('window.__token'))   // for a try with a real alert from the server
    adb('shell', 'input', 'keyevent', 'KEYCODE_HOME')
    adb('shell', 'am', 'kill', APP)
    const send = (...a) => adb('shell', `am broadcast -f 0x20 -n ${APP}/com.merasaathi.app.TestAlert --es tag t1 ${a.join(' ')}`)
    const alerts = () => String(adb('shell', 'dumpsys', 'notification', '--noredact')).split('NotificationRecord(').slice(1).filter((x) => x.includes(`pkg=${APP}`)).map((x) => x.match(/channel=(\w+)/)?.[1])
    // For two minutes after it starts, Android 16 holds back every app's banners ("Notification cooldown"): wait until that is over
    while (parseFloat(String(adb('shell', 'cat', '/proc/uptime'))) < 270) await sleep(5000)
    adb('shell', 'locksettings', 'set-disabled', 'false')   // a lock screen, as on a real phone
    adb('logcat', '-b', 'events', '-c')
    send(`--es title 'New request: Errands and shopping' --es body '₹199 · 04 Jan, 04:30 PM · Sector 50'`)
    for (const n of [1, 2, 3, 4]) { await sleep(700); shot(`6-alert-${n}`) }   // the banner stays about 5 seconds; this phone draws slowly
    const lines = (text, want, n) => String(text).split('\n').filter((x) => want.test(x)).slice(-n).map((x) => x.trim().slice(0, 300)).join('\n  ')
    const setting = (where, key) => String(adb('shell', 'settings', 'get', where, key)).trim()
    console.log('set up:', setting('global', 'device_provisioned'), setting('secure', 'user_setup_complete'), '· banners:', setting('global', 'heads_up_notifications_enabled'))
    // notification_alert: which one, buzz, sound, light, ...
    console.log('alerted:\n ', lines(adb('logcat', '-b', 'events', '-d'), /notification_alert/, 5))
    console.log('sound now:\n ', lines(adb('shell', 'dumpsys', 'notification', '--noredact'), /mSoundNotificationKey|mVibrateNotificationKey/, 4))
    adb('shell', 'cmd', 'statusbar', 'expand-notifications')
    await sleep(5000)
    shot('6-alert-list')
    adb('shell', 'cmd', 'statusbar', 'collapse')
    if (!alerts().includes('requests_ring')) throw new Error(`✗ the phone rings for a request (alerts: ${alerts()})`)
    console.log('✓ the phone rings for a request while the app is closed')
    adb('shell', 'input', 'keyevent', 'KEYCODE_SLEEP')
    await sleep(1500)
    send(`--es title 'New request: Errands and shopping' --es body '₹199 · 04 Jan, 04:30 PM · Sector 50'`)
    adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP')
    await sleep(2500)
    shot('7-alert-locked')
    send('--ez over true')
    await sleep(1500)
    if (alerts().length) throw new Error(`✗ the alert goes away when someone else takes the job (alerts: ${alerts()})`)
    console.log('✓ the alert goes away when someone else takes the job')
    adb('shell', 'wm', 'dismiss-keyguard')
    if (process.env.REAL_ALERT) {   // the app is closed; the server sends the alert, which can take minutes
      adb('shell', 'input', 'keyevent', 'KEYCODE_HOME')
      adb('shell', 'am', 'kill', APP)
      const wait = async (what, ok) => { for (let i = 0; !ok(); i++) { if (i > 1200) throw new Error(`✗ ${what}`); await sleep(500) } console.log(`✓ ${what}`, new Date().toISOString()) }
      await wait('a real alert rings in the closed app', () => alerts().includes('requests_ring'))
      for (const n of [1, 2, 3]) { shot(`8-real-${n}`); await sleep(500) }
      await wait('the server takes it away again', () => !alerts().length)
    }
  }
  await stop()
  open()
  await sleep(9000)
  shot('5-no-connection')
  await listen()
  if (platform === 'android') {   // tap where "Try again" is on the page (5-no-connection.png)
    const [w, h] = String(adb('shell', 'wm', 'size')).match(/\d+x\d+/)[0].split('x')
    adb('shell', 'input', 'tap', String(Math.round(w / 2)), String(Math.round(h * 0.6425)))
    await until('"Try again" brings the website back', `!!document.querySelector('.app-tabs')`)
  }
  console.log('All good')
  process.exit(0)
} catch (e) {
  console.error(e.message)
  try { shot('failed') } catch { /* no phone */ }
  process.exit(1)
}
