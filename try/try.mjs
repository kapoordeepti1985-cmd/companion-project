import { chromium } from 'playwright-core'; import { createServer } from 'http'; import { readFileSync } from 'fs'; import { execFileSync } from 'child_process'
const py = (...a) => String(execFileSync('python3', ['try/send.py', ...a])).trim()
createServer((q, r) => { if (q.url === '/sw.js') { r.setHeader('Content-Type', 'text/javascript'); r.end(readFileSync('web/companion/public/sw.js')) } else { r.setHeader('Content-Type', 'text/html'); r.end('<h1>x') } }).listen(5174)
const c = await chromium.launchPersistentContext('/tmp/prof', { channel: 'chrome', headless: false, ignoreDefaultArgs: ['--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--disable-extensions', '--disable-client-side-phishing-detection', '--disable-sync', '--disable-features'], permissions: ['notifications'] })
await c.grantPermissions(['notifications'], { origin: 'http://localhost:5174' })
const p = await c.newPage(); await p.goto('http://localhost:5174/')
const sub = await p.evaluate(async (key) => { await navigator.serviceWorker.register('/sw.js'); const reg = await navigator.serviceWorker.ready
  const k = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0))
  let e; for (let i = 0; i < 5; i++) { try { return JSON.stringify(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k })) } catch (x) { e = x; await new Promise((r) => setTimeout(r, 3000)) } } throw e }, py('key'))
const sw = c.serviceWorkers()[0]; sw.on('console', (m) => console.log('sw:', m.text())); await sw.evaluate(() => { self.addEventListener('push', (e) => console.log('push came')) }); console.log(await p.evaluate(() => Notification.permission))
await p.goto('about:blank')   // the website is closed
const shown = () => sw.evaluate(async () => (await self.registration.getNotifications()).map((n) => [n.title, n.body, n.tag]))
await new Promise((r) => setTimeout(r, 8000))
const again = await sw.evaluate(async () => JSON.stringify(await self.registration.pushManager.getSubscription())); console.log('same subscription:', again === sub)
const t = Date.now(); console.log(py('send', again, JSON.stringify({ title: 'New request: Errands', body: '₹199 · Sector 50', tag: 'a', ring: true })))
let got = []; while (!(got = await shown()).length && Date.now() - t < 30000) await new Promise((r) => setTimeout(r, 200))
console.log(Date.now() - t, 'ms', JSON.stringify(got)); if (!got.length) process.exit(1)
console.log(py('send', again, JSON.stringify({ over: true, tag: 'a' })))
while ((await shown()).length) { if (Date.now() - t > 60000) process.exit(2); await new Promise((r) => setTimeout(r, 200)) }
console.log('gone again'); process.exit(0)
