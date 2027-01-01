// A new request fills the helper's screen and rings, like a ride on a driver's phone: Accept, "I'm not free", or answer it
// later from the list. It rings for half a minute. And the card that switches on alerts for
// when the website or app is closed (alerts.js).
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get, post } from '@shared/api.js'
import { howLong, rupees, when } from '@shared/format.js'
import { Err, useAction } from '@shared/ui.jsx'
import * as ws from '@shared/ws.js'
import { closeNotification, useAlerts } from './alerts.js'
import { Icon, SERVICE_ICONS } from './icons.jsx'
import { InstallSteps } from './install.jsx'
import './alerts.css'

const RING_MS = 30000
const NIGHT = () => { const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }).format()); return h < 8 || h >= 22 }
export const ANSWERED = 'request-answered'

// ---------------- the sound ----------------

let audio = null
const unlock = () => { audio ||= window.AudioContext ? new AudioContext() : null; if (audio?.state === 'suspended') audio.resume().catch(() => {}) }

// Two rising notes, twice, then a pause. Returns how to stop it.
export function ring(ms = RING_MS) {
  unlock()
  const out = audio?.createGain()
  const once = () => {
    navigator.vibrate?.([350, 150, 350, 150, 600])
    if (!out || audio.state !== 'running') return
    for (const [at, hz] of [[0, 784], [0.18, 1047], [0.5, 784], [0.68, 1047]]) {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at
      o.type = 'triangle'
      o.frequency.value = hz
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.6, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3)
      o.connect(g).connect(out)
      o.start(t)
      o.stop(t + 0.32)
    }
  }
  out?.connect(audio.destination)
  once()
  const every = setInterval(once, 1800)
  const stop = () => { clearInterval(every); clearTimeout(end); out?.disconnect(); navigator.vibrate?.(0) }
  const end = setTimeout(stop, ms)
  return stop
}

// ---------------- the request on the full screen ----------------

const KEY = 'requests-seen'   // rang already, or put off: this device doesn't show it again by itself
const seen = () => { try { return JSON.parse(localStorage.getItem(KEY)) || [] } catch { return [] } }
const see = (id) => { try { localStorage.setItem(KEY, JSON.stringify([id, ...seen().filter((x) => x !== id)].slice(0, 100))) } catch { /* private mode */ } }

export default function RequestAlert() {
  const [all, setAll] = useState([])
  const [gone, setGone] = useState(null)   // why the request that was on the screen left it
  const shown = useRef(null)
  const [, tick] = useState(0)
  const nav = useNavigate()
  const act = useAction()
  const box = useRef(null)
  const load = useCallback(() => {
    if (document.hidden && !audio) return
    get('/tasks/jobs/open').then((d) => setAll(d.jobs.filter((t) => (t.for_me || t.asked_me) && t.respond_by && !seen().includes(t.task_id)))).catch(() => {})
  }, [])
  useEffect(() => {
    load()
    const t = setInterval(load, 60000)   // in case the live connection drops
    const offWs = ws.subscribe((ev) => {
      if (ev.type === 'job.gone') {
        if (shown.current === ev.task_id) setGone('Another helper took this job, or it was cancelled.')
        setAll((x) => x.filter((j) => j.task_id !== ev.task_id))
        closeNotification(ev.task_id)
        window.dispatchEvent(new Event(ANSWERED))
      }
      if (ev.type === 'notify' && ['task_open', 'task_request'].includes(ev.kind)) load()
    })
    const back = () => { if (!document.hidden) load() }
    const fromSw = (e) => { if (e.data?.type === 'job-alert') load() }
    document.addEventListener('visibilitychange', back)
    document.addEventListener('pointerdown', unlock)   // browsers allow sound only after the first touch
    navigator.serviceWorker?.addEventListener('message', fromSw)
    const fromApp = window.Capacitor?.Plugins?.JobAlerts?.addListener('request', load)
    return () => { Promise.resolve(fromApp).then((x) => x?.remove()).catch(() => {}); clearInterval(t); offWs(); document.removeEventListener('visibilitychange', back); document.removeEventListener('pointerdown', unlock); navigator.serviceWorker?.removeEventListener('message', fromSw) }
  }, [load])

  const now = Date.now()
  const live = all.filter((t) => new Date(t.respond_by) > now)
  const job = live[0]
  const id = job?.task_id
  useEffect(() => {
    shown.current = id
    if (!id) return undefined
    setGone(null)
    box.current?.focus()
    closeNotification(id)
    const stop = NIGHT() ? () => {} : ring()
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => { stop(); clearInterval(t) }
  }, [id])
  useEffect(() => { if (!gone) return undefined; const t = setTimeout(() => setGone(null), 5000); return () => clearTimeout(t) }, [gone])

  if (!job) return gone ? <div className="ra-gone" role="status">{gone}</div> : null
  const done = () => { see(id); setAll((x) => x.filter((t) => t.task_id !== id)); window.dispatchEvent(new Event(ANSWERED)) }
  const accept = () => act.run(async () => {
    try { await post(`/tasks/${id}/take`) } catch (e) { if (e.status !== 409) throw e; done(); setGone(e.message); return }   // someone was faster
    done()
    nav(`/my-jobs/${id}`)
  })
  const decline = () => (!job.for_me || window.confirm('Decline this request? The customer asked only you.')) &&
    act.run(async () => { await post(`/tasks/${id}/decline`); done() })
  const left = Math.max(0, Math.round((new Date(job.respond_by) - now) / 1000))
  return (
    <div className="ra-back">
      <div className="ra" role="alertdialog" aria-modal="true" aria-labelledby="ra-title" tabIndex={-1} ref={box}>
        <span className="ra-bell" aria-hidden="true"><Icon name="bell-ring" size={34} /></span>
        <p className="ra-top" id="ra-title">{job.for_me ? 'A customer picked you' : 'New request near you'}</p>
        <h2>{SERVICE_ICONS[job.service_slug]} {job.service_name}</h2>
        <p className="ra-pay">You earn {rupees(job.my_share_paise)}</p>
        <dl>
          <div><dt>When</dt><dd>{when(job.starts_at)}{job.hours ? ` · ${job.hours} h` : job.duration_minutes ? ` · ${howLong(job.duration_minutes)}` : ''}</dd></div>
          <div><dt>Where</dt><dd translate="no">{[job.area, job.city, job.pincode].filter(Boolean).join(', ')}</dd></div>
        </dl>
        {job.details && <p className="ra-note" translate="no">{job.details}</p>}
        <button type="button" className="ra-yes" disabled={act.busy} onClick={accept}>Accept</button>
        <div className="ra-row">
          <button type="button" className="ghost" disabled={act.busy} onClick={decline}>I'm not free</button>
          <button type="button" className="ghost" disabled={act.busy} onClick={done}>Decide later</button>
        </div>
        <p className="small muted ra-left">{left < 3600 ? <>Time left: <b>{`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}</b></> : <>Answer by <b>{when(job.respond_by)}</b></>}{live.length > 1 && <> · <span>{`${live.length - 1} more waiting`}</span></>}</p>
        <Err>{act.error}</Err>
      </div>
    </div>
  )
}

// ---------------- switching alerts on ----------------

export function AlertsCard() {
  const a = useAlerts()
  const act = useAction()
  const [tried, setTried] = useState(false)
  if (!a.state || a.state === 'none') return null
  const on = () => act.run(async () => { unlock(); await a.turnOn() })
  const test = () => act.run(async () => { await a.test(); setTried(true) })
  if (a.state === 'on') {
    return (
      <div className="ra-on">
        <span><Icon name="bell-ring" size={18} /> <b className="ok">Job alerts are on</b></span>
        <button type="button" className="tk-link" disabled={act.busy} onClick={test}>Try it</button>
        <button type="button" className="tk-link" disabled={act.busy} onClick={() => act.run(a.turnOff)}>Turn off</button>
        {tried && <p className="small" role="status">Lock your phone now. The alert comes in a few seconds. If you hear nothing, check the sound and "Do not disturb".</p>}
        <Err>{act.error}</Err>
      </div>
    )
  }
  return (
    <section className="card ra-card" aria-label="Job alerts">
      <span className="ra-bell" aria-hidden="true"><Icon name="bell-ring" size={26} /></span>
      <div className="stack">
        <b>{a.state === 'later' ? 'Job alerts on your phone come soon' : 'Turn on job alerts'}</b>
        {a.state === 'later' ? <p>They come with the next version of the app. Until then we email you each new request.</p>
          : <p>Your phone tells you at once when a customer near you needs help, even when this is closed. The first helper to accept gets the job.</p>}
        {a.state === 'ask' && <div><button type="button" disabled={act.busy} onClick={on}>Turn on alerts</button></div>}
        {a.state === 'denied' && (a.settings
          ? <div><button type="button" onClick={a.settings}>Open the phone's settings</button></div>
          : <p>Notifications are blocked for this website. Open your browser's settings for this website, allow notifications, then come back here.</p>)}
        {a.state === 'install' && <><p>On an iPhone, first add this website to your home screen, then open it from there:</p><InstallSteps kind="iphone" /></>}
        <Err>{act.error}</Err>
      </div>
    </section>
  )
}
