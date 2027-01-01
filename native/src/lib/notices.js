// What a helper is told, and the screen it opens. The words are the website's (web/shared/Shell.jsx).
const TEXT = {
  visit_sos: 'SOS was pressed during a visit. Call them now. In danger, call 112.', plan_request: 'A customer would like you to come every week. Accept or decline.', plan_active: 'Your regular visits are confirmed.',
  plan_paused: 'The customer paused the regular visits.', plan_resumed: 'The regular visits start again.', plan_ended: 'The regular visits were ended.', plan_stopped: "Regular visits stopped: the helper can't take this service right now.",
  task_request: 'A customer picked you for a task. Accept or decline it.', task_open: 'New request near you. The first helper to accept gets it.', task_disputed: 'The customer reported a problem with a task. Our team will contact you.',
  task_cancelled_helper: 'A task you took was cancelled by the customer.', task_late_helper: "A job's start time has passed and you haven't started it.", task_overdue_helper: 'Please finish your job in the app and write a short report.',
  task_no_show: "A customer told us you didn't come to a job.", helper_approved: 'Your helper profile is approved.', helper_area_open: 'Customers near you can now book. New requests show in Tasks near me.',
  helper_rejected: "Your helper profile wasn't approved.", photo_rejected: "One of your photos wasn't approved. Please choose another one.", selfie_approved: 'Your selfie is checked.', selfie_rejected: "Your selfie wasn't approved. Please try again.",
  task_paid: 'A job is complete. Your share is unlocked in your wallet.', task_code_wanted_helper: "Your pay for a job is still locked. Enter the customer's happy code.",
  payout_sent: 'Razorpay is sending your payout to your bank account.',
}
const DIRECT = { task_paid: 'Job confirmed as done. The customer pays you directly.', task_code_wanted_helper: "A job isn't complete yet. Collect your payment and enter the customer's happy code." }
export const noticeText = (n) => (n.payload?.pay === 'direct' && DIRECT[n.kind]) || TEXT[n.kind] || 'You have a new update.'
export function opens({ kind, payload: p = {} }) {
  if (p.to === 'plans' || kind.startsWith('plan_')) return '/regular-visits'
  if (kind === 'task_open' || kind === 'task_request' || kind === 'helper_area_open') return '/'
  if (p.task_id) return `/job/${p.task_id}`
  if (/^(photo|selfie)_/.test(kind)) return '/profile'
  if (kind.startsWith('payout_')) return '/wallet'
  if (kind.startsWith('helper_')) return '/services'
  return p.conversation_id ? `/chat/${p.conversation_id}` : null
}
