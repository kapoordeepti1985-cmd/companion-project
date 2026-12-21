// Wallet: balance, money held for booking requests, recharge, and every entry (the log).
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { get, post } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { rupees, when } from '@shared/format.js'
import { payWithRazorpay } from '@shared/razorpay.js'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import { TestCard } from './Membership.jsx'
import { TransactionList } from './Transactions.jsx'
import { site } from './site.js'

const PACKS = [10000, 20000, 50000, 100000, 200000, 500000]
export const LEDGER = {
  recharge: ['💳', 'Recharge'], plan: ['⭐', 'Plan'], chat: ['💬', 'Chat'], chat_earning: ['💰', 'Chat earning'],
  booking_hold: ['⏳', 'Held for booking request'], booking_release: ['↩️', 'Returned'], booking: ['📅', 'Booking paid'],
  refund: ['↩️', 'Refund'], payout: ['🏦', 'Paid out to UPI'], admin: ['🛠️', 'Adjusted by admin'],
}

export function Ledger({ rows }) {
  if (!rows?.length) return <p className="muted">Nothing yet.</p>
  return (
    <ul className="tx-list">
      {rows.map((e) => {
        const [ico, label] = LEDGER[e.kind] || ['•', e.kind]
        const amt = e.amount_paise || 0
        return (
          <li key={e.entry_id}>
            <span className="tx-ico" aria-hidden="true">{ico}</span>
            <div className="tx-main"><b>{label}</b><span className="muted small">{when(e.created_at)}{e.note ? ` · ${e.note}` : ''}</span></div>
            <div className="tx-amt">
              <b className={amt > 0 ? 'ok' : ''}>{amt > 0 ? '+' : amt < 0 ? '−' : ''}{rupees(Math.abs(amt)) || '₹0'}</b>
              <span className="muted small">left {rupees(e.balance_after) || '₹0'}</span>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export default function Wallet() {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const [w, err, reload] = useLoad(() => get('/wallet/me'))
  const [amount, setAmount] = useState(null)
  const [custom, setCustom] = useState('')
  const [done, setDone] = useState('')
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!w) return <Loading />
  const need = Number(params.get('need') || 0)
  const isCompanion = user?.role === 'companion'
  const start = (paise) => {
    setDone('')
    if (w.razorpay) {
      act.run(async () => {
        const o = await post('/wallet/recharge', { amount_paise: paise })
        const res = await payWithRazorpay({ ...o.razorpay, name: site.brand })
        await post('/wallet/recharge/verify', { order_id: o.order_id, ...res })
        setDone(`${rupees(paise)} added to your wallet.`); reload()
      })
    } else setAmount(paise)
  }
  return (
    <div className="stack">
      <h1 style={{ marginBottom: 0 }}>Wallet</h1>
      <div className="card wallet-top">
        <div><span className="muted small">{isCompanion ? 'Your earnings' : 'Available'}</span><b className="wallet-big">{rupees(w.available_paise) || '₹0'}</b></div>
        {w.held_paise > 0 && <div><span className="muted small">Held for booking requests</span><b>{rupees(w.held_paise)}</b><span className="small muted">Paid if accepted, returned if not</span></div>}
        {!isCompanion && <div className="muted small" style={{ maxWidth: 360 }}>Chat is paid per minute at each companion's rate. A booking request holds rate × hours; it is paid when she accepts and returned if she declines or doesn't answer within 24 hours.</div>}
        {isCompanion && <div className="muted small" style={{ maxWidth: 360 }}>Your share of paid chats comes here. Our team sends it to your UPI ID and records each payout here.</div>}
      </div>
      {need > 0 && <p className="need-plan">You need {rupees(need)} more. Choose an amount below.</p>}
      {done && <p className="card ok">{done} {params.get('back') && <Link to={params.get('back')}><b>← Go back</b></Link>}</p>}
      {!isCompanion && (
        <div className="card stack">
          <h2 style={{ margin: 0 }}>Recharge</h2>
          {!w.razorpay && !w.test_payments && <p className="warn">Online payments are not switched on yet.</p>}
          {w.test_payments && <p className="test-note">🧪 <b>Test mode:</b> no real money. Use any card number.</p>}
          <div className="wallet-packs">
            {PACKS.map((p) => <button key={p} type="button" className={need && p >= need && PACKS.find((x) => x >= need) === p ? 'wallet-pack hot' : 'wallet-pack'} disabled={act.busy} onClick={() => start(p)}>{rupees(p)}</button>)}
          </div>
          <form className="row" onSubmit={(e) => { e.preventDefault(); const v = Math.round(Number(custom) * 100); if (v >= 10000) start(v) }}>
            <label>Other amount (₹)<input type="number" min={100} max={100000} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. 750" style={{ width: 160 }} /></label>
            <button className="ghost" disabled={act.busy || Number(custom) < 100}>Recharge</button>
          </form>
          <Err>{act.error}</Err>
        </div>
      )}
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Wallet history</h2>
        <Ledger rows={w.ledger} />
      </div>
      {!isCompanion && <div className="card"><h2 style={{ marginTop: 0 }}>Payments</h2><TransactionList compact /></div>}
      {amount && (
        <Modal title={`Recharge ${rupees(amount)}`} onClose={() => setAmount(null)}>
          <TestCard plan={{ price_paise: amount }} onBack={() => setAmount(null)} pay={async (last4) => {
            await post('/wallet/recharge', { amount_paise: amount, test_card_last4: last4 })
            setAmount(null); setDone(`${rupees(amount)} added to your wallet.`); reload()
          }} />
        </Modal>
      )}
    </div>
  )
}
