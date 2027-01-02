// The "Thank you" pages: a helper after saving their profile (here), a customer after booking (BookingThanks in Customer.jsx).
import { useEffect } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { get } from '@shared/api.js'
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

// A new helper comes here only when the registration is complete: services, ID and PAN, selfie (Registration.jsx).
export function HelperThanks() {
  const { user } = useAuth()
  const [d, err] = useLoad(() => Promise.all([get('/helpers/me'), get('/helpers/me/kyc')]))
  useEffect(() => { window.scrollTo(0, 0) }, [])
  if (err) return <Err>{err}</Err>
  if (!d) return <Loading />
  const [me, kyc] = d
  if (me.registration_missing?.length) return <Navigate to="/helper-profile" replace />
  const waiting = me.profile.status === 'pending'
  return (
    <div className="thanks stack">
      <Thanks title="Thank you!">
        {waiting ? <><p>Your details are saved and sent to our team.</p><p><b>⏳ Approval pending</b></p><p className="thanks-mail">Once you are approved, we will tell you by email at {user.email}.</p></>
          : <p>Your changes are saved.</p>}
        {!waiting && kyc.required && kyc.status === 'submitted' && !kyc.missing.length && <p>Our team is checking your details. We'll tell you by email.</p>}
      </Thanks>
      <div className="row"><Link to="/helper-profile"><button type="button" className="ghost">Open my helper profile</button></Link></div>
    </div>
  )
}
