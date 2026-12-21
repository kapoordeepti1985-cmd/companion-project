import { BrandLogo } from './site/Logo.jsx'
import { useEffect, useState } from 'react'
import { NavLink, Link } from 'react-router-dom'
import { get } from './api.js'
import { useAuth } from './auth.jsx'
import * as ws from './ws.js'

// Top bar with the app's links, an unread chat count and sign out.
export default function Shell({ title, links, children }) {
  const { user, logout } = useAuth()
  const [unread, setUnread] = useState(0)
  const [toast, setToast] = useState(null)
  useEffect(() => {
    const load = () => get('/conversations').then((l) => setUnread(l.reduce((n, c) => n + (c.unread_count || 0), 0))).catch(() => {})
    load()
    return ws.subscribe((ev) => {
      if (ev.type === 'message') load()
      if (ev.type === 'notify') { setToast(notifyText(ev)); setTimeout(() => setToast(null), 5000) }
    })
  }, [])
  const all = user?.admin ? [...links, ['/admin', 'Admin']] : links
  return (
    <div className="shell">
      <header className="top">
        <Link to="/" className="brand" aria-label={title}><BrandLogo brand={title} size={28} /></Link>
        <nav>
          {all.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === '/'}>
              {label}{to === '/chats' && unread > 0 && <span className="badge">{unread}</span>}
            </NavLink>
          ))}
        </nav>
        <button className="ghost small" onClick={logout}>Sign out</button>
      </header>
      {toast && <div className="card" style={{ position: 'fixed', bottom: '1rem', right: '1rem', zIndex: 40, maxWidth: 320 }}>{toast}</div>}
      {children}
    </div>
  )
}

const NOTIFY = {
  new_match: 'You have a new match.',
  new_like: 'Someone liked you.',
  booking_completed: 'A booking is complete. Your payout is scheduled.',
  payout_sent: 'Your payout was sent to your UPI ID.',
  refund_sent: 'Your refund was sent.',
  companion_approved: 'Your companion profile is approved and now listed.',
  companion_rejected: "Your companion profile wasn't approved.",
  booking_requested: 'You have a new booking request.',
  booking_accepted: 'Your booking was accepted. Pay to confirm it.',
  booking_declined: 'A booking request was declined.',
  booking_cancelled: 'A booking was cancelled.',
  booking_paid: 'A booking is paid and confirmed.',
  payment_not_found: "We couldn't find your payment. Check the reference and try again.",
}
function notifyText(ev) { return NOTIFY[ev.kind] || 'You have a new update.' }
