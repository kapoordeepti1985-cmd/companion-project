import LangPicker from './i18n/LangPicker.jsx'
import SupportButton from './SupportButton.jsx'
import TextSize from './TextSize.jsx'
import { BrandLogo } from './site/Logo.jsx'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NavLink, Link, useLocation } from 'react-router-dom'
import { get, post } from './api.js'
import { useAuth } from './auth.jsx'
import * as ws from './ws.js'

// Top bar with the app's links, a bell for new replies and updates, and sign out.
// side: [address, label, icon] of a menu on the left instead of the links at the top; on a phone its first five are a bar
// at the bottom of the screen.
// counts: a number next to a link, like { '/': 2 }
export default function Shell({ title, links = [], counts, side, sideOut, extra, children }) {
  const { user, logout } = useAuth()
  const { pathname } = useLocation()
  const [chats, setChats] = useState([])
  const [notes, setNotes] = useState([])
  const [open, setOpen] = useState(false)
  const [toast, setToast] = useState(null)
  const box = useRef(null)
  const panel = useRef(null)
  const load = useCallback(() => {
    get('/conversations').then(setChats).catch(() => {})
    get('/notifications').then(setNotes).catch(() => {})
  }, [])
  useEffect(() => {
    load()
    const t = setInterval(load, 30000)   // in case the live connection drops
    const off = ws.subscribe((ev) => {
      if (ev.type === 'message' || ev.type === 'conversation.closed') load()
      if (ev.type === 'notify') { load(); setToast(notifyText(ev)); setTimeout(() => setToast(null), 5000) }
    })
    return () => { clearInterval(t); off() }
  }, [load])
  useEffect(() => { setOpen(false); const t = setTimeout(load, 800); return () => clearTimeout(t) }, [pathname, load])
  useEffect(() => {
    if (!open) return undefined
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  // The panel ends at the bell's right edge. On a phone the bell is further left than the panel is wide: move it into view.
  useLayoutEffect(() => {
    if (!open) return undefined
    const keepInView = () => {
      const el = panel.current
      el.style.right = '0px'
      const out = 12 - el.getBoundingClientRect().left
      if (out > 0) el.style.right = `${-out}px`
    }
    keepInView()
    window.addEventListener('resize', keepInView)
    return () => window.removeEventListener('resize', keepInView)
  }, [open])
  const unreadChats = chats.filter((c) => c.unread_count > 0)
  const unreadMsgs = unreadChats.reduce((n, c) => n + c.unread_count, 0)
  const newNotes = notes.filter((n) => !n.read)
  const count = unreadMsgs + newNotes.length
  const toggle = () => {
    const next = !open
    setOpen(next)
    if (next && newNotes.length) post('/notifications/read').then(() => setTimeout(load, 300)).catch(() => {})
  }
  const all = user?.admin ? [...links, ['/admin', 'Admin']] : links
  return (
    <div className={side ? 'shell with-side' : 'shell'}>
      <header className="top">
        <Link to="/" className="brand" aria-label={title}><BrandLogo brand={title} size={28} /></Link>
        {!side && <nav>
          {all.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === '/'}>
              {label}{to === '/chats' && unreadMsgs > 0 && <span className="badge">{unreadMsgs}</span>}
              {counts?.[to] > 0 && <span className="badge" role="img" title="Waiting for your answer" aria-label={`${counts[to]} waiting for your answer`}>{counts[to]}</span>}
            </NavLink>
          ))}
        </nav>}
        {extra}
        <div className="bell-wrap" ref={box}>
          <button type="button" className={count ? 'bell has-new' : 'bell'} onClick={toggle}
            aria-label={count ? `${count} new notifications` : 'Notifications'} aria-expanded={open}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22Zm7-6V11a7 7 0 0 0-5.5-6.84V3.5a1.5 1.5 0 0 0-3 0v.66A7 7 0 0 0 5 11v5l-2 2v1h18v-1l-2-2Z" /></svg>
            {count > 0 && <span className="bell-count">{count > 99 ? '99+' : count}</span>}
          </button>
          {open && (
            <div className="bell-panel" ref={panel} role="dialog" aria-label="Notifications">
              <b className="bell-title">Notifications</b>
              {!unreadChats.length && !notes.length && <p className="muted small">Nothing new yet.</p>}
              {unreadChats.map((c) => (
                <Link key={c.conversation_id} to={`/chats/${c.conversation_id}`} className="bell-item new">
                  <span className="bell-ico" aria-hidden="true">💬</span>
                  <span><b>{c.other_name || 'Someone'}</b> replied{c.unread_count > 1 && ` (${c.unread_count} new)`}
                    <span className="muted small bell-preview" translate="no">{c.preview}</span></span>
                </Link>
              ))}
              {notes.slice(0, 15).map((n) => {
                const to = TO[n.payload?.to] ? TO[n.payload.to] : n.payload?.to === 'job' && n.payload.task_id ? `/my-jobs/${n.payload.task_id}` : n.payload?.task_id ? (TASK_HELPER.has(n.kind) ? `/my-jobs/${n.payload.task_id}` : `/my-tasks/${n.payload.task_id}`)
                  : n.kind === 'check_needed' ? { id: '/helper-profile#papers', face: '/profile', police: '/helper-profile' }[n.payload?.check] || null
                  : n.kind === 'helper_approved' || n.kind === 'helper_rejected' ? '/helper-profile' : n.kind === 'helper_area_open' ? '/'
                  : n.payload?.booking_id ? `/my-bookings/${n.payload.booking_id}` : n.kind === 'new_match' ? '/your-matches' : n.kind === 'new_like' ? '/liked-you' : ['photo_rejected', 'selfie_rejected'].includes(n.kind) ? '/profile' : n.kind === 'selfie_approved' ? '/'
                  : ['low_balance', 'chat_ended_balance', 'wallet_recharged', 'chat_ended_left'].includes(n.kind) ? '/wallet' : n.payload?.conversation_id ? `/chats/${n.payload.conversation_id}` : null
                const body = <><span className="bell-ico" aria-hidden="true">🔔</span><span>{noticeText(n.kind, n.payload)}<span className="muted small bell-preview">{ago(n.created_at)}</span></span></>
                return to
                  ? <Link key={n.notification_id} to={to} className={n.read ? 'bell-item' : 'bell-item new'}>{body}</Link>
                  : <div key={n.notification_id} className={n.read ? 'bell-item' : 'bell-item new'}>{body}</div>
              })}
            </div>
          )}
        </div>
        <LangPicker />
        <TextSize />
        <button className="ghost small top-out" onClick={logout}>Sign out</button>
      </header>
      {toast && <div className="card shell-toast" style={{ position: 'fixed', bottom: '1rem', right: '1rem', zIndex: 40, maxWidth: 320 }}>{toast}</div>}
      {side ? (
        <div className="side-body">
          <nav className="side" aria-label="My account">
            {side.map(([to, label, icon]) => (
              <NavLink key={to} to={to} end={to === '/'}>{icon}<span>{label}</span>{to === '/chats' && unreadMsgs > 0 && <span className="badge">{unreadMsgs}</span>}</NavLink>
            ))}
            <button type="button" onClick={logout}>{sideOut}<span>Sign out</span></button>
          </nav>
          <main className="side-main">{children}</main>
        </div>
      ) : children}
      <SupportButton brand={title} />
    </div>
  )
}

function ago(t) {
  if (!t) return ''
  const m = Math.round((Date.now() - new Date(t).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 1440) return `${Math.round(m / 60)} h ago`
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

// task notices that go to the helper (the others go to the customer)
const TASK_HELPER = new Set(['task_request', 'task_paid', 'task_disputed', 'task_cancelled_helper', 'task_code_wanted_helper'])

// notices that say where they open
const TO = { family: '/family', plans: '/regular-visits' }

const NOTIFY = {
  visit_sos: 'SOS was pressed during a visit. Call them now. In danger, call 112.',
  visit_concern: 'The helper noted something you should know. Please read the report.',
  family_visit_started: 'The helper arrived and started the visit.',
  family_visit_done: 'The visit is finished. Read the report.',
  plan_request: 'A customer would like you to come every week. Accept or decline.',
  plan_active: 'Your regular visits are confirmed.',
  plan_declined: "The helper can't take the regular visits. Please ask another helper.",
  plan_paused: 'The customer paused the regular visits.',
  plan_resumed: 'The regular visits start again.',
  plan_ended: 'The regular visits were ended.',
  plan_stopped: "Regular visits stopped: the helper can't take this service right now.",
  task_booked: 'Paid and booked. We hold the money while we find a helper.',
  task_requested: 'Paid, and request sent to your helper. We hold the money until the job is done.',
  task_request: 'A customer picked you for a task. Accept or decline it.',
  task_declined: "The helper you picked declined or didn't answer in time, so the full amount is back in your wallet.",
  task_assigned: 'Confirmed: a helper accepted your booking.',
  task_helper_left: "Your helper can't make it. Your task is open again for other helpers.",
  task_started: 'Your helper has started the task.',
  task_done: 'Your helper finished. If you are happy, give them the happy code on your booking.',
  task_happy_code_reset: 'Too many wrong happy codes were tried. Your booking has a new happy code.',
  task_code_wanted: 'Is the job done? Your helper still needs your happy code.',
  task_code_wanted_helper: 'Your pay for a job is still locked. Enter the customer\'s happy code.',
  task_completed: 'Task completed and paid. Please rate your helper.',
  task_cancelled: 'A task was cancelled. Any refund is back in your wallet.',
  task_expired: 'No helper accepted your booking in time, so the full amount is back in your wallet.',
  task_code_reset: 'Too many wrong start codes were tried. Your task has a new start code.',
  task_paid: 'A job is complete. Your share is unlocked in your wallet.',
  task_disputed: 'The customer reported a problem with a task. Our team will contact you.',
  task_cancelled_helper: 'A task you took was cancelled by the customer.',
  task_open: 'New request near you. The first helper to accept gets it.',
  task_late: "Has your helper arrived? They haven't started your booking yet.",
  task_late_helper: "A job's start time has passed and you haven't started it.",
  task_overdue: 'Is your booking finished? Your helper has not sent a report.',
  task_overdue_helper: 'Please finish your job in the app and write a short report.',
  task_no_show: "A customer told us you didn't come to a job.",
  area_open: 'We now work in your area. You can book a helper.',
  helper_approved: 'Your helper profile is approved.',
  helper_area_open: 'Customers near you can now book. New requests show in Tasks near me.',
  helper_rejected: "Your helper profile wasn't approved.",
  new_match: 'You have a new match.',
  new_like: 'Someone liked you.',
  photo_rejected: "One of your photos wasn't approved. Please choose another one.",
  selfie_approved: "You're verified. You can like people now.",
  selfie_rejected: "Your selfie wasn't approved. Please try again.",
  booking_completed: 'A booking is complete. Your payout is scheduled.',
  payout_sent: 'Razorpay is sending your payout to your bank account.',
  payout_failed: "Your payout couldn't be sent to your bank. Please check your bank details in your dashboard.",
  refund_sent: 'Your refund was sent.',
  companion_approved: 'Your companion profile is approved and now listed.',
  companion_rejected: "Your companion profile wasn't approved.",
  booking_requested: 'You have a new booking request.',
  booking_accepted: 'Your booking was accepted. Pay to confirm it.',
  booking_declined: 'A booking request was declined.',
  booking_cancelled: 'A booking was cancelled.',
  booking_paid: 'A booking is paid and confirmed.',
  payment_not_found: "We couldn't find your payment. Check the reference and try again.",
  booking_request_sent: 'Booking request sent. The amount is held in your wallet until the companion answers.',
  booking_expired: 'A booking request was not accepted within 24 hours and was turned down. The held money is back in your wallet.',
  booking_refunded: 'A booking was cancelled and the money is back in your wallet.',
  booking_expired_companion: 'A booking request expired because it was not answered within 24 hours.',
  low_balance: 'Your wallet is about to run out. Recharge to keep chatting.',
  chat_request: 'Someone wants to chat with you.',
  chat_declined: "The companion couldn't take your chat right now. Nothing was charged.",
  chat_missed: "The companion didn't answer your chat request. Nothing was charged.",
  chat_missed_companion: 'You missed a chat request.',
  chat_auto_offline: 'You were switched offline after missing 3 chat requests.',
  chat_ended_left: 'The companion left the chat. The running minute was refunded to your wallet.',
  chat_ended_balance: 'Your chat ended because the wallet ran out. Recharge to continue.',
  wallet_recharged: 'Your wallet was recharged.',
}
// bookings the customer pays for directly, after the job
const NOTIFY_DIRECT = {
  task_booked: "Booking placed. We're asking helpers near you. You pay when the service is complete.",
  task_requested: 'Request sent to your helper. You pay when the service is complete.',
  task_declined: "The helper you picked can't come. You can ask the other helpers near you; you haven't paid anything.",
  task_done: 'Your helper finished the job. Pay them, then give them the happy code on your booking.',
  task_code_wanted: 'Is the job done? Pay your helper and give them the happy code on your booking.',
  task_code_wanted_helper: "A job isn't complete yet. Collect your payment and enter the customer's happy code.",
  task_completed: 'Job completed. Please rate your helper.',
  task_cancelled: 'A booking was cancelled. There is nothing to pay.',
  task_expired: "No helper accepted your booking in time. You haven't paid anything.",
  task_paid: 'Job confirmed as done. The customer pays you directly.',
}
const NOTIFY_CHECK = {
  id: 'Please complete your ID check: add your ID and PAN.',
  face: 'Please complete your face check: take a selfie in your profile.',
  police: 'We do your police check for you. We sent you an email about it.',
}
const noticeText = (kind, payload) => (kind === 'check_needed' && NOTIFY_CHECK[payload?.check]) || (payload?.pay === 'direct' && NOTIFY_DIRECT[kind]) || NOTIFY[kind] || 'You have a new update.'
function notifyText(ev) {
  const who = ev.payload?.name
  if (who && ev.kind === 'chat_missed') return `${who} didn't answer your chat request. Nothing was charged.`
  if (who && ev.kind === 'chat_declined') return `${who} couldn't take your chat right now. Nothing was charged.`
  return noticeText(ev.kind, ev.payload)
}
