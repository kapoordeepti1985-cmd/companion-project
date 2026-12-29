// The buttons at the bottom of the Android and iPhone app, and of the website when it was added to a phone's home screen.
// Not shown in a browser.
import { NavLink } from 'react-router-dom'
import { useAuth } from '@shared/auth.jsx'
import { hiring } from '@shared/brand.js'
import { likeApp } from '@shared/native.js'
import { Icon } from './icons.jsx'

// seeker: the same five as the account menu (customerLinks in App.jsx); where that menu shows, app.css hides these
const TABS = {
  visitor: [['/', 'Home', 'house'], ['/our-services', 'Services', 'blocks'], ['/book', 'Book', 'calendar-days'], ['/signin', 'Sign in', 'user']],
  seeker: [['/', 'Dashboard', 'house'], ['/my-tasks', 'My bookings', 'calendar-days'], ['/payments', 'Payments', 'receipt-indian-rupee'], ['/ratings', 'Ratings', 'star'], ['/profile', 'My profile', 'user']],
  companion: [['/', 'Jobs', 'house'], ['/my-jobs', 'My jobs', 'calendar-days'], ['/ratings', 'Ratings', 'star'], ['/chats', 'Chats', 'message-circle'], ['/profile', 'Profile', 'user']],
}

// while we are only hiring helpers (Admin → Helpers by area)
const HIRING_TABS = {
  visitor: [['/', 'Home', 'house'], ['/our-services', 'Work', 'blocks'], ['/become-a-helper', 'Join', 'briefcase'], ['/contact', 'Contact', 'headset'], ['/signin', 'Sign in', 'user']],
  seeker: [['/', 'Dashboard', 'house'], ['/helper-profile', 'Work with us', 'briefcase'], ['/my-tasks', 'My bookings', 'calendar-days'], ['/contact', 'Contact', 'headset'], ['/profile', 'My profile', 'user']],
}

export default function AppTabs() {
  const { user } = useAuth()
  if (!likeApp()) return null
  const who = user ? (user.role === 'companion' ? 'companion' : 'seeker') : 'visitor'
  return (
    <nav className="app-tabs" aria-label="Main">
      {((hiring() && HIRING_TABS[who]) || TABS[who]).map(([to, label, icon]) => (
        <NavLink key={to} to={to} end={to === '/'}><Icon name={icon} />{label}</NavLink>
      ))}
    </nav>
  )
}
