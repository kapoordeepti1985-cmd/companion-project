export const TZ = 'Asia/Kolkata'

export function rupees(paise) {
  if (paise === null || paise === undefined) return ''
  return '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })
}

// '+919876543210' → '98765 43210'; numbers from other countries keep their code
export function phoneText(p) {
  const m = /^\+91(\d{5})(\d{5})$/.exec(p || '')
  return m ? `${m[1]} ${m[2]}` : p || ''
}

// the same check as services/common/phones.py
export const phoneOk = (raw) => { const t = raw.replace(/[\s().-]/g, ''); return /^(?:\+?91|0)?[6-9]\d{9}$/.test(t) || /^(?:\+|00)(?!91)[1-9]\d{7,14}$/.test(t) }

export function when(iso, opts = {}) {
  if (!iso) return ''
  return new Date(iso).toLocaleString('en-IN', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short', ...opts })
}

export function timeOnly(iso) {
  return iso ? new Date(iso).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }) : ''
}

export function dayLabel(isoDay) {
  return new Date(isoDay + 'T00:00:00+05:30').toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' })
}

// How long a fixed-price service takes: 45 → 'about 45 min', 240 → 'up to 4 hours'
export function howLong(min) {
  if (!min) return ''
  return min >= 120 ? `up to ${+(min / 60).toFixed(1)} hours` : `about ${min} min`
}

// Today's date in India as YYYY-MM-DD, plus n days.
export function indiaDay(n = 0) {
  const d = new Date(Date.now() + n * 86400000)
  return d.toLocaleDateString('en-CA', { timeZone: TZ })
}

export function hhmmPlus(hhmm, hours) {
  const [h, m] = hhmm.split(':').map(Number)
  const t = h * 60 + m + hours * 60
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

export const statusText = {
  requested: 'Waiting for the companion',
  accepted: 'Accepted, waiting for payment',
  paid: 'Paid and confirmed',
  in_progress: 'In progress',
  completed: 'Completed',
  declined: 'Declined',
  expired: 'Expired',
  cancelled: 'Cancelled',
  no_show: 'No-show',
  disputed: 'Under review',
}
