// Payments page: every plan bought, booking paid, refund and (for companions) earning, with references.
import { Link } from 'react-router-dom'
import { get } from '@shared/api.js'
import { rupees, when } from '@shared/format.js'
import { Err, Loading, useLoad } from '@shared/ui.jsx'

const ICON = { membership: '⭐', booking: '📅', refund: '↩️', payout: '💸' }
const TONE = { paid: 'ok', 'paid to you': 'ok', refunded: 'ok', failed: 'bad', 'refund pending': 'warn', scheduled: 'warn', 'on hold': 'warn' }

export function TransactionList({ compact = false }) {
  const [data, err] = useLoad(() => get('/payments/history'))
  if (err) return <Err>{err}</Err>
  if (!data) return <Loading />
  const { items, totals } = data
  return (
    <div className="tx">
      {!compact && (
        <div className="tx-totals">
          {totals.paid_paise > 0 && <div><span className="muted small">You paid</span><b>{rupees(totals.paid_paise)}</b></div>}
          {totals.refunded_paise > 0 && <div><span className="muted small">Refunded to you</span><b>{rupees(totals.refunded_paise)}</b></div>}
          {totals.earned_paise > 0 && <div><span className="muted small">Paid to you</span><b>{rupees(totals.earned_paise)}</b></div>}
        </div>
      )}
      {!items.length ? <p className="muted">No payments yet.</p> : (
        <ul className="tx-list">
          {items.map((t, i) => (
            <li key={`${t.kind}-${t.reference || t.booking_id || t.order_id}-${i}`}>
              <span className="tx-ico" aria-hidden="true">{ICON[t.kind]}</span>
              <div className="tx-main">
                <b>{t.booking_id ? <Link to={`/my-bookings/${t.booking_id}`}>{t.title}</Link> : t.title}</b>
                <span className="muted small">{when(t.at)}{t.method && ` · ${t.method}`}</span>
                {t.reference && <span className="muted small tx-ref">Ref {t.reference}</span>}
              </div>
              <div className="tx-amt">
                <b className={t.direction === 'in' ? 'ok' : ''}>{t.direction === 'in' ? '+' : ''}{rupees(t.amount_paise)}</b>
                <span className={`tx-status ${TONE[t.status] || ''}`}>{t.status}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function Transactions() {
  return (
    <div className="stack">
      <h1 style={{ marginBottom: 0 }}>Payments</h1>
      <p className="muted" style={{ marginTop: 0 }}>Your plans, booking payments and refunds. Every online payment has a reference you can quote to support.</p>
      <div className="card"><TransactionList /></div>
    </div>
  )
}
