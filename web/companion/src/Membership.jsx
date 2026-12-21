import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { get, post } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { rupees, when } from '@shared/format.js'
import { PincodeFields } from '@shared/pincode.jsx'
import { payWithRazorpay } from '@shared/razorpay.js'
import { PlanCards } from '@shared/site/Plans.jsx'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import { site } from './site.js'

// Plans (each adds money to the wallet) and the daily booking-request limit for people who book companions.
export default function Membership() {
  const { user } = useAuth()
  const [plans, plansErr] = useLoad(() => get('/membership-plans'))
  const [me, meErr, reload] = useLoad(() => get('/memberships/me'))
  const [buying, setBuying] = useState(null)
  const [done, setDone] = useState('')
  const [params] = useSearchParams()
  const nav = useNavigate()
  const backRaw = params.get('back') || ''
  const back = backRaw.startsWith('/') && !backRaw.startsWith('//') ? backRaw : ''
  if (plansErr || meErr) return <Err>{plansErr || meErr}</Err>
  if (!plans || !me) return <Loading />
  const m = me.membership
  return (
    <div className="stack">
      <h1>Membership</h1>
      {done && <p className="card ok">{done}{back && <> <Link to={back}><b>← Go back to the profile</b></Link></>}</p>}
      {!done && back && me.active && <p className="card">Your plan is active. <Link to={back}><b>← Go back to the profile</b></Link></p>}
      <div className="card mem-status">
        <div><span className="muted small">Plan</span><b>{me.active ? m.plan_name : 'No active plan'}</b>{me.active && <span className="small muted">until {when(m.ends_at)}</span>}</div>
        <div><span className="muted small">Wallet</span><b>{rupees(me.wallet_available_paise) || '₹0'}</b><span className="small muted"><Link to="/wallet">Recharge or see history →</Link></span></div>
        <div><span className="muted small">Booking requests today</span><b>{me.requests_today} / {me.requests_per_day || 0}</b><span className="small muted">resets at midnight</span></div>
      </div>
      {params.get('need') === 'money' && me.active && <p className="need-plan">Your wallet doesn't have enough money. <Link to="/wallet"><b>Recharge the wallet →</b></Link> or buy a plan below (its price goes into your wallet).</p>}
      {params.get('need') === 'requests' && me.active && <p className="need-plan">You've used all {me.requests_per_day} booking requests for today. They reset at midnight, or buy a bigger plan below for more.</p>}
      {!me.active && <p className="need-plan">You need a plan to message companions and send booking requests. Browsing profiles is free.</p>}
      <h2>{me.active ? 'Add more time and money' : 'Choose a plan'}</h2>
      <p className="muted small">A plan lets you chat and send booking requests, and its price goes into your wallet. Chat is paid per minute from the wallet at each companion's rate; a booking takes rate × hours. Buying again while a plan is active adds its days to your plan.</p>
      {!plans.online_payments && <p className="warn">Online payments are not switched on yet. Please check back soon.</p>}
      {plans.test_payments && <p className="test-note">🧪 <b>Test mode is on:</b> plans start without any payment. Turn it off in Admin → Payments &amp; Razorpay before going live.</p>}
      <PlanCards plans={plans.plans} onPick={(p) => setBuying(p)} pickLabel={me.active ? 'Buy' : 'Choose plan'} />
      {buying && <Checkout plan={buying} user={user} test={plans.test_payments} onClose={() => setBuying(null)}
        onDone={(msg) => { setBuying(null); if (back) { nav(back) } else { setDone(msg); reload() } }} />}

      {me.orders?.length > 0 && (
        <div className="card">
          <h2>Payments</h2>
          <table className="admin-table"><tbody>
            {me.orders.map((o) => <tr key={o.order_id}><td>{when(o.created_at)}</td><td>{o.plan_name}</td><td>{rupees(o.amount_paise)}</td><td className="small">{o.card_last4 ? `•••• ${o.card_last4}` : o.provider}</td><td>{o.status}</td></tr>)}
          </tbody></table>
        </div>
      )}
      {me.ledger?.length > 0 && (
        <div className="card">
          <h2>Credit history</h2>
          <table className="admin-table"><tbody>
            {me.ledger.map((e) => <tr key={e.entry_id}><td className="small">{e.reason === 'chat' ? 'Started a chat' : e.reason === 'plan' ? 'Plan bought' : 'Changed by support'}</td>
              <td><b style={{ color: e.delta < 0 ? '#b91c1c' : '#15803d' }}>{e.delta > 0 ? '+' : ''}{e.delta}</b></td><td className="small muted">balance {e.balance_after}</td></tr>)}
          </tbody></table>
        </div>
      )}
      <p className="small muted">Questions about a payment? <Link to="/contact">Contact us</Link>.</p>
    </div>
  )
}

function Checkout({ plan, user, test, onClose, onDone }) {
  const [me] = useLoad(() => get('/profiles/me'))
  const [f, setF] = useState({ billing_name: '', pincode: user?.pincode || '', state: user?.state || '', district: user?.district || '', address_line: user?.address_line || '', gstin: '' })
  const [step, setStep] = useState('billing') // billing → card (test mode) → done
  const [receipt, setReceipt] = useState(null)
  const act = useAction()
  // fill the name from the sign-up form (they can add a surname)
  useEffect(() => { if (me?.display_name) setF((x) => (x.billing_name ? x : { ...x, billing_name: me.display_name })) }, [me?.display_name])
  const order = (extra = {}) => post('/memberships/checkout', { plan_id: plan.plan_id, billing_name: f.billing_name, pincode: f.pincode, address_line: f.address_line, gstin: f.gstin, ...extra })
  const next = (e) => {
    e.preventDefault()
    if (test) return setStep('card')
    act.run(async () => {
      const r = await order()
      if (r.status === 'paid') { setReceipt(r); return setStep('done') }
      const res = await payWithRazorpay({ ...r.razorpay, name: site.brand })
      const v = await post('/memberships/verify', { order_id: r.order_id, ...res })
      setReceipt({ ...v, plan_name: plan.name, amount_paise: plan.price_paise, payment_id: res.razorpay_payment_id, email: user?.email, paid_at: new Date().toISOString() })
      setStep('done')
    })
  }
  const close = () => (step === 'done' ? onDone(`${plan.name} plan is active. Your wallet has ${rupees(receipt?.wallet_available_paise)}.`) : onClose())
  return (
    <Modal title={step === 'done' ? 'Payment successful' : `${plan.name} · ${rupees(plan.price_paise)}`} onClose={close}>
      {step === 'billing' && (
        <form className="form-gap" onSubmit={next}>
          <p className="small muted">Billing details for your receipt.</p>
          <label>Full name<input required minLength={2} value={f.billing_name} onChange={(e) => setF({ ...f, billing_name: e.target.value })} /></label>
          <PincodeFields value={f} required onChange={(v) => setF((x) => ({ ...x, ...v }))} />
          <label>Address (optional)<input maxLength={200} value={f.address_line} onChange={(e) => setF({ ...f, address_line: e.target.value })} placeholder="House, street, area" /></label>
          <label>GSTIN (optional, for business invoices)<input maxLength={15} value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></label>
          {test && <p className="test-note">🧪 <b>Test mode:</b> no money is taken. Next you can enter any card number.</p>}
          <Err>{act.error}</Err>
          <button className="wide-btn" disabled={act.busy || !f.state}>{act.busy ? 'Opening payment…' : test ? 'Continue to payment' : `Pay ${rupees(plan.price_paise)}`}</button>
          {!test && <p className="small muted">Payments are processed securely by Razorpay (UPI, cards, net banking, wallets).</p>}
        </form>
      )}
      {step === 'card' && <TestCard plan={plan} onBack={() => setStep('billing')} pay={async (last4) => { const r = await order({ test_card_last4: last4 }); setReceipt(r); setStep('done') }} />}
      {step === 'done' && receipt && (
        <div className="form-gap receipt">
          <div className="receipt-tick">✓</div>
          <h3>Payment successful{receipt.test_mode ? ' (test)' : ''}</h3>
          <table className="admin-table"><tbody>
            <tr><td>Plan</td><td><b>{receipt.plan_name || plan.name}</b></td></tr>
            <tr><td>Amount</td><td><b>{rupees(receipt.amount_paise ?? plan.price_paise)}</b></td></tr>
            <tr><td>Paid by</td><td>{receipt.email || user?.email}</td></tr>
            {receipt.card_last4 && <tr><td>Card</td><td>•••• {receipt.card_last4}</td></tr>}
            <tr><td>Payment ID</td><td className="small">{receipt.payment_id}</td></tr>
            <tr><td>Date</td><td>{when(receipt.paid_at)}</td></tr>
            <tr><td>Plan valid till</td><td>{receipt.membership?.ends_at ? when(receipt.membership.ends_at) : '—'}</td></tr>
            <tr><td>Wallet now</td><td><b>{rupees(receipt.wallet_available_paise)}</b></td></tr>
          </tbody></table>
          <p className="small muted">This payment is saved to your account. You can see it under Membership → Payments.</p>
          <button className="wide-btn" onClick={close}>{new URLSearchParams(window.location.search).get('back') ? 'Continue →' : 'Done'}</button>
        </div>
      )}
    </Modal>
  )
}

// Test mode only: a card form that accepts any number. Only the last 4 digits are sent to the server.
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

// Small helper for other pages: turns "needs a plan" errors into a link to this page.
export function PlanHint({ error }) {
  if (!error || !/plan|credit|limit/i.test(String(error))) return null
  return <p className="need-plan small">{String(error)} <Link to="/membership"><b>See plans →</b></Link></p>
}
