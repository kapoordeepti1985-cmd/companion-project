// The "Book a helper" popup, two steps: choose the service, then confirm (BookForm.jsx). A visitor can do all of it; only
// pressing "Confirm" asks them to log in, and then the booking (or the payment) goes ahead by itself.
// It sits above all pages (App.jsx), so signing in changes the page behind it but not what was chosen.
// Any link to /book opens it, and any link to /book/<service> opens it at the second step.
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get, post, setAuth } from '@shared/api.js'
import { EmailSignIn, useAuth } from '@shared/auth.jsx'
import { hiring, payOnline } from '@shared/brand.js'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import BookForm from './BookForm.jsx'
import { servicePhoto } from './content.js'
import { useCatalogue } from './HelperSite.jsx'
import { NotOpenYet } from './Hiring.jsx'
import ServicePicker from './ServicePicker.jsx'
import './book.css'

// kept until the tab closes: on a phone, opening the email app for the code can reload this page
const KEY = 'saathi.booking.2'
const load = () => { try { const v = JSON.parse(sessionStorage.getItem(KEY)); return v && { ...v, confirm: false } }   // never book by itself after a reload
  catch { return null } }
const store = (v) => { try { if (v) sessionStorage.setItem(KEY, JSON.stringify(v)); else sessionStorage.removeItem(KEY) } catch { /* private mode */ } }

const PopupCtx = createContext(() => {})
export const useBook = () => useContext(PopupCtx)

export function BookPopupProvider({ on, title = 'Book a helper', children }) {
  const { user } = useAuth()
  const [choice, setChoice] = useState(() => (on && !hiring() ? load() : null))   // null: closed
  const from = useRef(null)
  useEffect(() => { store(choice) }, [choice])
  const open = (slug = null, helper = null, kind = null, form = undefined) => {   // form: what is filled in already
    from.current = document.activeElement
    setChoice({ step: slug ? 'confirm' : 'service', slug, helper, kind, form, from: slug ? null : helper })
  }
  const close = () => { setChoice(null); setTimeout(() => from.current?.isConnected && from.current.focus()) }
  const onClick = (e) => {
    const a = on && e.target.closest?.('a[href]')
    if (!a || a.target || a.origin !== window.location.origin || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const m = /^\/book(?:\/([a-z0-9_]+))?$/.exec(a.pathname)
    if (!m || (user && user.role !== 'seeker')) return
    e.preventDefault()   // the router leaves a click alone once this is set
    const q = new URLSearchParams(a.search)
    open(m[1], q.get('helper'), q.get('kind'))
  }
  return (
    <PopupCtx.Provider value={open}>
      <div style={{ display: 'contents' }} onClickCapture={onClick} inert={!!choice}>{children}</div>
      {choice && hiring() && <Modal title="Booking opens soon" onClose={close}><NotOpenYet onClose={close} /></Modal>}
      {choice && !hiring() && <Popup title={title} choice={choice} setChoice={setChoice} onClose={close} />}
    </PopupCtx.Provider>
  )
}

// someone came straight to /book or /book/<service>: the popup opens over the homepage
export function OpenBooking({ slug, helper, kind }) {
  const open = useContext(PopupCtx)
  const nav = useNavigate()
  useEffect(() => { open(slug, helper, kind); nav('/', { replace: true }) }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

function Popup({ title, choice, setChoice, onClose }) {
  const { user } = useAuth()
  const [cat, err] = useCatalogue()
  const box = useRef(null)
  // "Book now" on a helper who does several services (from): only their services to choose from
  const [chosen] = useLoad(() => (choice.from ? get(`/helpers/card/${choice.from}`).catch(() => ({ services: [] })) : Promise.resolve(null)), [choice.from])
  const mine = choice.from && chosen?.helper_id === choice.from ? chosen : null
  const does = (slug) => !!mine?.services.some((s) => s.slug === slug)
  const list = mine && cat ? { ...cat, services: cat.services.filter((s) => does(s.slug)) } : cat
  const set = (change) => setChoice((c) => (c ? { ...c, ...change } : c))
  const item = cat?.services.find((s) => s.slug === choice.slug)   // none when it was hidden in Admin since
  const step = choice.step === 'service' || !item ? 'service' : choice.confirm && user?.role !== 'seeker' ? 'login' : 'confirm'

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

  const heading = { service: mine ? `What can ${mine.name} help you with?` : 'What do you need help with?', confirm: 'Confirm your booking', login: 'Check your email' }[step]
  // another service keeps the address and the time, but not the helper or the number of hours
  const pick = (slug) => set({ step: 'confirm', slug, ...(slug === choice.slug ? {} : { helper: does(slug) ? choice.from : null, form: choice.form && { ...choice.form, form: { ...choice.form.form, hours: 0 } } }) })
  const waiting = choice.slug && !cat && choice.step !== 'service'
  return (
    <div className="bp-back">
      <div className={`bp bp-at-${step}`} role="dialog" aria-modal="true" aria-label={title} ref={box} tabIndex={-1}>
        <div className="bp-head">
          {step === 'service' ? <span /> : <button type="button" className="bp-ico" aria-label="Back" onClick={() => set({ step: step === 'login' ? 'confirm' : 'service', confirm: false })}>‹</button>}
          <h2>{waiting ? title : heading}</h2>
          <button type="button" className="bp-ico" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <div className="bp-body">
          {err ? <Err>{err}</Err> : !cat ? <Loading /> : <>
            {step === 'service' && (choice.from && !chosen ? <Loading /> : <>
              {choice.from && !mine && <p className="bf-note">This helper isn't available any more. Choose a service and we ask the helpers near you.</p>}
              <ServicePicker key={mine ? 'mine' : 'all'} cat={list} selected={choice.slug} start={choice.kind} onPick={pick} />
              {mine && <button type="button" className="tk-link bf-change" onClick={() => set({ from: null })}>See all services, with any helper</button>}
            </>)}
            {step === 'login' && <Login choice={choice} set={set} />}
            {/* stays in place during the login, so nothing typed is lost */}
            {item && step !== 'service' && (
              <div className="bp-form" hidden={step !== 'confirm'}>
                <p className="bp-sum"><img className="sp-photo" src={servicePhoto(item, 160, 160)} alt="" />
                  <span><b>{item.name}</b><small>{item.description}</small></span>
                  <button type="button" className="tk-link" onClick={() => set({ step: 'service' })}>Change</button></p>
                <BookForm key={item.slug} slug={item.slug} wanted={choice.helper} draft={choice.form} onDraft={(form, helper) => set({ form, helper })}
                  onSignIn={() => set({ confirm: true })} confirm={choice.confirm} onConfirm={() => set({ confirm: false })} onBooked={onClose} />
              </div>
            )}
          </>}
        </div>
      </div>
    </div>
  )
}

// Only the code from the email is left to type (or a password). A new customer's account is made from the name, phone and
// email they gave on the booking.
function Login({ choice, set }) {
  const { user, logout } = useAuth()
  const { busy, error, run } = useAction()
  const { name, email } = choice.form.contact
  // a code that was right stays good when they go back to change something else, such as the mobile number
  const token = choice.proof?.email === email ? choice.proof.token : null
  const signup = (signup_token) => run(async () => {
    try {
      setAuth(await post('/auth/signup', { signup_token, role: 'seeker', adult: true, display_name: name, phone: choice.form.phone }))
    } catch (e) {
      if (e.status === 401) { set({ proof: null, email: null }); throw new Error('That took a while. Please ask for a new code.') }
      throw e
    }
  })
  const started = useRef(false)
  useEffect(() => { if (token && !started.current) { started.current = true; signup(token) } }, [token])   // eslint-disable-line react-hooks/exhaustive-deps
  if (user) {   // signed in, but as a helper
    return (
      <div className="stack">
        <p>This email belongs to a helper account, and helper accounts can't book. Please use another email to book.</p>
        <button type="button" disabled={busy} onClick={() => run(async () => { set({ email: null, confirm: false }); await logout() })}>Use another email</button>
        <Err>{error}</Err>
      </div>
    )
  }
  return (
    <div className="bp-login">
      {!token && <EmailSignIn start={email} sentTo={choice.email} onSent={(to) => set({ email: to })} onNew={(t, to) => set({ proof: { token: t, email: to } })} />}
      {token && error && <Err>{error}</Err>}
      {token && (busy ? <Loading what="Confirming your booking" /> : <button type="button" onClick={() => signup(token)}>{payOnline() ? 'Continue to pay' : 'Confirm my booking'}</button>)}
      {token && !busy && error && <button type="button" className="ghost" style={{ marginTop: '.7rem' }} onClick={() => set({ confirm: false })}>Change my mobile number or email</button>}
      {!token && <Err>{error}</Err>}
    </div>
  )
}
