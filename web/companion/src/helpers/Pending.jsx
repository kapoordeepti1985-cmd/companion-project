// "Approval pending": shown on a helper's pages until our team has approved them.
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

// for pages that don't know the helper's status
export function PendingNotice() {
  const [me] = useLoad(() => get('/helpers/me'))
  return me?.profile?.status === 'pending' ? <ApprovalPending /> : null
}
