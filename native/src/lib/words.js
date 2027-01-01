import { howLong, rupees, when } from '../../../web/shared/format.js'
export const STATUS = {
  open: ['Looking for a helper', 'sun'], assigned: ['Confirmed', ''], in_progress: ['In progress', ''], done: ['Finished: happy code needed', 'sun'],
  completed: ['Completed', 'ok'], cancelled: ['Cancelled', 'grey'], expired: ['No helper accepted', 'grey'], disputed: ['Problem reported', 'bad'],
}
export const howMuchTime = (t) => (t.hours ? ` · ${t.hours} h` : t.duration_minutes ? ` · ${howLong(t.duration_minutes)}` : '')
export const startsAt = (t) => `${when(t.starts_at)}${howMuchTime(t)}`
export const place = (t) => [t.area, t.city, t.pincode].filter(Boolean).join(', ')
export function timeLeft(iso) {
  const min = Math.max(1, Math.round((new Date(iso) - Date.now()) / 60000))
  return min < 60 ? `${min} min left` : `${Math.floor(min / 60)} h ${min % 60} min left`
}
export const day = (iso) => when(iso, { timeStyle: undefined })
export function ago(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : day(iso)
}
export { howLong, rupees, when }

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const LIVE = ['open', 'assigned', 'in_progress', 'done', 'disputed']
// what the customer sees; a helper they chose themselves is asked alone
export const bookingStatus = (t) => (t.chosen_name && t.status === 'open' ? ['Waiting for the helper', 'sun'] : t.chosen_name && t.status === 'expired' ? ['No answer in time', 'grey'] : STATUS[t.status] || [t.status, 'grey'])
export const helperNames = (t) => t.helpers.map((h) => h.name).join(', ') || (t.status === 'open' ? t.chosen_name : '') || ''
