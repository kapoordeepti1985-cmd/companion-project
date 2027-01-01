// Date of birth as day, month and year. The phone's own calendar opens on today, and many people don't find out how to get
// from there to the year they were born; here the year is simply typed. Use it inside a CheckedForm: what is missing or
// wrong is written under the three boxes. onChange gets 'YYYY-MM-DD', or '' while the date isn't complete and right.
import { useLayoutEffect, useRef, useState } from 'react'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

// What is wrong: [which box, message], or null. The ages are the same as on the server (auth_service).
export function birthWrong({ d, m, y }, today = new Date()) {
  if (!d) return ['d', 'Choose the day you were born.']
  if (!m) return ['m', 'Choose the month you were born.']
  if (!/^\d{4}$/.test(y)) return ['y', 'Type the year you were born, with 4 digits, like 1995.']
  if (+d > new Date(Date.UTC(2000, +m, 0)).getUTCDate() || (+m === 2 && +d === 29 && new Date(Date.UTC(+y, 1, 29)).getUTCMonth() !== 1)) return ['d', "This month doesn't have that day. Check the day and the month."]
  const age = today.getFullYear() - y - (today.getMonth() + 1 < +m || (today.getMonth() + 1 === +m && today.getDate() < +d) ? 1 : 0)
  if (age < 0 || age > 100) return ['y', 'Check the year you were born.']
  if (age < 18) return ['y', 'You must be 18 or older to join']
  return null
}

export function BirthDate({ value, onChange }) {
  const [v, setV] = useState(() => { const [y = '', m = '', d = ''] = (value || '').split('-'); return { d, m, y } })
  const box = useRef(null)
  const bad = birthWrong(v)
  useLayoutEffect(() => {
    for (const el of box.current.querySelectorAll('[data-part]')) el.setCustomValidity(bad && el.dataset.part === bad[0] ? bad[1] : '')
  })
  const put = (part) => (e) => {
    const next = { ...v, [part]: part === 'y' ? e.target.value.replace(/\D/g, '').slice(0, 4) : e.target.value }
    setV(next)
    onChange(birthWrong(next) ? '' : `${next.y}-${next.m}-${next.d}`)
  }
  const field = (part) => ({ 'data-part': part, 'data-msg': bad && bad[0] === part ? bad[1] : undefined, value: v[part], onChange: put(part) })
  return (
    <div className="birth" role="group" aria-label="Date of birth" data-errors ref={box}>
      <span className="birth-name">Date of birth</span>
      <div className="birth-boxes">
        <label>Day<select autoComplete="bday-day" {...field('d')}>
          <option value="" disabled>Day</option>
          {Array.from({ length: 31 }, (_, i) => <option key={i} value={String(i + 1).padStart(2, '0')}>{i + 1}</option>)}
        </select></label>
        <label>Month<select autoComplete="bday-month" {...field('m')}>
          <option value="" disabled>Month</option>
          {MONTHS.map((name, i) => <option key={name} value={String(i + 1).padStart(2, '0')}>{name}</option>)}
        </select></label>
        <label>Year<input inputMode="numeric" autoComplete="bday-year" maxLength={4} placeholder="1995" {...field('y')} /></label>
      </div>
    </div>
  )
}
