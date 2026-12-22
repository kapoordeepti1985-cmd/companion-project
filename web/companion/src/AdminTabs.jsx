import { site } from './site.js'
import { mapsLink } from '@shared/maps.js'
import { fullAddress } from './Bookings.jsx'
import { useState } from 'react'
import { del, get, post, put } from '@shared/api.js'
import { rupees, when } from '@shared/format.js'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import { AdminAi } from './AiSaathi.jsx'
import { Ledger } from './Wallet.jsx'

function Kyc() {
  const [rows, err, reload] = useLoad(() => get('/admin/companions?status=pending'))
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  if (!rows.length) return <p className="muted">No companions waiting.</p>
  return rows.map((r) => (
    <div className="card" key={r.user_id}>
      <div className="spread"><b>{r.profile?.display_name}</b><span className="muted small">Applied {when(r.applied_at)}</span></div>
      <p>{r.profile?.city} · {rupees(r.companion?.hourly_rate_paise)}/hr · Selfie {r.profile?.is_verified ? <span className="ok">verified</span> : <span className="warn">not verified yet</span>}</p>
      <p className="small">{(r.companion?.activity_slugs || []).join(', ').replaceAll('_', ' ')}</p>
      {r.profile?.bio && <p className="muted small">{r.profile.bio}</p>}
      <p className="small muted">Check their ID offline (video call or in person) before approving. The app doesn't store ID documents.</p>
      <div className="row">
        <button disabled={act.busy || !r.profile?.is_verified} onClick={() => act.run(async () => { await post(`/admin/companions/${r.user_id}/kyc`, { approve: true }); reload() })}>Approve and list</button>
        <button className="ghost" disabled={act.busy} onClick={() => act.run(async () => { await post(`/admin/companions/${r.user_id}/kyc`, { approve: false }); reload() })}>Reject</button>
      </div>
      <Err>{act.error}</Err>
    </div>
  ))
}

function CareApprovals() {
  const [rows, err, reload] = useLoad(() => get('/admin/service-approvals'))
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  if (!rows.length) return <p className="muted">No care services waiting.</p>
  return (
    <div className="card">
      <p className="small muted">Elder care, medical appointment support and errands need an extra check (experience, references) before customers can book them.</p>
      <table><tbody>
        {rows.map((r) => (
          <tr key={r.companion_id + r.activity_slug}>
            <td>{r.profile?.display_name}</td><td>{r.activity_slug.replaceAll('_', ' ')}</td>
            <td className="row">
              <button className="small" disabled={act.busy} onClick={() => act.run(async () => { await post(`/admin/companions/${r.companion_id}/services/${r.activity_slug}`, { approve: true }); reload() })}>Approve</button>
              <button className="small ghost" disabled={act.busy} onClick={() => act.run(async () => { await post(`/admin/companions/${r.companion_id}/services/${r.activity_slug}`, { approve: false }); reload() })}>Reject</button>
            </td>
          </tr>
        ))}
      </tbody></table>
      <Err>{act.error}</Err>
    </div>
  )
}
function Payouts() {
  const [rows, err, reload] = useLoad(() => get('/admin/payouts?status=held'))
  const act = useAction()
  const [msg, setMsg] = useState(null)
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  const due = rows.filter((r) => r.due && r.bank?.bank_added)
  return (
    <div className="card">
      <p className="small muted">Each payout is the companion's share (the booking minus the 20% platform fee). Razorpay (RazorpayX) sends it to her bank account; nobody sends money by hand. A payout becomes due when the hold time after the booking is over and there is no dispute.</p>
      {due.length > 0 && <button disabled={act.busy} onClick={() => window.confirm(`Send ${due.length} due payout(s) through Razorpay?`) && act.run(async () => {
        const r = await post('/admin/payouts/send-due'); setMsg(`Sent ${r.sent.length}${r.skipped.length ? `, skipped ${r.skipped.length}: ${r.skipped.map((x) => x.reason).join('; ')}` : ''}`); reload()
      })}>Send all due payouts ({due.length})</button>}
      {msg && <p className="ok small">{msg}</p>}
      {!rows.length && <p className="muted">No payouts waiting.</p>}
      <table><tbody>
        {rows.map((r) => (
          <tr key={r.booking_id}>
            <td><b>{rupees(r.amount_paise)}</b><div className="small muted">Booking {String(r.booking_id).slice(0, 8)}</div></td>
            <td>{r.bank?.bank_added ? <>{r.bank.holder_name}<div className="small muted">A/c ••••{r.bank.account_last4} · {r.bank.ifsc}</div></> : <span className="warn">No bank account yet</span>}</td>
            <td>{r.on_hold ? <span className="warn">On hold (dispute)</span> : r.due ? <span className="ok">Due now</span> : `After ${when(r.release_after)}`}
              {r.failure_reason && <div className="small" style={{ color: 'var(--bad)' }}>Last try failed: {r.failure_reason}</div>}</td>
            <td><button className="small" disabled={act.busy || r.on_hold || !r.due || !r.bank?.bank_added}
              onClick={() => window.confirm(`Send ${rupees(r.amount_paise)} to ${r.bank.holder_name} through Razorpay?`) && act.run(async () => { await post(`/admin/payouts/${r.booking_id}/send`); reload() })}>
              {r.failure_reason ? 'Try again' : 'Send via Razorpay'}</button></td>
          </tr>
        ))}
      </tbody></table>
      <Err>{act.error}</Err>
    </div>
  )
}

function Refunds() {
  const [rows, err, reload] = useLoad(() => get('/admin/refunds?status=pending'))
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  return (
    <div className="card">
      <p className="small muted">Refunds go back automatically: to the wallet, or through Razorpay to the card or bank that paid. Only refunds where Razorpay failed wait here, so you can try again.</p>
      {!rows.length && <p className="muted">No refunds waiting.</p>}
      <table><tbody>
        {rows.map((r) => (
          <tr key={r.refund_id}>
            <td><b>{rupees(r.amount_paise)}</b></td><td>{r.reason}</td><td className="small muted">Booking {String(r.booking_id).slice(0, 8)}</td>
            <td><button className="small" disabled={act.busy} onClick={() => window.confirm(`Refund ${rupees(r.amount_paise)} through Razorpay?`) && act.run(async () => { await post(`/admin/refunds/${r.refund_id}/razorpay`); reload() })}>Try again via Razorpay</button></td>
          </tr>
        ))}
      </tbody></table>
      <Err>{act.error}</Err>
    </div>
  )
}

function Disputes() {
  const [rows, err, reload] = useLoad(() => get('/admin/disputes'))
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  if (!rows.length) return <p className="muted">No open disputes.</p>
  return rows.map((d) => (
    <div className="card" key={d.booking_id}>
      <b>{d.booking?.activity_name}</b> · {when(d.booking?.starts_at)} · {rupees(d.booking?.amount_paise)}
      <p>“{d.reason}”</p>
      <p className="small muted">Read the booking chat and check-ins before deciding. The refund goes to the customer; the rest goes to the companion after the platform's share.</p>
      <div className="row">
        {[[100, 'Full refund'], [50, 'Half refund'], [0, 'Pay companion in full']].map(([pct, label]) => (
          <button key={pct} className={pct === 0 ? 'small' : 'small ghost'} disabled={act.busy}
            onClick={() => act.run(async () => { await post(`/admin/disputes/${d.booking_id}/resolve`, { refund_percent: pct }); reload() })}>{label}</button>
        ))}
      </div>
      <Err>{act.error}</Err>
    </div>
  ))
}

export const adminTabs = [
  ['kyc', 'Companions', Kyc, '/admin/companions?status=pending'],
  ['care', 'Care services', CareApprovals, '/admin/service-approvals'],
  ['payouts', 'Payouts', Payouts, '/admin/payouts?status=held'],
  ['refunds', 'Refunds', Refunds, '/admin/refunds?status=pending'],
  ['disputes', 'Disputes', Disputes, '/admin/disputes'],
]

const B_COLOR = { completed: '#15803d', paid: '#15803d', in_progress: '#2563eb', requested: '#b45309', accepted: '#b45309',
  cancelled: '#6b6976', declined: '#6b6976', expired: '#6b6976', no_show: '#b91c1c', disputed: '#b91c1c' }
const person = (p) => p ? (p.display_name || p.email || '—') : '—'
const Stat = ({ label, value }) => <div className="card admin-tile"><span className="admin-count">{value}</span><span>{label}</span></div>

// Every booking on the platform. Pass userId to see one person's bookings.
export function AllBookings({ userId }) {
  const [f, setF] = useState({ status: '', q: '', days: '' })
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(null)
  const [data, err] = useLoad(() => post('/admin/bookings/search', { status: f.status, q: f.q, days: Number(f.days) || 0, ...(userId ? { user_id: userId } : {}) }), [f.status, f.q, f.days, userId])
  const [detail] = useLoad(() => (open ? get(`/admin/bookings/${open}`) : Promise.resolve(null)), [open])
  return (
    <div>
      <form className="card row" onSubmit={(e) => { e.preventDefault(); setF({ ...f, q }) }}>
        {!userId && <label style={{ flex: 1 }}>Search customer or companion<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="name or email" /></label>}
        <label>Status
          <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="">All</option>{(data?.statuses || []).map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}
          </select>
        </label>
        <label>Made in
          <select value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })}>
            <option value="">All time</option><option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
          </select>
        </label>
        {!userId && <button>Search</button>}
      </form>
      <Err>{err}</Err>
      {!data ? <Loading /> : (
        <>
          <div className="grid">
            <Stat label="Bookings" value={data.total} />
            <Stat label="Paid booking value" value={rupees(data.booked_value_paise) || '₹0'} />
            <Stat label="Platform commission" value={rupees(data.commission_paise) || '₹0'} />
          </div>
          {!data.bookings.length ? <p className="muted">No bookings found.</p> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="admin-table">
                <thead><tr><th>When</th><th>Customer</th><th>Companion</th><th>Service</th><th>Place</th><th>Amount</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {data.bookings.map((b) => (
                    <tr key={b.booking_id}>
                      <td className="small">{when(b.starts_at)}<br /><span className="muted">made {when(b.created_at)}</span></td>
                      <td>{person(b.seeker)}<br /><span className="small muted">{b.seeker?.email}</span></td>
                      <td>{person(b.companion)}<br /><span className="small muted">{b.companion?.email}</span></td>
                      <td>{b.activity_name}</td>
                      <td className="small">{b.place_name}</td>
                      <td>{rupees(b.amount_paise)}</td>
                      <td><b style={{ color: B_COLOR[b.status] }}>{b.status.replace('_', ' ')}</b></td>
                      <td><button className="small ghost" onClick={() => setOpen(open === b.booking_id ? null : b.booking_id)}>{open === b.booking_id ? 'Hide' : 'Details'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {open && detail && detail.booking_id === open && (
            <div className="card">
              <div className="spread"><b>Booking {detail.booking_id.slice(0, 8)}</b><button className="small ghost" onClick={() => setOpen(null)}>Close</button></div>
              <p>{person(detail.seeker)} booked {person(detail.companion)} for {detail.activity_name} at {detail.place_name}{fullAddress(detail) && `, ${fullAddress(detail)}`}, {when(detail.starts_at)}. <a href={mapsLink(detail)} target="_blank" rel="noopener noreferrer">Map ↗</a></p>
              <p className="small">Amount {rupees(detail.amount_paise)} · commission {rupees(detail.commission_paise) || '₹0'} · companion gets {rupees(detail.payout_paise)}</p>
              {detail.note && <p className="small muted">Customer's note: {detail.note}</p>}
              {detail.cancel_reason && <p className="small warn">Cancelled: {detail.cancel_reason}</p>}
              <p className="small"><b>Payment:</b> {detail.payment ? `${detail.payment.status || ''} ${detail.payment.amount_paise ? rupees(detail.payment.amount_paise) : ''}`.trim() || 'recorded' : 'none yet'}</p>
              <b className="small">History</b>
              <ul className="small">{(detail.history || []).map((h, i) => <li key={i}>{h.created_at ? when(h.created_at) : ''} · {h.from_status || 'new'} → {h.to_status}{h.note ? ` (${h.note})` : ''}</li>)}</ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// Every payment ever made: who paid, for whom, refunds and the companion's payout.
export function AllPayments({ userId }) {
  const [f, setF] = useState({ status: '', days: '' })
  const [data, err] = useLoad(() => post('/admin/payments-all', { status: f.status, days: Number(f.days) || 0, ...(userId ? { user_id: userId } : {}) }), [f.status, f.days, userId])
  return (
    <div>
      <div className="card row">
        <label>Status
          <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="">All</option>{['created', 'submitted', 'captured', 'rejected', 'failed', 'refunded'].map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
        <label>Made in
          <select value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })}>
            <option value="">All time</option><option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
          </select>
        </label>
      </div>
      <Err>{err}</Err>
      {!data ? <Loading /> : (
        <>
          <div className="grid">
            <Stat label="Payments" value={data.total} />
            <Stat label="Money received" value={rupees(data.received_paise) || '₹0'} />
            <Stat label="Refunded" value={rupees(data.refunded_paise) || '₹0'} />
            <Stat label="Platform commission" value={rupees(data.commission_paise) || '₹0'} />
          </div>
          {!data.payments.length ? <p className="muted">No payments found.</p> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="admin-table">
                <thead><tr><th>Date</th><th>Paid by</th><th>Companion</th><th>Amount</th><th>Reference</th><th>Status</th><th>Refunded</th><th>Payout</th><th>Booking</th></tr></thead>
                <tbody>
                  {data.payments.map((x) => (
                    <tr key={x.payment_id}>
                      <td className="small">{when(x.created_at)}</td>
                      <td>{person(x.paid_by)}<br /><span className="small muted">{x.paid_by?.email}</span></td>
                      <td>{person(x.companion)}</td>
                      <td><b>{rupees(x.amount_paise)}</b></td>
                      <td className="small">{x.provider_payment_id || x.provider_order_id || '—'}</td>
                      <td>{x.status}</td>
                      <td>{x.refunded_paise ? rupees(x.refunded_paise) : '—'}</td>
                      <td className="small">{x.payout ? `${x.payout.status} ${rupees(x.payout.amount_paise)}` : '—'}</td>
                      <td className="small">{x.booking_status?.replace('_', ' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function UserWallet({ userId }) {
  const [w, err] = useLoad(() => get(`/admin/wallets/${userId}`), [userId])
  if (err) return <Err>{err}</Err>
  if (!w) return <Loading />
  return (
    <div className="card stack">
      <p style={{ margin: 0 }}><b>{rupees(w.available_paise) || '₹0'}</b> available{w.held_paise ? ` · ${rupees(w.held_paise)} held for booking requests` : ''}. Adjust or pay out from Money → Wallets.</p>
      <Ledger rows={w.ledger} />
    </div>
  )
}

// Shown when an admin opens a user from the Users tab.
export function UserActivity({ user }) {
  return (
    <div>
      {site.membership && user.role === 'seeker' && <MemberPanel userId={user.user_id} />}
      <h3>Wallet</h3>
      <UserWallet userId={user.user_id} />
      <h3>Bookings</h3>
      <AllBookings userId={user.user_id} />
      <h3>Booking payments</h3>
      <AllPayments userId={user.user_id} />
      {site.membership && <><h3>Membership payments</h3><MembershipOrders userId={user.user_id} /></>}
    </div>
  )
}

// A person's plan and credits; admins can give credits or a plan, or end the plan.
function MemberPanel({ userId }) {
  const [m, err, reload] = useLoad(() => get(`/admin/members/${userId}`), [userId])
  const [plans] = useLoad(() => get('/admin/plans'))
  const [delta, setDelta] = useState('')
  const [note, setNote] = useState('')
  const [planId, setPlanId] = useState('')
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!m) return <Loading />
  const run = (fn) => act.run(async () => { await fn(); reload() })
  return (
    <div className="card stack">
      <h3 style={{ margin: 0 }}>Membership and credits</h3>
      <div className="mem-status">
        <div><span className="muted small">Plan</span><b>{m.active ? m.membership.plan_name : 'None'}</b>{m.active && <span className="small muted">until {when(m.membership.ends_at)}</span>}</div>
        <div><span className="muted small">Credits</span><b>{m.credits}</b></div>
        <div><span className="muted small">Requests today</span><b>{m.requests_today} / {m.requests_per_day}</b></div>
      </div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); run(async () => { await post(`/admin/members/${userId}/credits`, { delta: Number(delta), note }); setDelta(''); setNote('') }) }}>
        <label>Add or remove credits<input type="number" required value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="e.g. 5 or -2" style={{ width: 130 }} /></label>
        <label style={{ flex: 1 }}>Note<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why (kept in the credit history)" /></label>
        <button disabled={act.busy}>Save</button>
      </form>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (planId && window.confirm('Give this plan free? Its days and credits are added.')) run(() => post(`/admin/members/${userId}/membership`, { plan_id: planId })) }}>
        <label style={{ flex: 1 }}>Give a plan free
          <select value={planId} onChange={(e) => setPlanId(e.target.value)}><option value="">Choose plan</option>{(plans || []).map((p) => <option key={p.plan_id} value={p.plan_id}>{p.name} · {p.days} days · {p.credits} credits</option>)}</select>
        </label>
        <button disabled={act.busy || !planId}>Give plan</button>
        {m.active && <button type="button" className="ghost" disabled={act.busy} onClick={() => window.confirm('End this plan now? They lose messaging and booking until they buy again.') && run(() => del(`/admin/members/${userId}/membership`))}>End plan now</button>}
      </form>
      <Err>{act.error}</Err>
      {m.ledger?.length > 0 && (
        <details><summary className="small">Credit history ({m.ledger.length})</summary>
          <table className="admin-table"><tbody>{m.ledger.map((e) => <tr key={e.entry_id}><td className="small">{e.reason}</td><td>{e.delta > 0 ? '+' : ''}{e.delta}</td><td className="small muted">→ {e.balance_after}</td><td className="small muted">{e.ref_id}</td></tr>)}</tbody></table>
        </details>
      )}
    </div>
  )
}

const EMPTY_PLAN = { name: '', price_rupees: '', wallet_rupees: '', days: 30, credits: 0, requests_per_day: 3, features: '', highlight: false, active: true, sort: 0 }

// Membership plans: name, price, how long, credits, daily booking requests, what the card says.
function Plans() {
  const [plans, err, reload] = useLoad(() => get('/admin/plans'))
  const [edit, setEdit] = useState(null)
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!plans) return <Loading />
  const open = (p) => setEdit(p ? { ...p, price_rupees: p.price_paise / 100, wallet_rupees: p.wallet_paise == null ? '' : p.wallet_paise / 100, features: (p.features || []).join('\n') } : { ...EMPTY_PLAN, sort: plans.length })
  const save = (e) => {
    e.preventDefault()
    act.run(async () => {
      const body = { name: edit.name, price_paise: Math.round(Number(edit.price_rupees) * 100), wallet_paise: edit.wallet_rupees === '' ? null : Math.round(Number(edit.wallet_rupees) * 100), days: Number(edit.days), credits: Number(edit.credits) || 0,
        requests_per_day: Number(edit.requests_per_day), features: String(edit.features).split('\n'), highlight: !!edit.highlight, active: !!edit.active, sort: Number(edit.sort) || 0 }
      if (edit.plan_id) await put(`/admin/plans/${edit.plan_id}`, body); else await post('/admin/plans', body)
      setEdit(null); reload()
    })
  }
  const set = (k, v) => setEdit({ ...edit, [k]: v })
  return (
    <div>
      <p className="muted small">People who book need a plan to chat and send booking requests. The plan's "to wallet" amount (the price, unless you set another) goes into their wallet. Changing a price affects new purchases only.</p>
      <div style={{ overflowX: 'auto' }}>
        <table className="admin-table">
          <thead><tr><th>Plan</th><th>Price</th><th>Days</th><th>To wallet</th><th>Requests / day</th><th>Shown</th><th /></tr></thead>
          <tbody>{plans.map((p) => (
            <tr key={p.plan_id}>
              <td><b>{p.name}</b>{p.highlight && <span className="tag">Most popular</span>}</td>
              <td>{rupees(p.price_paise)}</td><td>{p.days}</td><td>{rupees(p.wallet_paise ?? p.price_paise)}</td><td>{p.requests_per_day}</td>
              <td>{p.active ? 'Yes' : <span className="muted">Hidden</span>}</td>
              <td><div className="row" style={{ flexWrap: 'nowrap', gap: '.3rem' }}>
                <button className="small ghost" onClick={() => open(p)}>Edit</button>
                <button className="small ghost" disabled={act.busy} onClick={() => window.confirm(`Delete the ${p.name} plan? People who bought it keep it until it ends.`) && act.run(async () => { await del(`/admin/plans/${p.plan_id}`); reload() })}>Delete</button>
              </div></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <button style={{ marginTop: '1rem' }} onClick={() => open(null)}>+ New plan</button>
      <Err>{act.error}</Err>
      {edit && (
        <Modal title={edit.plan_id ? `Edit ${edit.name}` : 'New plan'} onClose={() => setEdit(null)}>
          <form className="stack" onSubmit={save}>
            <label>Name<input required maxLength={40} value={edit.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Gold" /></label>
            <div className="row">
              <label>Price (₹)<input type="number" required min={1} step="1" value={edit.price_rupees} onChange={(e) => set('price_rupees', e.target.value)} /></label>
              <label>Valid for (days)<input type="number" required min={1} value={edit.days} onChange={(e) => set('days', e.target.value)} /></label>
            </div>
            <div className="row">
              <label>Added to wallet (₹)<input type="number" min={0} value={edit.wallet_rupees} onChange={(e) => set('wallet_rupees', e.target.value)} placeholder="= price" /></label>
              <label>Booking requests a day<input type="number" required min={0} value={edit.requests_per_day} onChange={(e) => set('requests_per_day', e.target.value)} /></label>
              <label>Order<input type="number" value={edit.sort} onChange={(e) => set('sort', e.target.value)} style={{ width: 80 }} /></label>
            </div>
            <label>What the card says (one line each)<textarea rows={4} value={edit.features} onChange={(e) => set('features', e.target.value)} placeholder={'5 booking requests a day\nValid for 90 days'} /></label>
            <label style={{ fontWeight: 400 }}><input type="checkbox" checked={!!edit.highlight} onChange={(e) => set('highlight', e.target.checked)} /> Show “Most popular” badge</label>
            <label style={{ fontWeight: 400 }}><input type="checkbox" checked={!!edit.active} onChange={(e) => set('active', e.target.checked)} /> Show this plan to buyers</label>
            <Err>{act.error}</Err>
            <button disabled={act.busy}>Save plan</button>
          </form>
        </Modal>
      )}
    </div>
  )
}

// Razorpay on/off, test or live, test payments, and the credit cost of a chat.
function PaymentSettings() {
  const [st, err, reload] = useLoad(() => get('/admin/payment-settings'))
  const [f, setF] = useState(null)
  const [ok, setOk] = useState(false)
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!st) return <Loading />
  const v = f || { razorpay_enabled: !!st.razorpay_enabled, razorpay_mode: st.razorpay_mode || 'test', credits_per_chat: st.credits_per_chat ?? 0, test_payments: !!st.test_payments,
    chat_min: (st.chat_rate_min_paise || 500) / 100, rzx_test: st.razorpayx_account_test || '', rzx_live: st.razorpayx_account_live || '', chat_max: (st.chat_rate_max_paise || 5000) / 100, chat_default: (st.chat_rate_default_paise || 1000) / 100 }
  const set = (k, val) => { setOk(false); setF({ ...v, [k]: val }) }
  const keys = st.keys || {}
  return (
    <form className="card stack" style={{ maxWidth: 680 }} onSubmit={(e) => { e.preventDefault(); act.run(async () => { await put('/admin/payment-settings', { razorpay_enabled: v.razorpay_enabled, razorpay_mode: v.razorpay_mode, test_payments: v.test_payments, credits_per_chat: Number(v.credits_per_chat) || 0, chat_rate_min_paise: Math.round(Number(v.chat_min) * 100), chat_rate_max_paise: Math.round(Number(v.chat_max) * 100), chat_rate_default_paise: Math.round(Number(v.chat_default) * 100), razorpayx_account_test: v.rzx_test, razorpayx_account_live: v.rzx_live }); setF(null); setOk(true); reload() }) }}>
      <h3 style={{ margin: 0 }}>Razorpay keys</h3>
      <table className="admin-table"><tbody>
        {['test', 'live'].map((m) => <tr key={m}><td>{m === 'test' ? 'Test keys' : 'Live keys'}</td><td>{keys[m]?.configured ? <span className="ok">✓ set ({keys[m].key_id})</span> : <span className="warn">not set</span>}</td></tr>)}
        <tr><td>Webhook secret</td><td>{st.webhook_secret_set ? <span className="ok">✓ set</span> : <span className="warn">not set</span>}</td></tr>
      </tbody></table>
      <p className="small muted">For safety the keys are kept in the server's <code>.env</code> file (RAZORPAY_TEST_KEY_ID, RAZORPAY_TEST_KEY_SECRET, RAZORPAY_LIVE_KEY_ID, RAZORPAY_LIVE_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET), not in the database. In the Razorpay dashboard add the webhook URL <code>{window.location.origin}{st.webhook_path}</code> with the events payment.captured and order.paid.</p>
      <h3 style={{ margin: '.5rem 0 0' }}>Test payments</h3>
      <label style={{ fontWeight: 400 }}><input type="checkbox" checked={v.test_payments} onChange={(e) => set('test_payments', e.target.checked)} /> Test payments: plans start without real money (for trying the site)</label>
      <p className="small muted">{st.test_payments_active ? '🧪 Test payments are ON now. Anyone can get a plan free. ' : 'Test payments are off. '}Turn this off before going live. It always stays off while Razorpay is on in Live mode.</p>
      <h3 style={{ margin: '.5rem 0 0' }}>Razorpay</h3>
      <label style={{ fontWeight: 400 }}><input type="checkbox" checked={v.razorpay_enabled} onChange={(e) => set('razorpay_enabled', e.target.checked)} /> Take payments with Razorpay</label>
      <label>Mode
        <select value={v.razorpay_mode} onChange={(e) => set('razorpay_mode', e.target.value)}>
          <option value="test">Test (no real money)</option><option value="live">Live (real payments)</option>
        </select>
      </label>
      <p className="small muted">Plans and bookings are paid online only: through Razorpay when it is on, or with a test card while test payments are on. Every payment is checked automatically and shows in Booking payments and Membership payments.</p>
      <h3 style={{ margin: '.5rem 0 0' }}>Payouts to companions (RazorpayX)</h3>
      <div className="row">
        <label>RazorpayX account number (test)<input inputMode="numeric" value={v.rzx_test} onChange={(e) => set('rzx_test', e.target.value.replace(/\D/g, ''))} style={{ width: 230 }} /></label>
        <label>RazorpayX account number (live)<input inputMode="numeric" value={v.rzx_live} onChange={(e) => set('rzx_live', e.target.value.replace(/\D/g, ''))} style={{ width: 230 }} /></label>
      </div>
      <p className="small muted">Payouts are sent from this RazorpayX account to each companion's bank account (Razorpay dashboard → RazorpayX → My Account shows the number). Keep enough balance in it. In RazorpayX → Webhooks add the same webhook URL with the events payout.failed, payout.reversed and payout.rejected, so failed payouts come back here to retry.</p>
      <h3 style={{ margin: '.5rem 0 0' }}>Paid chat (per minute)</h3>
      <div className="row">
        <label>Lowest rate (₹/min)<input type="number" min={1} value={v.chat_min} onChange={(e) => set('chat_min', e.target.value)} style={{ width: 110 }} /></label>
        <label>Highest rate (₹/min)<input type="number" min={1} value={v.chat_max} onChange={(e) => set('chat_max', e.target.value)} style={{ width: 110 }} /></label>
        <label>Default rate (₹/min)<input type="number" min={1} value={v.chat_default} onChange={(e) => set('chat_default', e.target.value)} style={{ width: 110 }} /></label>
      </div>
      <p className="small muted">Each companion sets her own rate inside this range (the default is used until she does). The platform keeps COMMISSION_PERCENT of every minute, like bookings.</p>
      <Err>{act.error}</Err>
      {ok && <p className="ok small">Saved.</p>}
      <button disabled={act.busy}>Save</button>
    </form>
  )
}

// Every membership purchase, with Razorpay refunds.
export function MembershipOrders({ userId }) {
  const [f, setF] = useState({ status: '', days: '' })
  const [data, err, reload] = useLoad(() => post('/admin/membership-orders/search', { status: f.status, days: Number(f.days) || 0, ...(userId ? { user_id: userId } : {}) }), [f.status, f.days, userId])
  const act = useAction()
  return (
    <div>
      {!userId && (
        <div className="card row">
          <label>Status<select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">All</option>{['created', 'paid', 'refunded'].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Made in<select value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })}><option value="">All time</option><option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></select></label>
        </div>
      )}
      <Err>{err || act.error}</Err>
      {!data ? <Loading /> : (
        <>
          {!userId && <div className="grid"><Stat label="Orders" value={data.total} /><Stat label="Received" value={rupees(data.received_paise) || '₹0'} /><Stat label="Refunded" value={rupees(data.refunded_paise) || '₹0'} /></div>}
          {!data.orders.length ? <p className="muted">No membership payments.</p> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="admin-table">
                <thead><tr><th>Date</th><th>Buyer</th><th>Plan</th><th>Amount</th><th>Billing</th><th>Paid via</th><th>Status</th><th /></tr></thead>
                <tbody>{data.orders.map((o) => (
                  <tr key={o.order_id}>
                    <td className="small">{when(o.created_at)}</td>
                    <td>{o.billing_name}<br /><span className="small muted">{o.email}</span></td>
                    <td>{o.plan_name}</td><td><b>{rupees(o.amount_paise)}</b></td>
                    <td className="small">{[o.district, o.state, o.pincode].filter(Boolean).join(', ')}{o.gstin && <><br />GSTIN {o.gstin}</>}</td>
                    <td className="small">{o.provider === 'test_card' ? `Test card •••• ${o.card_last4}` : o.provider === 'test' ? 'Test (no payment)' : o.provider}{o.mode === 'test' && o.provider === 'razorpay' ? ' (test)' : ''}<br /><span className="muted">{o.provider_payment_id}</span></td>
                    <td>{o.status}</td>
                    <td>{o.status === 'paid' && <button className="small ghost" disabled={act.busy} onClick={() => window.confirm(`Refund ${rupees(o.amount_paise)} to ${o.billing_name}${o.provider === 'razorpay' ? ' through Razorpay' : ''} and end their plan?`) && act.run(async () => { await post(`/admin/membership-orders/${o.order_id}/refund`, { end_membership: true }); reload() })}>Refund</button>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export const adminGroups = {
  people: [
    ['kyc', 'Companion approvals', Kyc, '/admin/companions?status=pending'],
    ['care', 'Care services', CareApprovals, '/admin/service-approvals'],
  ],
  money: [
    ['bookings', 'All bookings', AllBookings],
    ['allpayments', 'Booking payments', AllPayments],
    ...(site.membership ? [['memberships', 'Membership payments', MembershipOrders]] : []),   // plans are off (pay per booking)
    ['wallets', 'Wallets', Wallets],
    ['payouts', 'Payouts to companions', Payouts, '/admin/payouts?status=held'],
    ['refunds', 'Refunds', Refunds, '/admin/refunds?status=pending'],
    ['disputes', 'Disputes', Disputes, '/admin/disputes'],
  ],
  settings: [
    ...(site.membership ? [['plans', 'Membership plans', Plans]] : []),
    ['paysettings', 'Payments & Razorpay', PaymentSettings],
    ['ai', 'AI Saathi', AdminAi],
  ],
}

// Everyone's wallet: balance, held money, the full log; adjust it, or record a payout of a companion's chat earnings.
function Wallets() {
  const [only, setOnly] = useState('')
  const [rows, err, reload] = useLoad(() => get(`/admin/wallets${only ? `?only=${only}` : ''}`), [only])
  const [open, setOpen] = useState(null)
  return (
    <div>
      <p className="muted small">Every rupee in and out: plans, recharges, chat minutes, booking holds and payments, refunds, payouts and admin changes. Click a row for the full log.</p>
      <div className="row" style={{ marginBottom: '1rem' }}>
        <select value={only} onChange={(e) => setOnly(e.target.value)}><option value="">Everyone</option><option value="seeker">People who book</option><option value="companion">Companions (earnings)</option></select>
      </div>
      <Err>{err}</Err>
      {!rows ? <Loading /> : !rows.length ? <p className="muted">No wallets yet.</p> : (
        <table className="admin-table">
          <thead><tr><th>Person</th><th>Role</th><th>Balance</th><th>Held</th><th>Available</th><th>Updated</th></tr></thead>
          <tbody>{rows.map((w) => (
            <tr key={w.user_id} onClick={() => setOpen(w)} style={{ cursor: 'pointer' }}>
              <td>{w.email}{w.is_fake && <span className="tag">Test</span>}</td><td>{w.role}</td>
              <td><b>{rupees(w.balance_paise) || '₹0'}</b></td><td>{rupees(w.held_paise) || '-'}</td><td>{rupees(w.available_paise) || '₹0'}</td>
              <td className="small">{when(w.updated_at)}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {open && <WalletPanel w={open} onClose={() => { setOpen(null); reload() }} />}
    </div>
  )
}

function WalletPanel({ w, onClose }) {
  const [data, err, reload] = useLoad(() => get(`/admin/wallets/${w.user_id}`), [w.user_id])
  const [adj, setAdj] = useState({ rupees: '', note: '' })
  const [pay, setPay] = useState({ rupees: '' })
  const act = useAction()
  return (
    <Modal title={`Wallet · ${w.email}`} onClose={onClose}>
      <Err>{err || act.error}</Err>
      {!data ? <Loading /> : (
        <div className="stack">
          <p><b>{rupees(data.available_paise) || '₹0'}</b> available{data.held_paise ? ` · ${rupees(data.held_paise)} held` : ''}</p>
          <form className="row" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await post(`/admin/wallets/${w.user_id}/adjust`, { amount_paise: Math.round(Number(adj.rupees) * 100), note: adj.note }); setAdj({ rupees: '', note: '' }); reload() }) }}>
            <label>Add / take (₹)<input type="number" required value={adj.rupees} onChange={(e) => setAdj({ ...adj, rupees: e.target.value })} placeholder="e.g. 200 or -200" style={{ width: 130 }} /></label>
            <label style={{ flex: 1 }}>Reason<input required minLength={3} value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} placeholder="e.g. goodwill for a failed chat" /></label>
            <button disabled={act.busy}>Save</button>
          </form>
          {w.role === 'companion' && (
            <form className="row" onSubmit={(e) => { e.preventDefault(); if (window.confirm(`Send ${rupees(Math.round(Number(pay.rupees) * 100))} to her bank account through Razorpay?`)) act.run(async () => { await post(`/admin/wallets/${w.user_id}/payout`, { amount_paise: Math.round(Number(pay.rupees) * 100) }); setPay({ rupees: '' }); reload() }) }}>
              <label>Send chat earnings to her bank (₹)<input type="number" min={1} required value={pay.rupees} onChange={(e) => setPay({ rupees: e.target.value })} style={{ width: 150 }} /></label>
              <button disabled={act.busy}>Send via Razorpay</button>
            </form>
          )}
          <Ledger rows={data.ledger} />
        </div>
      )}
    </Modal>
  )
}
