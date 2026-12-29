// The buttons at the bottom of the Android and iPhone app. Not shown on the website.
import { NavLink } from 'react-router-dom'
import { useAuth } from '@shared/auth.jsx'
import { inApp } from '@shared/native.js'
import { Icon } from './icons.jsx'

const TABS = {
  visitor: [['/', 'Home', 'house'], ['/our-services', 'Services', 'blocks'], ['/book', 'Book', 'calendar-days'], ['/signin', 'Sign in', 'user-check']],
  seeker: [['/', 'Home', 'house'], ['/book', 'Book', 'calendar-days'], ['/my-tasks', 'Bookings', 'package-open'], ['/chats', 'Chats', 'message'], ['/profile', 'Profile', 'user-check']],
  companion: [['/', 'Jobs', 'house'], ['/my-jobs', 'My jobs', 'calendar-days'], ['/chats', 'Chats', 'message'], ['/profile', 'Profile', 'user-check']],
}

export default function AppTabs() {
  const { user } = useAuth()
  if (!inApp()) return null
  return (
    <nav className="app-tabs" aria-label="Main">
      {TABS[user ? (user.role === 'companion' ? 'companion' : 'seeker') : 'visitor'].map(([to, label, icon]) => (
        <NavLink key={to} to={to} end={to === '/'}><Icon name={icon} />{label}</NavLink>
      ))}
    </nav>
  )
}
