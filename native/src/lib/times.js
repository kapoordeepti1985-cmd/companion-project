// When a helper can work: between the server's lists and the form. The same rules as the website's FreeTimes.jsx.
import { dayLabel } from '../../../web/shared/format.js'

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const ALL_DAY = { start: '00:00', end: '24:00' }
export const HALF_HOURS = Array.from({ length: 49 }, (_, i) => `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
export const clock = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h === 24 ? '12:00 midnight' : `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}
export const wholeDay = (x) => x.start === '00:00' && x.end === '24:00'

export function toForm(a) {
  const week = DAYS.map((_, d) => {
    const parts = (a?.weekly || []).filter((w) => w.weekday === d)
    return parts.length ? { on: true, start: parts[0].start, end: parts[parts.length - 1].end } : { on: false, start: '09:00', end: '18:00' }
  })
  const on = week.filter((x) => x.on)
  if (on.length) week.forEach((x) => { if (!x.on) Object.assign(x, { start: on[0].start, end: on[0].end }) })
  return { any: !on.length, week, differ: on.some((x) => x.start !== on[0].start || x.end !== on[0].end), dates: a?.dates || [] }
}
export const toServer = (v) => ({
  weekly: v.any ? [] : v.week.flatMap((x, weekday) => (x.on ? [{ weekday, start: x.start, end: x.end }] : [])),
  dates: v.dates.filter((d) => !v.any || !d.available),
})
export const timesWrong = (v) => (v.any ? null : !v.week.some((x) => x.on) ? 'Choose at least one day.' : v.week.some((x) => x.on && x.end <= x.start) ? 'Choose a time after the start time.' : null)

export const dateText = (d) => (d.available
  ? d.first === d.last ? `Can work on ${dayLabel(d.first)}` : `Can work from ${dayLabel(d.first)} to ${dayLabel(d.last)}`
  : d.first === d.last ? `Not free on ${dayLabel(d.first)}` : `Not free from ${dayLabel(d.first)} to ${dayLabel(d.last)}`)
export const hoursText = (d) => (wholeDay(d) ? 'the whole day' : `from ${clock(d.start)} until ${clock(d.end)}`)
export function weekLines(a) {
  const lines = []
  for (const w of a?.weekly || []) {
    const same = lines.find((l) => l.start === w.start && l.end === w.end)
    if (same) same.days.push(w.weekday); else lines.push({ start: w.start, end: w.end, days: [w.weekday] })
  }
  return lines
}
