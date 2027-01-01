// The rules of the booking form, the same as on the website (web/companion/src/helpers/BookForm.jsx), and what was typed so
// far: it stays while they look at another page or sign in.
import { dayLabel, indiaDay } from '../../../web/shared/format.js'
import ALSO from './also.json' with { type: 'json' }   // other words people type for a service

const START_TIMES = []
for (let h = 6; h <= 21; h++) for (const m of ['00', '30']) START_TIMES.push(`${String(h).padStart(2, '0')}:${m}`)
export const time12 = (t) => { const h = +t.slice(0, 2); return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? 'am' : 'pm'}` }

// the start times of a day that can still be booked
export function freeTimes(day, cat, now = Date.now()) {
  const first = now + cat.lead_hours * 3600e3 + 10 * 60e3   // ten minutes to finish the booking
  const last = now + cat.max_days_ahead * 86400e3
  return START_TIMES.filter((t) => { const at = new Date(`${day}T${t}:00+05:30`).getTime(); return at >= first && at <= last })
}
export const openDays = (cat) => Array.from({ length: cat.max_days_ahead + 1 }, (_, n) => indiaDay(n)).filter((d) => freeTimes(d, cat).length)
export const dayName = (d) => (d === indiaDay(0) ? 'Today' : d === indiaDay(1) ? 'Tomorrow' : dayLabel(d))
export const firstChoice = (cat) => { const day = openDays(cat).find((d) => d !== indiaDay(0)) || openDays(cat)[0], free = freeTimes(day, cat); return { day, start: free.includes('10:00') ? '10:00' : free[0] } }
export const hoursOf = (item, hours) => Math.max(hours || item.min_hours || 1, item.min_hours || 1)
export const total = (item, hours, helpers) => item.price_paise * helpers * (item.price_type === 'hourly' ? hours : 1)

export const NEW_PERSON = { name: '', relation: '', phone: '', language: '', notes: '', emergency_name: '', emergency_phone: '' }
export const EMPTY = { day: '', start: '', hours: 0, helpers: 1, details: '', address: '', area: '', landmark: '', pincode: '', phone: '', name: '', email: '', company_name: '', gstin: '', who: '', person: NEW_PERSON, photos_ok: false, weekly: false, days: [] }
let draft = null
export const getDraft = () => draft
export const setDraft = (d) => { draft = d }

const split = (t) => t.toLowerCase().split(/[\s,.()/&-]+/).filter((w) => w && !['a', 'an', 'the', 'for', 'my', 'to', 'and', 'i', 'need', 'help'].includes(w))
export function findServices(cat, text, tr = (x) => x) {
  const asked = split(text)
  return cat.services.filter((s) => { const all = split([s.name, tr(s.name), s.description, cat.categories[s.category], ALSO[s.slug]].join(' ')); return asked.every((w) => all.some((x) => x.startsWith(w))) })
}
// a number for one booking, so that sending it twice books once; the server mixes in the customer, so it needs no secrecy
export const newId = () => 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))
