import { useState } from 'react'

// Month calendar for picking a day. Days are 'YYYY-MM-DD' strings (India dates).
// Days before `min` or after `max` can't be picked.
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const pad = (n) => String(n).padStart(2, '0')
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`

export function Calendar({ value, onChange, min, max, today }) {
  const start = value || min
  const [view, setView] = useState({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) - 1 })
  const first = new Date(Date.UTC(view.y, view.m, 1))
  const daysIn = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate()
  const lead = (first.getUTCDay() + 6) % 7 // Monday first
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => i + 1)]
  const monthKey = (y, m) => `${y}-${pad(m + 1)}`
  const canPrev = monthKey(view.y, view.m) > min.slice(0, 7)
  const canNext = monthKey(view.y, view.m) < max.slice(0, 7)
  const move = (k) => setView(({ y, m }) => { const t = m + k; return { y: y + Math.floor(t / 12), m: ((t % 12) + 12) % 12 } })
  const title = first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  return (
    <div className="cal" role="group" aria-label="Choose a day">
      <div className="cal-head">
        <button type="button" className="cal-nav" onClick={() => move(-1)} disabled={!canPrev} aria-label="Previous month">‹</button>
        <b>{title}</b>
        <button type="button" className="cal-nav" onClick={() => move(1)} disabled={!canNext} aria-label="Next month">›</button>
      </div>
      <div className="cal-grid">
        {WEEK.map((w) => <span key={w} className="cal-wd">{w}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />
          const day = iso(view.y, view.m, d)
          const off = day < min || day > max
          const cls = ['cal-day', day === value && 'on', day === today && 'today', off && 'off'].filter(Boolean).join(' ')
          return (
            <button type="button" key={day} className={cls} disabled={off} onClick={() => onChange(day)}
              aria-pressed={day === value} aria-label={day}>{d}</button>
          )
        })}
      </div>
    </div>
  )
}
