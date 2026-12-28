// Wallet: balance, money held for booking requests, recharge, and every entry (the log).
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { get, post } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { rupees, when } from '@shared/format.js'
import { payWithRazorpay } from '@shared/razorpay.js'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import { TestCard } from './TestCard.jsx'
import { TransactionList } from './Transactions.jsx'
import { site } from './site.js'

// helpers and companions: move earnings to their own bank account
function Withdraw({ w, bankAt, onDone }) {
  const [bank, err] = useLoad(() => get('/payments/payout-account'))
  const [v, setV] = useState('')
  const [done, setDone] = useState('')
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!bank) return null
  const paise = Math.round(Number(v) * 100)
  const min = w.min_withdraw_paise
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>Withdraw to your bank</h2>
      {!bank.bank_added ? <p style={{ margin: 0 }}>Add your bank account first, in your <Link to={bankAt}>{bankAt === '/' ? 'dashboard' : 'helper profile'}</Link>.</p>
        : w.available_paise < min ? <p className="muted" style={{ margin: 0 }}>You can withdraw once you have {rupees(min)} or more.</p> : (
          <form className="row" onSubmit={(e) => { e.preventDefault(); setDone(''); act.run(async () => {
            const r = await post('/wallet/withdraw', { amount_paise: paise })
            setDone(r.razorpay_status === 'checking'
              ? `Your withdrawal of ${rupees(paise)} is being checked with the bank. If it doesn't go through, the money comes back to your wallet.`
              : `${rupees(paise)} is on its way to ••••${bank.account_last4}. It usually arrives within a few hours.`)
            setV(''); onDone()
          }) }}>
            <label>Amount (₹)<input type="number" required min={min / 100} max={w.available_paise / 100} step="0.01" value={v} onChange={(e) => setV(e.target.value)} style={{ width: 160 }} /></label>
            <button type="button" className="ghost" onClick={() => setV(String(w.available_paise / 100))}>All of it</button>
            <button disabled={act.busy || !(paise >= min && paise <= w.available_paise)}>{act.busy ? 'Sending…' : 'Withdraw'}</button>
            <span className="small muted">To {bank.holder_name}, ••••{bank.account_last4}</span>
          </form>
        )}
      {done && <p className="ok" style={{ margin: 0 }}>{done}</p>}
      <Err>{act.error}</Err>
    </div>
  )
}

// a helper's two amounts: what they can withdraw now, and what is theirs once each job is completed
export function HelperMoney({ w }) {
  return (
    <>
      <div className="hm-two">
        <div className="card"><span className="muted small">✅ You can withdraw now</span><b className="wallet-big" style={{ display: 'block' }}>{rupees(w.available_paise) || '₹0'}</b><span className="small muted">From completed jobs, after our fee</span></div>
        <div className="card"><span className="muted small">🔒 Yours after the job is done</span><b className="wallet-big" style={{ display: 'block' }}>{rupees(w.locked_paise) || '₹0'}</b><span className="small muted">Paid by the customer. Unlocks when you enter their happy code</span></div>
      </div>
      {w.locked?.length > 0 && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Locked, by job</h2>
          <ul className="tx-list">
            {w.locked.map((j) => (
              <li key={j.task_id}>
                <span className="tx-ico" aria-hidden="true">🔒</span>
                <div className="tx-main"><Link to={`/my-jobs/${j.task_id}`}><b>{j.title}</b></Link><span className="muted small">{when(j.starts_at)}{j.status === 'disputed' ? ' · on hold: the customer reported a problem' : j.status === 'done' ? ' · waiting for the happy code' : ''}</span></div>
                <div className="tx-amt"><b>{rupees(j.amount_paise)}</b></div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

const PACKS = [5000, 10000, 20000, 50000, 100000, 200000, 500000]
export const CHAT_PACKS = [5000, 10000, 20000, 50000]   // ₹50, ₹100, ₹200, ₹500: asked when starting a chat
export const LEDGER = {
  recharge: ['💳', 'Recharge'], chat_refund: ['↩️', 'Chat minute refunded'], plan: ['⭐', 'Plan'], chat: ['💬', 'Chat'], chat_earning: ['💰', 'Chat earning'],
  booking_hold: ['⏳', 'Held for a booking'], booking_release: ['↩️', 'Returned'], booking: ['📅', 'Booking paid'],
  refund: ['↩️', 'Refund'], task_earning: ['💰', 'Task earning'], payout: ['🏦', 'Sent to your bank'], payout_reversed: ['↩️', 'Payout failed, money put back'], admin: ['🛠️', 'Adjusted by admin'],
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

export default function Wallet({ bankAt = '/helper-profile' }) {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const [w, err, reload] = useLoad(() => get('/wallet/me'))
  const [amount, setAmount] = useState(null)
  const [doneReceipt, setDoneReceipt] = useState(null)
  const [custom, setCustom] = useState('')
  const [done, setDone] = useState('')
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!w) return <Loading />
  const need = Number(params.get('need') || 0)
  const isCompanion = user?.role === 'companion'
  const helpers = bankAt !== '/'   // the helper website, not the old companion one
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
      {isCompanion && helpers ? <HelperMoney w={w} /> : <div className="card wallet-top">
        <div><span className="muted small">{isCompanion ? 'Your earnings' : 'Available'}</span><b className="wallet-big">{rupees(w.available_paise) || '₹0'}</b></div>
        {w.held_paise > 0 && <div><span className="muted small">{helpers ? 'Paid for your bookings' : 'Held for booking requests'}</span><b>{rupees(w.held_paise)}</b><span className="small muted">{helpers ? 'We hold it until each job is done' : 'Paid if accepted, returned if not'}</span></div>}
        {!isCompanion && helpers && <div className="muted small" style={{ maxWidth: 360 }}>You pay online when you book. If a booking is cancelled or your helper can't come, the money comes back here and is used first for your next booking.</div>}
        {!isCompanion && !helpers && <div className="muted small" style={{ maxWidth: 360 }}>Chat is paid per minute at each companion's rate. A booking request holds rate × hours; it is paid when she accepts and returned if she declines or doesn't answer within 24 hours.</div>}
        {isCompanion && <div className="muted small" style={{ maxWidth: 360 }}>Your share of each completed job comes here. Withdraw it to your bank account whenever you like.</div>}
      </div>}
      {need > 0 && <p className="need-plan">You need {rupees(need)} more. Choose an amount below.</p>}
      {done && <p className="card ok">{done} {params.get('back') && <Link to={params.get('back')}><b>← Go back</b></Link>}</p>}
      {isCompanion && <Withdraw w={w} bankAt={bankAt} onDone={reload} />}
      {!isCompanion && (
        <div className="card stack">
          <h2 style={{ margin: 0 }}>Recharge</h2>
          {!w.razorpay && !w.test_payments && <p className="warn">Online payments are not switched on yet.</p>}
          {w.test_payments && <p className="test-note">🧪 <b>Test mode:</b> no real money. Use any card number.</p>}
          <div className="wallet-packs">
            {PACKS.map((p) => <button key={p} type="button" className={need && p >= need && PACKS.find((x) => x >= need) === p ? 'wallet-pack hot' : 'wallet-pack'} disabled={act.busy} onClick={() => start(p)}>{rupees(p)}</button>)}
          </div>
          <form className="row" onSubmit={(e) => { e.preventDefault(); const v = Math.round(Number(custom) * 100); if (v >= 5000) start(v) }}>
            <label>Other amount (₹)<input type="number" min={50} max={100000} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. 750" style={{ width: 160 }} /></label>
            <button className="ghost" disabled={act.busy || Number(custom) < 50}>Recharge</button>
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
        <Modal title={doneReceipt ? 'Payment successful' : `Recharge ${rupees(amount)}`} onClose={() => { setAmount(null); setDoneReceipt(null) }}>
          {doneReceipt ? (
            <div className="form-gap receipt">
              <div className="receipt-tick">✓</div>
              <h3>Payment successful!</h3>
              <p className="muted" style={{ margin: 0 }}><b>{rupees(doneReceipt.amount)}</b> has been added to your wallet{doneReceipt.last4 ? ` from card •••• ${doneReceipt.last4}` : ''}.</p>
              <button className="wide-btn" onClick={() => { setAmount(null); setDoneReceipt(null) }}>Done</button>
            </div>
          ) : (
            <TestCard plan={{ price_paise: amount }} onBack={() => setAmount(null)} pay={async (last4) => {
              await post('/wallet/recharge', { amount_paise: amount, test_card_last4: last4 })
              setDone(`${rupees(amount)} added to your wallet.`)
              setDoneReceipt({ amount, last4 })
              reload()
            }} />
          )}
        </Modal>
      )}
    </div>
  )
}

// Recharge pop-up used where money is needed: starting a chat (₹50 / ₹100 / ₹200 / ₹500, each with the minutes it
// buys at her rate) or sending a booking request (the amount still missing). Razorpay when it is on, else the test card.
export function RechargeModal({ title, intro, amounts, rate, onClose, onDone }) {
  const [w, setW] = useState(null)
  const [pick, setPick] = useState(null)
  const [paidInfo, setPaidInfo] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { get('/wallet/me').then(setW).catch((e) => setErr(e.message)) }, [])
  const done = (paise) => { onDone?.(paise) }
  const choose = async (paise) => {
    setErr(null)
    if (w?.razorpay) {
      setBusy(true)
      try {
        const o = await post('/wallet/recharge', { amount_paise: paise })
        const res = await payWithRazorpay({ ...o.razorpay, name: site.brand })
        await post('/wallet/recharge/verify', { order_id: o.order_id, ...res })
        setPaidInfo({ amount: paise, last4: '' })
      } catch (e) { setErr(e.message) } finally { setBusy(false) }
    } else setPick(paise)
  }
  return (
    <Modal title={paidInfo ? 'Payment successful' : pick ? `Add ${rupees(pick)} to your wallet` : title} onClose={() => { if (paidInfo) done(paidInfo.amount); else onClose() }}>
      {paidInfo ? (
        <div className="form-gap receipt">
          <div className="receipt-tick">✓</div>
          <h3>Payment successful!</h3>
          <p className="muted" style={{ margin: 0 }}><b>{rupees(paidInfo.amount)}</b> has been added to your wallet{paidInfo.last4 ? ` from card •••• ${paidInfo.last4}` : ''}.</p>
          <button className="wide-btn" onClick={() => done(paidInfo.amount)}>Continue</button>
        </div>
      ) : !w ? (err ? <Err>{err}</Err> : <Loading />) : pick ? (
        <TestCard plan={{ price_paise: pick }} onBack={() => setPick(null)} pay={async (last4) => {
          await post('/wallet/recharge', { amount_paise: pick, test_card_last4: last4 })
          setPaidInfo({ amount: pick, last4 })
        }} />
      ) : (
        <div className="stack">
          {intro && <div>{intro}</div>}
          <p className="small muted" style={{ margin: 0 }}>Your wallet: <b>{rupees(w.available_paise) || '₹0'}</b>. Choose an amount to add:</p>
          {!w.razorpay && !w.test_payments && <p className="warn">Online payments are not switched on yet.</p>}
          <div className="recharge-packs">
            {amounts.map((p, i) => (
              <button key={p} type="button" className={i === 1 && amounts.length > 2 ? 'recharge-pack hot' : 'recharge-pack'} disabled={busy} onClick={() => choose(p)}>
                <b>{rupees(p)}</b>
                {rate ? <span>{Math.floor((p + (w.available_paise || 0)) / rate)} min chat</span> : null}
                {i === 1 && amounts.length > 2 && <em>Popular</em>}
              </button>
            ))}
          </div>
          {w.test_payments && <p className="test-note small">🧪 Test mode: no real money is taken.</p>}
          <Err>{err}</Err>
        </div>
      )}
    </Modal>
  )
}
