// The "Thank you" pages: a helper after saving their profile (here), a customer after booking (BookingThanks in Customer.jsx).
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { get } from '@shared/api.js'
import { payOnline } from '@shared/brand.js'
import { useAuth } from '@shared/auth.jsx'
import { Err, Loading, useLoad } from '@shared/ui.jsx'

export const THANKS = '/helper-profile/thank-you'

export function Thanks({ title, children }) {
  return (
    <div className="card thanks-top" role="status">
      <span className="thanks-tick" aria-hidden="true">✓</span>
      <h1>{title}</h1>
      {children}
    </div>
  )
}

// We can approve a helper only with the selfie check, and the ID and PAN (with online payment on, also the bank account). So while
// something is missing the page says that too: otherwise they would wait for an email that can't come.
export function HelperThanks() {
  const { user } = useAuth()
  const [d, err] = useLoad(() => Promise.all([get('/helpers/me'), get('/helpers/me/kyc'), get('/verification/me').catch(() => null)]))
  useEffect(() => { window.scrollTo(0, 0) }, [])
  if (err) return <Err>{err}</Err>
  if (!d) return <Loading />
  const [me, kyc, selfie] = d
  const status = me.profile?.status
  const papers = kyc.required && kyc.missing.length > 0
  const face = !me.selfie_verified && selfie?.status !== 'pending'
  const waiting = status === 'pending'
  return (
    <div className="thanks stack">
      <Thanks title="Thank you!">
        {waiting ? <><p>Your details are saved and sent to our team.</p><p><b>⏳ Approval pending</b></p><p className="thanks-mail">Once you are approved, we will tell you by email at {user.email}.</p></>
          : <p>Your changes are saved.</p>}
        {!waiting && kyc.required && kyc.status === 'submitted' && !papers && <p>Our team is checking your details. We'll tell you by email.</p>}
      </Thanks>
      {waiting && (papers || face) && (
        <div className="card stack">
          <b>Before we can approve you, we still need:</b>
          {papers && <div className="thanks-todo"><span>{payOnline() ? '🪪 Your ID, PAN and bank account' : '🪪 Your ID and PAN'}</span><Link to="/helper-profile#papers"><button type="button">Add them now</button></Link></div>}
          {face && <div className="thanks-todo"><span>🤳 Your selfie check</span><Link to="/profile"><button type="button">Take the selfie</button></Link></div>}
        </div>
      )}
      <div className="row"><Link to="/helper-profile"><button type="button" className="ghost">Open my helper profile</button></Link></div>
    </div>
  )
}
