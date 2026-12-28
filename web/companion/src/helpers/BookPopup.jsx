// The "Book a helper" popup: category → service → day and time → address and helper → confirm. A visitor can do all of
// it; only confirming asks them to log in or sign up, and then the booking (or the payment) goes ahead by itself.
// It sits above all pages (App.jsx), so signing in changes the page behind it but not what was chosen.
// Any link to /book opens it, and for a visitor who isn't signed in, so does any link to /book/<service>.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { post, setAuth } from '@shared/api.js'
import { EmailSignIn, useAuth } from '@shared/auth.jsx'
import { payOnline } from '@shared/brand.js'
import { Calendar } from '@shared/Calendar.jsx'
import { dayLabel, indiaDay } from '@shared/format.js'
import { Err, Loading, useAction } from '@shared/ui.jsx'
import { CATEGORY_ICONS, SERVICE_ICONS } from './content.js'
import { BookForm, START_TIMES } from './Customer.jsx'
import { priceLine, useCatalogue } from './HelperSite.jsx'
import './book.css'

// kept until the tab closes: on a phone, opening the email app for the code can reload this page
const KEY = 'saathi.booking'
const load = () => { try { const v = JSON.parse(sessionStorage.getItem(KEY)); return v && { ...v, confirm: false } }   // never book by itself after a reload
  catch { return null } }
const store = (v) => { try { if (v) sessionStorage.setItem(KEY, JSON.stringify(v)); else sessionStorage.removeItem(KEY) } catch { /* private mode */ } }

const PopupCtx = createContext(() => {})

export function BookPopupProvider({ on, title = 'Book a helper', children }) {
  const { user } = useAuth()
  const [choice, setChoice] = useState(() => (on ? load() : null))   // null: closed
  const from = useRef(null)
  useEffect(() => { store(choice) }, [choice])
  const open = (slug = null, helper = null) => {
    from.current = document.activeElement
    setChoice({ step: slug ? 'when' : 'category', slug, helper })
  }
  const close = () => { setChoice(null); setTimeout(() => from.current?.isConnected && from.current.focus()) }
  const onClick = (e) => {
    const a = on && e.target.closest?.('a[href]')
    if (!a || a.target || a.origin !== window.location.origin || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const m = /^\/book(?:\/([a-z0-9_]+))?$/.exec(a.pathname)
    if (!m || (user && (m[1] || user.role !== 'seeker'))) return   // signed in: /book/<service> is a page of its own
    e.preventDefault()   // the router leaves a click alone once this is set
    open(m[1], new URLSearchParams(a.search).get('helper'))
  }
  return (
    <PopupCtx.Provider value={open}>
      <div style={{ display: 'contents' }} onClickCapture={onClick} inert={!!choice}>{children}</div>
      {choice && <Popup title={title} choice={choice} setChoice={setChoice} onClose={close} />}
    </PopupCtx.Provider>
  )
}

// someone came straight to /book or /book/<service>: the popup opens over the homepage
export function OpenBooking({ slug, helper }) {
  const open = useContext(PopupCtx)
  const nav = useNavigate()
  useEffect(() => { open(slug, helper); nav('/', { replace: true }) }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

const time12 = (t) => { const h = +t.slice(0, 2); return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? 'am' : 'pm'}` }
const PARTS = [['Morning', '00:00', '12:00'], ['Afternoon', '12:00', '17:00'], ['Evening', '17:00', '24:00']]

// the start times of a day that can still be booked
function freeTimes(day, cat) {
  const first = Date.now() + cat.lead_hours * 3600e3 + 10 * 60e3   // ten minutes to finish the booking
  const last = Date.now() + cat.max_days_ahead * 86400e3
  return START_TIMES.filter((t) => { const at = new Date(`${day}T${t}:00+05:30`).getTime(); return at >= first && at <= last })
}

function Popup({ title, choice, setChoice, onClose }) {
  const { user } = useAuth()
  const [cat, err] = useCatalogue()
  const [signedInBefore] = useState(!!user)
  const box = useRef(null)
  const set = (change) => setChoice((c) => (c ? { ...c, ...change } : c))
  const item = cat?.services.find((s) => s.slug === choice.slug)
  const timeOk = !!(cat && choice.day && choice.start && freeTimes(choice.day, cat).includes(choice.start))
  // never past a step whose answer is missing, e.g. a service hidden since, or a time that has gone by
  const step = choice.step === 'category' ? 'category'
    : choice.step === 'service' && choice.category ? 'service'
      : !item ? 'category' : choice.step === 'when' || !timeOk ? 'when' : choice.confirm && user?.role !== 'seeker' ? 'login' : 'details'

  useEffect(() => {
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = overflow }
  }, [])
  useEffect(() => { if (!box.current?.contains(document.activeElement)) box.current?.focus(); box.current?.scrollTo(0, 0) }, [step])
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && !box.current?.querySelector('.modal-back') && onClose()   // the payment box closes first
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })

  const steps = ['category', 'service', 'when', 'details', ...(signedInBefore ? [] : ['login'])]
  const category = choice.category || item?.category
  const back = { service: 'category', when: 'service', details: 'when', login: 'details' }[step]
  const heading = {
    category: 'What do you need help with?', service: cat?.categories[category] || 'Choose a service', when: 'When should the helper come?',
    details: 'Where, and who should come?', login: 'Log in to confirm',
  }[step]
  return (
    <div className="bp-back">
      <div className={`bp bp-at-${step}`} role="dialog" aria-modal="true" aria-labelledby="bp-title" ref={box} tabIndex={-1}>
        <div className="bp-head">
          {back ? <button type="button" className="bp-ico" aria-label="Back" onClick={() => set({ step: back, category, confirm: false })}>‹</button> : <span />}
          <span>{title} <span className="muted">· Step {steps.indexOf(step) + 1} of {steps.length}</span></span>
          <button type="button" className="bp-ico" aria-label="Close" onClick={onClose}>✕</button>
          <div className="bp-bar" aria-hidden="true"><i style={{ width: `${((steps.indexOf(step) + 1) / steps.length) * 100}%` }} /></div>
        </div>
        <div className="bp-body">
          <h2 id="bp-title">{heading}</h2>
          {item && ['when', 'login', 'details'].includes(step) && (
            <p className="bp-sum"><span aria-hidden="true">{SERVICE_ICONS[item.slug] || CATEGORY_ICONS[item.category] || '✨'}</span>
              <span><b>{item.name}</b> <span className="muted">{priceLine(item)}</span>
                {step !== 'when' && <><br />{dayLabel(choice.day)}, {time12(choice.start)} <button type="button" className="tk-link" onClick={() => set({ step: 'when', confirm: false })}>Change</button></>}</span></p>
          )}
          {err ? <Err>{err}</Err> : !cat ? <Loading /> : <>
            {step === 'category' && (
              <div className="bp-cats">
                {Object.entries(cat.categories).filter(([key]) => cat.services.some((s) => s.category === key)).map(([key, name]) => (
                  <button key={key} type="button" className={key === category ? 'bp-opt on' : 'bp-opt'} onClick={() => set({ step: 'service', category: key })}>
                    <span className="bp-emoji" aria-hidden="true">{CATEGORY_ICONS[key] || '✨'}</span><b>{name}</b>
                  </button>
                ))}
              </div>
            )}
            {step === 'service' && (
              <div className="bp-svcs">
                {cat.services.filter((s) => s.category === category).map((s) => (
                  <button key={s.slug} type="button" className={s.slug === choice.slug ? 'bp-opt on' : 'bp-opt'} onClick={() => set({ step: 'when', slug: s.slug, ...(s.slug === choice.slug ? {} : { helper: null }) })}>
                    <span className="bp-emoji" aria-hidden="true">{SERVICE_ICONS[s.slug] || CATEGORY_ICONS[s.category] || '✨'}</span>
                    <span><b>{s.name}</b><small>{s.description}</small><small className="bp-price">{priceLine(s)}</small></span>
                  </button>
                ))}
              </div>
            )}
            {step === 'when' && <When cat={cat} choice={choice} set={set} ok={timeOk} />}
            {step === 'login' && <Login choice={choice} set={set} />}
            {/* stays in place while the time is changed, so nothing typed is lost */}
            {item && timeOk && (
              <div hidden={step !== 'details'}>
                <BookForm key={item.slug} slug={item.slug} wanted={choice.helper} slot={{ day: choice.day, start: choice.start }}
                  draft={choice.form} onDraft={(form, helper) => set({ form, ...(helper ? { helper } : {}) })}
                  onSignIn={() => set({ confirm: true })} confirm={choice.confirm} onConfirm={() => set({ confirm: false })} onBooked={onClose} />
              </div>
            )}
          </>}
        </div>
      </div>
    </div>
  )
}

function When({ cat, choice, set, ok }) {
  const [min, max] = useMemo(() => {
    let n = 0
    while (n < cat.max_days_ahead && !freeTimes(indiaDay(n), cat).length) n++
    return [indiaDay(n), indiaDay(cat.max_days_ahead)]
  }, [cat])
  const free = choice.day ? freeTimes(choice.day, cat) : []
  const times = useRef(null)
  const pickDay = (day) => {
    set({ day, ...(choice.start && !freeTimes(day, cat).includes(choice.start) ? { start: null } : {}) })
    // on a phone the times are below the calendar
    if (!window.matchMedia('(min-width: 721px)').matches) setTimeout(() => times.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }
  return (
    <>
      <div className="bp-pick">
        <Calendar value={choice.day && choice.day >= min ? choice.day : undefined} min={min} max={max} today={indiaDay(0)} onChange={pickDay} />
        <div ref={times} className="bp-times">
          {!choice.day && <p className="muted">Pick a day to see the start times.</p>}
          {choice.day && !free.length && <p className="muted">No start time is left on this day. Please pick another day.</p>}
          {PARTS.map(([part, a, b]) => {
            const list = free.filter((t) => t >= a && t < b)
            return list.length > 0 && (
              <div key={part} role="group" aria-label={part}>
                <h3>{part}</h3>
                <div className="bp-slots">{list.map((t) => <button key={t} type="button" aria-pressed={t === choice.start} className={t === choice.start ? 'on' : ''} onClick={() => set({ start: t })}>{time12(t)}</button>)}</div>
              </div>
            )
          })}
        </div>
      </div>
      <div className="bp-foot">
        <span>{ok ? <b>{dayLabel(choice.day)}, {time12(choice.start)}</b> : <span className="muted">{choice.day ? 'Now pick a start time' : 'Pick a day'}</span>}</span>
        <button type="button" disabled={!ok} onClick={() => set({ step: 'details' })}>Continue</button>
      </div>
    </>
  )
}

// Asked only when the customer confirms. New customers give a name; the phone number comes from the booking.
function Login({ choice, set }) {
  const { user, logout } = useAuth()
  const [token, setToken] = useState(null)
  const [f, setF] = useState({ display_name: '', password: '' })
  const { busy, error, run } = useAction()
  const signup = (e) => {
    e.preventDefault()
    run(async () => setAuth(await post('/auth/signup', {
      signup_token: token, role: 'seeker', adult: true, display_name: f.display_name, phone: choice.form.phone, ...(f.password ? { password: f.password } : {}),
    })))
  }
  if (user) {   // signed in, but as a helper
    return (
      <div className="stack">
        <p>This email belongs to a helper account, and helper accounts can't book. Please use another email to book.</p>
        <button type="button" disabled={busy} onClick={() => run(async () => { set({ email: null }); await logout() })}>Use another email</button>
        <Err>{error}</Err>
      </div>
    )
  }
  return (
    <div className="bp-login">
      {!token && <EmailSignIn onNew={setToken} sentTo={choice.email} onSent={(email) => set({ email })} intro={<p className="muted">Your booking is ready. Enter your email to confirm it. New here? The same box signs you up.</p>} />}
      {token && (
        <form className="form-gap" onSubmit={signup}>
          <p className="muted">You're new here. Just add your name{payOnline() ? ', then pay' : ''}.</p>
          <label>Your name<input required maxLength={40} autoFocus autoComplete="name" value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></label>
          <label>Choose a password (optional)<input type="password" minLength={8} maxLength={200} autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
            <span className="small muted">At least 8 characters. Without one, you log in with a code by email.</span></label>
          <p className="small muted">By continuing you confirm that you are 18 or older and agree to the <a href="/legal/terms" target="_blank" rel="noopener">terms</a> and <a href="/legal/privacy" target="_blank" rel="noopener">privacy policy</a>.</p>
          <button disabled={busy}>{busy ? 'Confirming…' : payOnline() ? 'Continue to pay' : 'Confirm my booking'}</button>
        </form>
      )}
      <Err>{error}</Err>
    </div>
  )
}
