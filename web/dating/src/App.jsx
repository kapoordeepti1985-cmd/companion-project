import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, SignIn, useAuth } from '@shared/auth.jsx'
import { CallProvider, useCall } from '@shared/Call.jsx'
import Chats from '@shared/Chat.jsx'
import ProfileEditor from '@shared/Profile.jsx'
import AdminPage from '@shared/Admin.jsx'
import Shell from '@shared/Shell.jsx'
import { HomePage, siteRoutes } from '@shared/site/pages.jsx'
import { site } from './site.js'
import Discover from './Discover.jsx'
import Likes from './Likes.jsx'
import Matches from './Matches.jsx'
import Settings from './Settings.jsx'
import { AiChat } from '../../companion/src/AiSaathi.jsx'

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
        <Route path="/signin" element={<SignIn title="Spark" tagline="Meet people near you who like what you like." />} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    )
  }
  return (
    <CallProvider>
      <Shell title="Spark" links={[['/', 'Discover'], ['/liked-you', 'Likes'], ['/your-matches', 'Matches'], ['/chats', 'Chats'], ['/profile', 'Profile'], ['/settings', 'Settings']]}>
        <Routes>
          <Route path="/" element={<Discover />} />
          <Route path="/liked-you" element={<Likes />} />
          <Route path="/your-matches" element={<Matches />} />
          <Route path="/chats" element={<DatingChats />} />
          <Route path="/chats/:id" element={<DatingChats />} />
          <Route path="/profile" element={<ProfileEditor />} />
          <Route path="/ai-saathi/:id" element={<AiChat />} />
          <Route path="/settings" element={<Settings />} />
          {user.admin && <Route path="/admin" element={<AdminPage />} />}
            <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </Shell>
    </CallProvider>
  )
}

// A video call button shows once both people have turned calls on (Matches page).
function DatingChats() {
  const { start } = useCall()
  return (
    <Chats emptyText="Match with someone to start chatting."
      headerExtra={(conv) => conv.kind === 'match' && <CallButton conv={conv} start={start} />} />
  )
}

function CallButton({ conv, start }) {
  return (
    <button className="small" title="Works when you've both turned on video calls for this match"
      onClick={() => start({ conversationId: conv.conversation_id, matchId: conv.ref_id, name: conv.other_name })}>
      Video call
    </button>
  )
}
