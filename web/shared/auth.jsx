import { createContext, useContext, useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { appName, getAuth, logout, onAuth, post, setAuth } from './api.js'
import { brandSettings } from './brand.js'
import * as ws from './ws.js'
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

const GENDERS = [['woman', 'Woman'], ['man', 'Man'], ['non-binary', 'Non-binary'], ['other', 'Other']]

// Email → 6-digit code → (first time) a short sign-up form.
export function SignIn({ title, tagline, roles }) {
  const [step, setStep] = useState('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [devCode, setDevCode] = useState(null)
  const [signupToken, setSignupToken] = useState(null)
  // The homepage can pick the role with /signin?role=companion
  const [params] = useSearchParams()
  const asked = params.get('role')
  const startRole = roles?.some(([v]) => v === asked) ? asked : (roles?.[0]?.[0] || 'member')
  const [form, setForm] = useState({ display_name: '', date_of_birth: '', gender: '', role: startRole, prefers: '', phone: '', pincode: '', state: '', district: '' })
  const { busy, error, run } = useAction()
  const app = appName()
  // only the old companion listing uses "who would you like to spend time with"
  const askPrefers = app === 'companion' && form.role === 'seeker' && (brandSettings().features || {}).companion_listing === true

  const sendCode = (e) => {
    e.preventDefault()
    run(async () => {
      const r = await post('/auth/otp/request', { app, email })
      setDevCode(r.dev_code || null)
      setStep('code')
    })
  }
  const verify = (e) => {
    e.preventDefault()
    run(async () => {
      const r = await post('/auth/otp/verify', { app, email, code })
      if (r.needs_signup) { setSignupToken(r.signup_token); setStep('signup') }
      else setAuth(r)
    })
  }
  const signup = (e) => {
    e.preventDefault()
    run(async () => {
      const { prefers, state, district, pincode, phone, ...rest } = form
      if (!rest.gender) throw new Error('Choose your gender')
      if (app === 'companion' && !state) throw new Error('Enter a valid 6-digit pincode so we can fill in your state')
      if (askPrefers && !prefers) throw new Error('Choose who you would like to spend time with')
      const r = await post('/auth/signup', { signup_token: signupToken, ...rest, ...(askPrefers ? { prefers } : {}), ...(pincode ? { pincode } : {}), ...(phone ? { phone } : {}) })
      setAuth(r)
    })
  }

  return (
    <div className="shell" style={{ maxWidth: 420, paddingTop: '10vh' }}>
      <h1 style={{ color: 'var(--brand)' }}>{title}</h1>
      <p className="muted">{tagline}</p>
      <div className="card">
        {step === 'email' && (
          <form className="stack" onSubmit={sendCode}>
            <label>Email<input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <button disabled={busy}>Send me a code</button>
          </form>
        )}
        {step === 'code' && (
          <form className="stack" onSubmit={verify}>
            <p>We sent a 6-digit code to <b>{email}</b>.</p>
            {devCode && <p className="warn small">Test mode, no email sent. Your code is <b>{devCode}</b>.</p>}
            <label>Code<input inputMode="numeric" pattern="\d{6}" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} /></label>
            <button disabled={busy}>Continue</button>
            <button type="button" className="ghost" onClick={() => { setStep('email'); setCode('') }}>Use another email</button>
          </form>
        )}
        {step === 'signup' && (
          <form className="form-gap" onSubmit={signup}>
            <p>Welcome. Tell us a little about you.</p>
            <label>First name<input required maxLength={40} value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} /></label>
            <label>Date of birth<input type="date" required value={form.date_of_birth} onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })} /></label>
            <label>I am
              <select required value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                <option value="" disabled>Choose</option>
                {GENDERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            {roles && roles.length > 1 && (
              <Choices label="I want to" name="role" value={form.role} onChange={(v) => setForm({ ...form, role: v })}
                options={roles.map(([v, l]) => [v, l, v === 'companion' ? '💼' : '🤝'])} />
            )}
            {app === 'companion' && (
              <label>Mobile number<input type="tel" autoComplete="tel" required maxLength={25} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="98765 43210" />
                <span className="small muted">{form.role === 'companion' ? 'Private. A customer sees it only after you accept their job.' : 'Private. A helper sees it only after accepting your booking. Outside India? Start with + and your country code.'}</span></label>
            )}
            {app === 'companion' && <PincodeFields value={form} required onChange={(v) => setForm((x) => ({ ...x, ...v }))} />}
            {askPrefers && (
              <Choices label="I'd like to spend time with" name="prefers" value={form.prefers} onChange={(v) => setForm({ ...form, prefers: v })}
                options={[['women', 'Women', '👩'], ['men', 'Men', '👨'], ['anyone', 'Anyone', '✨']]} compact
                hint="We use this only to order the companions you see. You can change it any time." />
            )}
            <p className="small muted">You must be 18 or older. By continuing you agree to the community rules.</p>
            <button className="wide-btn" disabled={busy}>{busy ? 'Creating your account…' : 'Create my account'}</button>
          </form>
        )}
        <Err>{error}</Err>
      </div>
      <Link to="/" className="back-home">← Back to home</Link>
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
