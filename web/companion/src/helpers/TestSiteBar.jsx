// The notice at the top of a test website (Admin → Websites → "Test website"): nothing here is real, and how to try it.
import { useEffect, useState } from 'react'
import { useAuth } from '@shared/auth.jsx'
import './helpers.css'

export function TestSiteBar() {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  useEffect(() => {   // search engines must not list it
    const m = document.createElement('meta')
    m.name = 'robots'; m.content = 'noindex, nofollow'
    document.head.appendChild(m)
    return () => m.remove()
  }, [])
  return (
    <div className="test-bar" role="note">
      <span>🧪 <b>Test website.</b> No real money. Pay with card <b>4242 4242 4242 4242</b>, expiry <b>12/30</b>, CVV <b>123</b>.</span>
      {user && <span>You are the <b>{user.role === 'companion' ? 'helper' : 'customer'}</b>.</span>}
      <button type="button" className="ghost small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide the steps' : 'How to test'}</button>
      {open && (
        <ol>
          <li><b>Customer:</b> book a service, sign in with your own email, and pay with the card above.</li>
          <li><b>Helper:</b> open this website in a private (incognito) window. Sign in with your email with <b>+helper</b> before the @, like name+helper@gmail.com. The code comes to your own mailbox.</li>
          <li><b>Helper:</b> accept the job. The wallet shows the money as locked. Type the start code from the customer's booking.</li>
          <li><b>Helper:</b> mark the job finished. The customer gets the happy code by email and on the booking.</li>
          <li><b>Helper:</b> type the happy code. The money is now unlocked and can be withdrawn (pretend).</li>
        </ol>
      )}
    </div>
  )
}
