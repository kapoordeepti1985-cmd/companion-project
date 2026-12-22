// Test-mode card form (no real money). Used by the wallet recharge, booking payment and plans.
import { useState } from 'react'
import { rupees } from '@shared/format.js'
import { Err } from '@shared/ui.jsx'

export function TestCard({ plan, pay, onBack }) {
  const [c, setC] = useState({ number: '', exp: '', cvv: '', name: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const digits = c.number.replace(/\D/g, '')
  const fmtNum = (v) => v.replace(/\D/g, '').slice(0, 19).replace(/(.{4})/g, '$1 ').trim()
  const fmtExp = (v) => { const d = v.replace(/\D/g, '').slice(0, 4); return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d }
  const submit = async (e) => {
    e.preventDefault()
    if (digits.length < 12) return setError('Enter a card number (any 12 to 19 digits in test mode)')
    setBusy(true); setError(null)
    await new Promise((r) => setTimeout(r, 1200)) // feels like a real payment
    try { await pay(digits.slice(-4)) } catch (err) { setError(err.message); setBusy(false) }
  }
  return (
    <form className="form-gap" onSubmit={submit} autoComplete="off">
      <p className="test-note">🧪 <b>Test mode, no real card is charged.</b> Type any number, e.g. 4242 4242 4242 4242. Use 4000 0000 0000 0002 to see a declined card. Don't enter a real card.</p>
      <label>Card number<input inputMode="numeric" autoComplete="off" value={c.number} onChange={(e) => setC({ ...c, number: fmtNum(e.target.value) })} placeholder="4242 4242 4242 4242" required /></label>
      <div className="pin-grid two">
        <label>Expiry (MM/YY)<input inputMode="numeric" autoComplete="off" value={c.exp} onChange={(e) => setC({ ...c, exp: fmtExp(e.target.value) })} placeholder="12/30" required pattern="\d{2}/\d{2}" /></label>
        <label>CVV<input inputMode="numeric" autoComplete="off" type="password" maxLength={4} value={c.cvv} onChange={(e) => setC({ ...c, cvv: e.target.value.replace(/\D/g, '') })} placeholder="123" required minLength={3} /></label>
      </div>
      <label>Name on card<input autoComplete="off" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} required /></label>
      <Err>{error}</Err>
      <button className="wide-btn" disabled={busy}>{busy ? 'Processing payment…' : `Pay ${rupees(plan.price_paise)}`}</button>
      {onBack && <button type="button" className="ghost" onClick={onBack} disabled={busy}>← Back</button>}
    </form>
  )
}
