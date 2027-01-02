import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { appName, getAuth, logout, onAuth, post, put, setAuth } from './api.js'
import { BirthDate } from './birth.jsx'
import { brandSettings } from './brand.js'
import LangPicker from './i18n/LangPicker.jsx'
import * as ws from './ws.js'
import { CheckedForm } from './form.jsx'
import { Err, useAction } from './ui.jsx'
import { PincodeFields } from './pincode.jsx'

const AuthCtx = createContext(null)
export const useAuth = () => useContext(AuthCtx)

export function AuthProvider({ children }) {
  const [auth, setAuthState] = useState(getAuth())
  useEffect(() => onAuth((a) => {
    setAuthState(a)
    if (a) ws.reconnect(); else ws.disconnect()
  }), [])
  useEffect(() => { if (auth) ws.connect() }, [auth?.user?.user_id]) // eslint-disable-line react-hooks/exhaustive-deps
  return <AuthCtx.Provider value={{ auth, user: auth?.user, logout }}>{children}</AuthCtx.Provider>
}

export const GENDERS = [['woman', 'Woman'], ['man', 'Man'], ['non-binary', 'Non-binary'], ['other', 'Other']]

// The sign-in itself: an email with a 6-digit code, or with a password for people who have set one. Someone new gets
// onNew(token) after the code. sentTo, onSent: the address a code went to, when the parent has to remember it.
// start: an email typed on the page before: its code is sent at once
export function EmailSignIn({ onNew, sentTo, onSent, intro, start }) {
  const [mode, setMode] = useState('code')
  const [email, setEmail] = useState(start || sentTo || '')
  const [sent, setSentState] = useState((start ? sentTo === start && start : sentTo) || null)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [devCode, setDevCode] = useState(null)
  const { busy, error, run, setError } = useAction()
  const app = appName()
  const setSent = (to) => { setSentState(to); onSent?.(to) }
  const sendCode = (e) => {
    e?.preventDefault()
    return run(async () => {
      const r = await post('/auth/otp/request', { app, email })
      setDevCode(r.dev_code || null)
      setCode('')
      setSent(email)
    })
  }
  const asked = useRef(false)
  useEffect(() => { if (start && !sent && !asked.current) { asked.current = true; sendCode() } }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const verify = (e) => {
    e.preventDefault()
    run(async () => {
      const r = await post('/auth/otp/verify', { app, email: sent, code })
      if (r.needs_signup) onNew(r.signup_token, sent); else setAuth(r)
    })
  }
  const login = (e) => { e.preventDefault(); run(async () => setAuth(await post('/auth/password/login', { app, email, password }))) }
  const swap = (to) => { setError(null); setMode(to) }
  if (sent) {
    return (
      <CheckedForm summary={false} className="form-gap" onSubmit={verify}>
        <p>We sent a 6-digit code to <b>{sent}</b>. If you can't see it, look in your spam folder.</p>
        {devCode && <p className="warn small">Test mode, no email sent. Your code is <b>{devCode}</b>.</p>}
        <label>Code<input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" data-msg="Enter the 6 digits of the code." maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></label>
        <button disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
        <button type="button" className="ghost" onClick={() => { setError(null); setSent(null) }}>Send a new code, or use another email</button>
        <button type="button" className="ghost" onClick={() => { swap('password'); setSent(null) }}>Use my password instead</button>
        <Err>{error}</Err>
      </CheckedForm>
    )
  }
  return (
    <CheckedForm summary={false} className="form-gap" onSubmit={mode === 'code' ? sendCode : login}>
      {intro}
      <label>Email<input type="email" required autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
      {mode === 'password' && <label>Password<input type="password" required maxLength={200} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
      <button disabled={busy}>{busy ? 'Please wait…' : mode === 'code' ? 'Email me a code' : 'Log in'}</button>
      {mode === 'code'
        ? <button type="button" className="ghost" onClick={() => swap('password')}>Use my password instead</button>
        : <button type="button" className="ghost" onClick={() => swap('code')}>New here, or forgot it? Get a code by email</button>}
      <Err>{error}</Err>
    </CheckedForm>
  )
}

// Email → 6-digit code (or password) → (first time) a short sign-up form.
export function SignIn({ title, tagline, roles }) {
  const [signupToken, setSignupToken] = useState(null)
  const [newEmail, setNewEmail] = useState('')
  // The homepage can pick the role with /signin?role=companion
  const [params] = useSearchParams()
  const asked = params.get('role')
  const startRole = roles?.some(([v]) => v === asked) ? asked : (roles?.[0]?.[0] || 'member')
  const [form, setForm] = useState({ display_name: '', date_of_birth: '', gender: '', role: startRole, prefers: '', phone: '', pincode: '', state: '', district: '' })
  const [terms, setTerms] = useState(false)   // dating: the box to tick
  const { busy, error, run } = useAction()
  const app = appName()
  // only the old companion listing uses "who would you like to spend time with"
  const askPrefers = app === 'companion' && form.role === 'seeker' && (brandSettings().features || {}).companion_listing === true

  // a customer of the helper marketplace gives a name and a mobile number, like when booking; helpers fill in everything
  const short = app === 'companion' && form.role === 'seeker' && (brandSettings().features || {}).companion_listing !== true

  const signup = (e) => {
    e.preventDefault()
    run(async () => {
      if (short) {
        setAuth(await post('/auth/signup', { signup_token: signupToken, role: 'seeker', adult: true, display_name: form.display_name, phone: form.phone }))
        return
      }
      const { prefers, state, district, pincode, phone, ...rest } = form
      if (!rest.gender) throw new Error('Choose your gender')
      if (app === 'companion' && !state) throw new Error('Enter a valid 6-digit pincode so we can fill in your state')
      if (askPrefers && !prefers) throw new Error('Choose who you would like to spend time with')
      const r = await post('/auth/signup', { signup_token: signupToken, ...rest, ...(app === 'dating' ? { terms } : {}), ...(askPrefers ? { prefers } : {}), ...(pincode ? { pincode } : {}), ...(phone ? { phone } : {}) })
      setAuth(r)
    })
  }

  return (
    <div className="shell" style={{ maxWidth: 420, paddingTop: '10vh' }}>
      <div className="spread"><h1 style={{ color: 'var(--brand)' }}>{title}</h1><LangPicker /></div>
      <p className="muted">{tagline}</p>
      <div className="card">
        {!signupToken && <EmailSignIn onNew={(t, to) => { setNewEmail(to); setSignupToken(t) }} />}
        {signupToken && (
          <CheckedForm className="form-gap" onSubmit={signup}
            check={() => [app === 'companion' && !short && !form.state && ['[data-pin]', 'Enter a pincode we can find, so that we can fill in your state.'], askPrefers && !form.prefers && ['.ask-prefers', 'Please choose one.']]}>
            <p>Welcome. This makes a new account for <b>{newEmail}</b>. You fill this in only once: next time, your email and the code are enough.</p>
            <label>First name<input required maxLength={40} value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} /></label>
            {roles && roles.length > 1 && (
              <Choices label="I want to" name="role" value={form.role} onChange={(v) => setForm({ ...form, role: v })}
                options={roles.map(([v, l]) => [v, l, v === 'companion' ? '💼' : '🤝'])} />
            )}
            {!short && <>
            <BirthDate value={form.date_of_birth} onChange={(date_of_birth) => setForm((x) => ({ ...x, date_of_birth }))} />
            <label>I am
              <select required value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                <option value="" disabled>Choose</option>
                {GENDERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            </>}
            {app === 'companion' && (
              <label>Mobile number<input data-mobile type="tel" autoComplete="tel" required maxLength={25} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="98765 43210" />
                <span className="small muted">{form.role === 'companion' ? 'Private. A customer sees it only after you accept their job.' : 'Private. A helper sees it only after accepting your booking. Outside India? Start with + and your country code.'}</span></label>
            )}
            {app === 'companion' && !short && <PincodeFields value={form} required onChange={(v) => setForm((x) => ({ ...x, ...v }))} />}
            {askPrefers && (
              <div className="ask-prefers"><Choices label="I'd like to spend time with" name="prefers" value={form.prefers} onChange={(v) => setForm({ ...form, prefers: v })}
                options={[['women', 'Women', '👩'], ['men', 'Men', '👨'], ['anyone', 'Anyone', '✨']]} compact
                hint="We use this only to order the companions you see. You can change it any time." /></div>
            )}
            {app === 'dating' ? (
              <label style={{ fontWeight: 400 }}><input type="checkbox" required data-msg="Please tick this box to go on." checked={terms} onChange={(e) => setTerms(e.target.checked)} />
                I am 18 or older, and I agree to the <Link to="/legal/terms" target="_blank">terms</Link> and the <Link to="/legal/privacy" target="_blank">privacy policy</Link>.</label>
            ) : <p className="small muted">{short ? 'By continuing you confirm you are 18 or older, and agree to the community rules.' : 'You must be 18 or older. By continuing you agree to the community rules.'}</p>}
            <button className="wide-btn" disabled={busy}>{busy ? 'Creating your account…' : 'Create my account'}</button>
            <button type="button" className="ghost" onClick={() => { run(async () => {}); setSignupToken(null) }}>I have an account with another email</button>
          </CheckedForm>
        )}
        <Err>{error}</Err>
      </div>
      <Link to="/" className="back-home">← Back to home</Link>
    </div>
  )
}

// Profile → Password: set one, change it or replace a forgotten one, with a code sent to the account's email.
export function PasswordCard() {
  const { user } = useAuth()
  const [step, setStep] = useState(null)   // null, 'form' or 'saved'
  const [f, setF] = useState({ code: '', password: '' })
  const [devCode, setDevCode] = useState(null)
  const act = useAction()
  if (user.admin) return null   // admin accounts sign in with a code only
  const start = () => act.run(async () => {
    const r = await post('/auth/otp/request', { app: appName(), email: user.email })
    setDevCode(r.dev_code || null); setF({ code: '', password: '' }); setStep('form')
  })
  const save = (e) => { e.preventDefault(); act.run(async () => { setAuth(await put('/auth/me/password', f)); setStep('saved') }) }
  return (
    <div className="pf-card stack">
      <h2>Password</h2>
      {step !== 'form' && <>
        {step === 'saved' ? <p className="ok small" role="status">Password saved. Other devices have been signed out.</p>
          : <p className="muted small">{user.has_password ? 'You can log in with your password or with a code by email.' : 'You log in with a code by email. Set a password if you find that easier.'}</p>}
        <button className="ghost small" disabled={act.busy} onClick={start}>{user.has_password ? 'Change password' : 'Set a password'}</button>
      </>}
      {step === 'form' && (
        <CheckedForm summary={false} className="form-gap" onSubmit={save}>
          <p className="small">We sent a 6-digit code to <b>{user.email}</b>.</p>
          {devCode && <p className="warn small">Test mode, no email sent. Your code is <b>{devCode}</b>.</p>}
          <label>Code<input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" data-msg="Enter the 6 digits of the code." maxLength={6} required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, '') })} /></label>
          <label>New password<input type="password" autoComplete="new-password" required minLength={8} maxLength={200} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /><span className="small muted">At least 8 characters.</span></label>
          <button disabled={act.busy}>Save password</button>
        </CheckedForm>
      )}
      <Err>{act.error}</Err>
    </div>
  )
}

// After signing in, go back to where the person was (e.g. the profile they wanted to message).
export function AfterSignIn() {
  const [params] = useSearchParams()
  const next = params.get('next') || '/'
  const safe = next.startsWith('/') && !next.startsWith('//') ? next : '/'
  return <Navigate to={safe} replace />
}

// A set of big tappable options (looks like cards, works like radio buttons).
export function Choices({ label, name, value, onChange, options, hint, compact }) {
  return (
    <fieldset className="choices">
      <legend>{label}</legend>
      <div className={compact ? 'choice-row compact' : 'choice-row'}>
        {options.map(([v, l, icon]) => (
          <label key={v} className={value === v ? 'choice on' : 'choice'}>
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />
            {icon && <span className="choice-icon" aria-hidden="true">{icon}</span>}
            <span>{l}</span>
          </label>
        ))}
      </div>
      {hint && <p className="small muted">{hint}</p>}
    </fieldset>
  )
}
