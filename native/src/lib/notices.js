// What someone is told, and the screen it opens. The words are the website's (web/shared/Shell.jsx).
const TEXT = {
  visit_sos: 'SOS was pressed during a visit. Call them now. In danger, call 112.', plan_request: 'A customer would like you to come every week. Accept or decline.', plan_active: 'Your regular visits are confirmed.',
  plan_paused: 'The customer paused the regular visits.', plan_resumed: 'The regular visits start again.', plan_ended: 'The regular visits were ended.', plan_stopped: "Regular visits stopped: the helper can't take this service right now.",
  task_request: 'A customer picked you for a task. Accept or decline it.', task_open: 'New request near you. The first helper to accept gets it.', task_disputed: 'The customer reported a problem with a task. Our team will contact you.',
  task_cancelled_helper: 'A task you took was cancelled by the customer.', task_late_helper: "A job's start time has passed and you haven't started it.", task_overdue_helper: 'Please finish your job in the app and write a short report.',
  task_no_show: "A customer told us you didn't come to a job.", helper_approved: 'Your helper profile is approved.', helper_area_open: 'Customers near you can now book. New requests show in Tasks near me.',
  helper_rejected: "Your helper profile wasn't approved.", photo_rejected: "One of your photos wasn't approved. Please choose another one.", selfie_approved: 'Your selfie is checked.', selfie_rejected: "Your selfie wasn't approved. Please try again.",
  task_paid: 'A job is complete. Your share is unlocked in your wallet.', task_code_wanted_helper: "Your pay for a job is still locked. Enter the customer's happy code.",
  visit_concern: 'The helper noted something you should know. Please read the report.', family_visit_started: 'The helper arrived and started the visit.', family_visit_done: 'The visit is finished. Read the report.',
  plan_declined: "The helper can't take the regular visits. Please ask another helper.", task_booked: 'Paid and booked. We hold the money while we find a helper.', task_requested: 'Paid, and request sent to your helper. We hold the money until the job is done.',
  task_declined: "The helper you picked declined or didn't answer in time, so the full amount is back in your wallet.", task_assigned: 'Confirmed: a helper accepted your booking.', task_helper_left: "Your helper can't make it. Your task is open again for other helpers.",
  task_started: 'Your helper has started the task.', task_done: 'Your helper finished. If you are happy, give them the happy code on your booking.', task_happy_code_reset: 'Too many wrong happy codes were tried. Your booking has a new happy code.',
  task_code_wanted: 'Is the job done? Your helper still needs your happy code.', task_completed: 'Task completed and paid. Please rate your helper.', task_cancelled: 'A task was cancelled. Any refund is back in your wallet.',
  task_expired: 'No helper accepted your booking in time, so the full amount is back in your wallet.', task_code_reset: 'Too many wrong start codes were tried. Your task has a new start code.', task_late: "Has your helper arrived? They haven't started your booking yet.",
  task_overdue: 'Is your booking finished? Your helper has not sent a report.', area_open: 'We now work in your area. You can book a helper.', refund_sent: 'Your refund was sent.', wallet_recharged: 'Your wallet was recharged.',
  payout_sent: 'Razorpay is sending your payout to your bank account.',
}
const DIRECT = {
  task_booked: "Booking placed. We're asking helpers near you. You pay when the service is complete.", task_requested: 'Request sent to your helper. You pay when the service is complete.',
  task_declined: "The helper you picked can't come. You can ask the other helpers near you; you haven't paid anything.", task_done: 'Your helper finished the job. Pay them, then give them the happy code on your booking.',
  task_code_wanted: 'Is the job done? Pay your helper and give them the happy code on your booking.', task_completed: 'Job completed. Please rate your helper.', task_cancelled: 'A booking was cancelled. There is nothing to pay.',
  task_expired: "No helper accepted your booking in time. You haven't paid anything.",
  task_paid: 'Job confirmed as done. The customer pays you directly.', task_code_wanted_helper: "A job isn't complete yet. Collect your payment and enter the customer's happy code." }
export const noticeText = (n) => (n.payload?.pay === 'direct' && DIRECT[n.kind]) || TEXT[n.kind] || 'You have a new update.'
export function opens({ kind, payload: p = {} }, helper = true) {
  if (!helper) return p.to === 'plans' || kind.startsWith('plan_') ? '/regular-visits' : kind.startsWith('family_') ? '/family' : p.task_id ? `/booking/${p.task_id}` : p.conversation_id ? `/chat/${p.conversation_id}` : kind === 'area_open' ? '/book' : null
  if (p.to === 'plans' || kind.startsWith('plan_')) return '/regular-visits'
  if (kind === 'task_open' || kind === 'task_request' || kind === 'helper_area_open') return '/'
  if (p.task_id) return `/job/${p.task_id}`
  if (/^(photo|selfie)_/.test(kind)) return '/profile'
  if (kind.startsWith('payout_')) return '/wallet'
  if (kind.startsWith('helper_')) return '/services'
  return p.conversation_id ? `/chat/${p.conversation_id}` : null
}
