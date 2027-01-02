import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import { get } from '@shared/api.js'
import { AuthProvider, SignIn, useAuth } from '@shared/auth.jsx'
import { CallProvider, useCall } from '@shared/Call.jsx'
import Chats from '@shared/Chat.jsx'
import ProfileEditor from '@shared/Profile.jsx'
import AdminPage from '@shared/Admin.jsx'
import Shell from '@shared/Shell.jsx'
import { useLoad } from '@shared/ui.jsx'
import { HomePage, siteRoutes } from '@shared/site/pages.jsx'
import { site } from './site.js'
import Discover from './Discover.jsx'
import Likes from './Likes.jsx'
import Matches from './Matches.jsx'
import Settings from './Settings.jsx'
import './dating.css'

const ICONS = {
  discover: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm3.8 6.2-2.3 5.3-5.3 2.3 2.3-5.3Z',
  likes: 'M12 21S3 15.4 3 9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6.4-9 12-9 12Z',
  matches: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7.5 0a3 3 0 1 0 0-6v6ZM2 20c0-4 3-7 7-7s7 3 7 7Zm16 0c0-2.600-.9-4.700-2.400-6.300 3.700-.3 6.400 2.300 6.400 6.300Z',
  chats: 'M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
  profile: 'M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm-9 10c0-5 4-8 9-8s9 3 9 8Z',
  settings: 'M4 6h9v2H4Zm13 0h3v2h-3ZM14 4h2v6h-2ZM4 15h3v2H4Zm7 0h9v2h-9ZM8 13h2v6H8Z',
}
const icon = (k) => <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={ICONS[k]} /></svg>
const MENU = [['/', 'Discover', icon('discover')], ['/liked-you', 'Likes', icon('likes')], ['/your-matches', 'Matches', icon('matches')],
  ['/chats', 'Chats', icon('chats')], ['/profile', 'Profile', icon('profile')], ['/settings', 'Settings', icon('settings')]]

export default function App() {
  return <AuthProvider><BrowserRouter><Site /></BrowserRouter></AuthProvider>
}

// Public website pages work signed in or out; everything else is the app.
function Site() {
  return (
    <Routes>
      {siteRoutes(site)}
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
        <Route path="/signin" element={<SignIn title={site.brand} tagline="Meet people near you who like what you like." />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    )
  }
  return (
    <CallProvider>
      <Shell title={site.brand} side={user.admin ? [...MENU, ['/admin', 'Admin', icon('settings')]] : MENU}>
        <Routes>
          <Route path="/" element={<Discover />} />
          <Route path="/liked-you" element={<Likes />} />
          <Route path="/your-matches" element={<Matches />} />
          <Route path="/chats" element={<DatingChats />} />
          <Route path="/chats/:id" element={<DatingChats />} />
          <Route path="/profile" element={<><p className="phone-only"><Link to="/settings">Settings: who you see, blocked people, your account</Link></p><ProfileEditor /></>} />
          <Route path="/settings" element={<Settings />} />
          {user.admin && <Route path="/admin" element={<AdminPage />} />}
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </Shell>
    </CallProvider>
  )
}

// The video call button shows once both people have turned calls on (Matches page).
function DatingChats() {
  const { start } = useCall()
  const [matches] = useLoad(() => get('/matches').catch(() => []))
  return (
    <Chats emptyText="Match with someone to start chatting." headerExtra={(conv) => {
      const m = (matches || []).find((x) => x.match_id === conv.ref_id)
      if (!m) return null
      return m.video.can_call
        ? <button className="small" onClick={() => start({ conversationId: conv.conversation_id, matchId: conv.ref_id, name: conv.other_name })}>Video call</button>
        : <Link className="small" to="/your-matches">Turn on video calls</Link>
    }} />
  )
}
