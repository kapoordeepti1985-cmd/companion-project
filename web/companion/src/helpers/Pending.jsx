// "Approval pending": shown on a helper's pages until our team has approved them.
import { Link } from 'react-router-dom'
import { get } from '@shared/api.js'
import { useLoad } from '@shared/ui.jsx'
import './kyc.css'

export function ApprovalPending() {
  return (
    <div className="card pending-box" role="status">
      <span aria-hidden="true">⏳</span>
      <div><b>Approval pending</b><p>Our team is checking your details and may call you. We'll tell you by email when you are approved.</p></div>
    </div>
  )
}

export function Unfinished() {
  return (
    <div className="card pending-box" role="status">
      <span aria-hidden="true">📝</span>
      <div><b>Your registration is not finished</b><p>Add what is still missing, so that our team can check and approve you.</p>
        <Link to="/helper-profile"><button type="button">Finish my registration</button></Link></div>
    </div>
  )
}

// for pages that don't know the helper's status
export function PendingNotice() {
  const [me] = useLoad(() => get('/helpers/me'))
  if (me?.registration_missing?.length) return <Unfinished />
  return me?.profile?.status === 'pending' ? <ApprovalPending /> : null
}
