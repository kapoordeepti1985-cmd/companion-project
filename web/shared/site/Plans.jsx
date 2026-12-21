import { rupees } from '../format.js'

// Membership plan cards, used on the public Pricing page and the in-app Membership page.
export function PlanCards({ plans, onPick, pickLabel = 'Choose plan', busyId }) {
  if (!plans?.length) return <p className="muted">Plans will be announced soon.</p>
  return (
    <div className="plan-grid">
      {plans.map((p) => (
        <div key={p.plan_id} className={p.highlight ? 'plan-card hot' : 'plan-card'}>
          {p.highlight && <span className="plan-badge">Most popular</span>}
          <h3>{p.name}</h3>
          <div className="plan-price">{rupees(p.price_paise)}<span> / {p.days >= 365 && p.days % 365 === 0 ? `${p.days / 365} year${p.days > 365 ? 's' : ''}` : p.days % 30 === 0 ? `${p.days / 30} month${p.days > 30 ? 's' : ''}` : `${p.days} days`}</span></div>
          <ul>
            {[`₹${Math.round((p.wallet_paise ?? p.price_paise) / 100).toLocaleString('en-IN')} added to your wallet`, ...(p.features?.length ? p.features.filter((f) => !/credit/i.test(f)) : [`${p.requests_per_day} booking requests a day`, `Valid for ${p.days} days`])].map((f) => <li key={f}>✓ {f}</li>)}
          </ul>
          <button type="button" className="plan-btn" disabled={busyId === p.plan_id} onClick={() => onPick(p)}>{busyId === p.plan_id ? 'Please wait…' : pickLabel}</button>
        </div>
      ))}
    </div>
  )
}
