import Saved from './Saved.jsx'
import { brandSettings } from '@shared/brand.js'
import { useEffect } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AfterSignIn, AuthProvider, SignIn, useAuth } from '@shared/auth.jsx'
import Chats from '@shared/Chat.jsx'
import ProfileEditor from '@shared/Profile.jsx'
import AdminPage from '@shared/Admin.jsx'
import Shell from '@shared/Shell.jsx'
import { HomePage, siteRoutes } from '@shared/site/pages.jsx'
import { site } from './site.js'
import Explore from './Explore.jsx'
import CompanionDetail from './CompanionDetail.jsx'
import Bookings, { BookingDetail } from './Bookings.jsx'
import Dashboard from './Dashboard.jsx'
import Membership from './Membership.jsx'
import Transactions from './Transactions.jsx'
import Wallet from './Wallet.jsx'
import PaidChatBar from './PaidChat.jsx'
import { ChatRequests, OnlineSwitch } from './Online.jsx'
import { adminGroups, UserActivity } from './AdminTabs.jsx'
import { AiChat, AiHome, AiList } from './AiSaathi.jsx'
import SiteLayout from '@shared/site/Layout.jsx'
import { get, post } from '@shared/api.js'
import { Err, useAction, useLoad } from '@shared/ui.jsx'

export default function App() {
  return <AuthProvider><BrowserRouter><Site /></BrowserRouter></AuthProvider>
}

// Public website pages work signed in or out; everything else is the app.
function Site() {
  useEffect(() => {
    try {
      if (sessionStorage.getItem('saathi.visited')) return
      sessionStorage.setItem('saathi.visited', '1')
    } catch { /* ignore */ }
    const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch { return '' } })()
    const scr = typeof window !== 'undefined' && window.screen ? `${window.screen.width}x${window.screen.height}` : ''
    const vp = typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : ''
    post('/site/visit', {
      app: 'companion',
      path: window.location.pathname,
      referrer: document.referrer || '',
      timezone: tz,
      language: navigator.language || '',
      screen: scr,
      viewport: vp,
    }).catch(() => {})
  }, [])
  return (
    <Routes>
      {siteRoutes(site)}
      <Route path="/saathi-chat" element={<SiteLayout site={site}><AiList site={site} /></SiteLayout>} />
      <Route path="*" element={<Gate />} />
    </Routes>
  )
}

function Gate() {
  const { user } = useAuth()
  if (!user) {
    return (
      <Routes>
        <Route path="/" element={<HomePage site={site} />} />
        <Route path="/saathi-chat/:id" element={<AiSignIn />} />
        <Route path="/signin" element={<SignIn title={site.brand} tagline="Book a verified companion for coffee, a walk, an event or a city tour. Platonic company only, always in public."
      roles={[['seeker', 'Book companions'], ['companion', 'Earn as a companion']]} />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    )
  }
  const isCompanion = user.role === 'companion'
  const links = isCompanion
    ? [['/', 'Dashboard'], ['/my-bookings', 'Bookings'], ['/chats', 'Chats'], ['/wallet', 'Earnings'], ['/profile', 'Profile']]
    : [['/', 'Explore'], ['/saved', 'Saved'], ['/my-bookings', 'My bookings'], ['/chats', 'Chats'], ['/wallet', 'Wallet'], ['/profile', 'Profile']]
  return (
    <Shell title={site.brand} links={links} extra={<><OnlineSwitch />{isCompanion && <ChatRequests />}</>}>
      <Routes>
        <Route path="/" element={isCompanion ? <Dashboard /> : <Explore />} />
        <Route path="/c/:id" element={<CompanionDetail />} />
        <Route path="/my-bookings" element={<Bookings />} />
        <Route path="/my-bookings/:id" element={<BookingDetail />} />
        <Route path="/chats" element={<BookingChats />} />
        <Route path="/chats/:id" element={<BookingChats />} />
        <Route path="/profile" element={<ProfileEditor />} />
        <Route path="/ai-chats" element={<AiHome />} />
        <Route path="/transactions" element={<Transactions />} />
        <Route path="/wallet" element={<Wallet />} />
        {!isCompanion && <Route path="/saved" element={<Saved />} />}
        <Route path="/saathi-chat/:id" element={<AiChat />} />
        <Route path="/signin" element={<AfterSignIn />} />
        {!isCompanion && site.membership && <Route path="/membership" element={<Membership />} />}
        {user.admin && <Route path="/admin" element={<AdminPage groups={adminGroups} UserExtra={UserActivity} />} />}
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </Shell>
  )
}

// opening an AI chat while signed out: sign in, then come back to it
function AiSignIn() {
  const { pathname } = useLocation()
  return <Navigate to={`/signin?role=seeker&next=${encodeURIComponent(pathname)}`} replace />
}

function BookingChats() {
  return (
    <Chats Paywall={PaidChatBar} emptyText="Message a companion or send a booking request to start a chat."
      headerExtra={(conv) => <>
        {conv.booking_id && <Link to={`/my-bookings/${conv.booking_id}`}><button className="ghost small">Booking</button></Link>}
        {conv.other_user_id && <ProfileAiButton userId={conv.other_user_id} name={conv.other_name} />}
      </>} />
  )
}

function ProfileAiButton({ userId, name }) {
  const nav = useNavigate()
  const [profile] = useLoad(() => get(`/profiles/${userId}`), [userId])
  const act = useAction()
  if (!profile || brandSettings().hide_ai_chat) return null   // Admin → AI: "Hide AI chat"
  const enabled = !!profile.ai_simulation_enabled
  return <>
    <button className="ghost small" disabled={!enabled || act.busy} title={enabled ? '' : 'The profile owner has not enabled an AI simulation'} onClick={() => act.run(async () => {
      await post(`/ai/profile-simulations/${userId}`)
      nav(`/saathi-chat/${userId}`)
    })}>{act.busy ? 'Opening AI…' : enabled ? `AI simulation of ${name}` : 'AI simulation unavailable'}</button>
    <Err>{act.error}</Err>
  </>
}
