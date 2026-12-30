// When a helper can work: any time, or certain days and hours, plus dates that are different (days off, extra days).
// Asked in the form at registration (FreeTimes), changed later on its own page (FreeTimesPage, "My free times").
// The server uses it to choose who is asked for a job: services/booking_service/hours.py.
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { get, put } from '@shared/api.js'
import { dayLabel, indiaDay, when } from '@shared/format.js'
import { CheckedForm } from '@shared/form.jsx'
import { tr } from '@shared/i18n/index.js'
import { Err, Loading, useAction, useLoad } from '@shared/ui.jsx'
import { DAYS } from './Care.jsx'

export const FREE_TIMES = '/free-times'
const ALL_DAY = { start: '00:00', end: '24:00' }
const HALF_HOURS = Array.from({ length: 49 }, (_, i) => `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
const clock = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h === 24 ? '12:00 midnight' : `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}
const wholeDay = (x) => x.start === '00:00' && x.end === '24:00'

// ---------------- between the server's lists and what the form shows ----------------

export function toForm(a) {
  const week = DAYS.map((_, d) => {
    const parts = (a?.weekly || []).filter((w) => w.weekday === d)
    return parts.length ? { on: true, start: parts[0].start, end: parts[parts.length - 1].end } : { on: false, start: '09:00', end: '18:00' }
  })
  const on = week.filter((x) => x.on)
  // a day that is switched on later starts with the hours of the others
  if (on.length) week.forEach((x) => { if (!x.on) Object.assign(x, { start: on[0].start, end: on[0].end }) })
  return { any: !on.length, week, differ: on.some((x) => x.start !== on[0].start || x.end !== on[0].end), dates: a?.dates || [], adding: null }
}

// The date being typed counts too, also when "Add" wasn't pressed.
const typed = (a) => (a?.first ? [{ first: a.first, last: a.last || a.first, available: a.available, ...(a.whole ? ALL_DAY : { start: a.start, end: a.end }) }] : [])
export const toServer = (v) => ({
  weekly: v.any ? [] : v.week.flatMap((x, weekday) => (x.on ? [{ weekday, start: x.start, end: x.end }] : [])),
  dates: [...v.dates, ...typed(v.adding)].filter((d) => !v.any || !d.available),   // free at any time: extra days say nothing
})

const LATER = 'Choose a time after the start time.'
const wrongDate = (a) => a?.first && [a.last && a.last < a.first && ['[name=wt-last]', 'The last date must not be before the first date.'], !a.whole && a.end <= a.start && ['[name=wt-date-end]', LATER]]
// for the `check` of the form around it
export const timesWrong = (v) => [
  ...(v.any ? [] : v.week.some((x) => x.on) ? v.week.map((x, i) => x.on && x.end <= x.start && [`[name=wt-end-${v.differ ? i : 'all'}]`, LATER]) : [['.wt-week .tk-days', 'Choose at least one day.']]),
  ...(wrongDate(v.adding) || []),
]

// ---------------- in words ----------------

const dateText = (d) => (d.available
  ? d.first === d.last ? `Can work on ${dayLabel(d.first)}` : `Can work from ${dayLabel(d.first)} to ${dayLabel(d.last)}`
  : d.first === d.last ? `Not free on ${dayLabel(d.first)}` : `Not free from ${dayLabel(d.first)} to ${dayLabel(d.last)}`)
const DateLine = ({ d }) => <><i>{d.available ? '✅' : '🚫'}</i><div><span>{dateText(d)}</span> {!wholeDay(d) && <span className="small muted">{`from ${clock(d.start)} until ${clock(d.end)}`}</span>}</div></>

// "Mon, Tue, Wed  from 9:00 am until 6:00 pm": days with the same hours on one line
export function TimesText({ a }) {
  const lines = []
  for (const w of a.weekly) {
    const same = lines.find((l) => l.start === w.start && l.end === w.end)
    if (same) same.days.push(w.weekday); else lines.push({ start: w.start, end: w.end, days: [w.weekday] })
  }
  return (
    <ul className="wt-text">
      {!lines.length && <li><i>🕘</i><div><span>Any day, any time</span></div></li>}
      {lines.map((l) => <li key={l.start + l.end}><i>🕘</i><div>{l.days.length === 7 ? <span>Every day</span> : <span>{l.days.map((d) => tr(DAYS[d])).join(', ')}</span>}{' '}
        <span className="small muted">{wholeDay(l) ? 'the whole day' : `from ${clock(l.start)} until ${clock(l.end)}`}</span></div></li>)}
      {a.dates.map((d) => <li key={d.first + d.start + d.available}><DateLine d={d} /></li>)}
    </ul>
  )
}

// ---------------- the form ----------------

function TimePick({ label, name, value, onChange, end }) {
  const list = HALF_HOURS.slice(end ? 1 : 0, end ? 49 : 48)
  return (
    <label>{label}<select name={name} value={value} onChange={(e) => onChange(e.target.value)}>
      {(list.includes(value) ? list : [...list, value].sort()).map((t) => <option key={t} value={t}>{clock(t)}</option>)}
    </select></label>
  )
}

export function FreeTimes({ value: v, onChange }) {
  const [tried, setTried] = useState(false)
  const set = (patch) => onChange({ ...v, ...patch })
  const day = (i, patch) => set({ week: v.week.map((x, k) => (k === i ? { ...x, ...patch } : x)) })
  const all = (patch) => set({ week: v.week.map((x) => ({ ...x, ...patch })) })
  const first = v.week.find((x) => x.on) || v.week[0]
  const a = v.adding
  const open = (available) => { setTried(false); set({ adding: { first: '', last: '', whole: !available, start: first.start, end: first.end, available } }) }
  const setA = (patch) => { setTried(false); set({ adding: { ...a, ...patch } }) }
  const off = (n) => { const d = indiaDay(n); set({ dates: [...v.dates.filter((x) => !(x.first === d && x.last === d)), { first: d, last: d, ...ALL_DAY, available: false }] }) }
  const isOff = (n) => v.dates.some((d) => !d.available && wholeDay(d) && d.first <= indiaDay(n) && indiaDay(n) <= d.last)
  const add = () => {
    const el = document.querySelector('.wt-add [name=wt-first]')
    if (!a.first || !el.validity.valid || wrongDate(a).some(Boolean)) { setTried(true); return }
    set({ dates: [...v.dates, ...typed(a)].sort((x, y) => (x.first < y.first ? -1 : 1)), adding: null })
  }
  const shown = v.dates.map((d, i) => [d, i]).filter(([d]) => !v.any || !d.available)
  const oops = tried && a && (!a.first ? 'Choose a date.' : (wrongDate(a).find(Boolean) || [])[1])
  return (
    <fieldset className="wt stack">
      <legend>When can you work?</legend>
      <p className="small muted" style={{ margin: 0 }}>We only ask you for jobs at these times. You can change them any day.</p>
      <div className="wt-kind">
        <label className={v.any ? 'on' : ''}><input type="radio" name="wt-kind" checked={v.any} onChange={() => set({ any: true })} /><b>Any day, any time</b></label>
        <label className={v.any ? '' : 'on'}><input type="radio" name="wt-kind" checked={!v.any} onChange={() => set({ any: false })} /><b>Only on some days or hours</b></label>
      </div>
      {!v.any && (
        <div className="wt-week stack">
          <div className="tk-days" role="group" aria-label="Days you can work">
            {DAYS.map((d, i) => <button key={d} type="button" aria-pressed={v.week[i].on} className={v.week[i].on ? 'chip on' : 'chip'} onClick={() => day(i, { on: !v.week[i].on })}>{d}</button>)}
          </div>
          {!v.differ && <div className="wt-hours">
            <TimePick label="From" name="wt-start-all" value={first.start} onChange={(start) => all({ start })} />
            <TimePick label="Until" name="wt-end-all" end value={first.end} onChange={(end) => all({ end })} />
          </div>}
          {v.differ && v.week.map((x, i) => x.on && (
            <div key={DAYS[i]} className="wt-hours wt-row"><b>{DAYS[i]}</b>
              <TimePick label="From" name={`wt-start-${i}`} value={x.start} onChange={(start) => day(i, { start })} />
              <TimePick label="Until" name={`wt-end-${i}`} end value={x.end} onChange={(end) => day(i, { end })} />
            </div>
          ))}
          <label className="wt-check"><input type="checkbox" checked={v.differ} onChange={(e) => (e.target.checked ? set({ differ: true }) : set({ differ: false, week: v.week.map((x) => ({ ...x, start: first.start, end: first.end })) }))} /> Different hours on some days</label>
        </div>
      )}
      <b className="wt-sub">When are you not free?</b>
      <p className="small muted" style={{ margin: 0 }}>A holiday, an exam or a function at home: tell us the dates.</p>
      {shown.length > 0 && <ul className="wt-dates">{shown.map(([d, i]) => <li key={i}><DateLine d={d} />
        <button type="button" className="ghost" aria-label={`Remove ${dayLabel(d.first)}`} onClick={() => set({ dates: v.dates.filter((_, k) => k !== i) })}>✕</button></li>)}</ul>}
      {!a && (
        <div className="wt-quick">
          {!isOff(0) && <button type="button" className="chip" onClick={() => off(0)}>+ Not free today</button>}
          {!isOff(1) && <button type="button" className="chip" onClick={() => off(1)}>+ Not free tomorrow</button>}
          <button type="button" className="chip" onClick={() => open(false)}>+ Choose dates</button>
          {!v.any && <button type="button" className="chip" onClick={() => open(true)}>+ Extra day I can work</button>}
        </div>
      )}
      {a && (
        <div className="wt-add stack">
          <b>{a.available ? 'Extra day I can work' : 'I am not free'}</b>
          <div className="wt-hours">
            <label>Date<input type="date" name="wt-first" min={indiaDay(0)} max={indiaDay(365)} data-msg="Choose a date from today, within the next 12 months." value={a.first} onChange={(e) => setA({ first: e.target.value })} /></label>
            <label>Last date (if more than one day)<input type="date" name="wt-last" min={indiaDay(0)} max={indiaDay(365)} data-msg="Choose a date from today, within the next 12 months." value={a.last} onChange={(e) => setA({ last: e.target.value })} /></label>
          </div>
          <label className="wt-check"><input type="checkbox" checked={a.whole} onChange={(e) => setA({ whole: e.target.checked })} /> The whole day</label>
          {!a.whole && <div className="wt-hours">
            <TimePick label="From" name="wt-date-start" value={a.start} onChange={(start) => setA({ start })} />
            <TimePick label="Until" name="wt-date-end" end value={a.end} onChange={(end) => setA({ end })} />
          </div>}
          {oops && <span className="field-err" role="alert">{oops}</span>}
          <div className="row"><button type="button" onClick={add}>Add</button><button type="button" className="ghost" onClick={() => set({ adding: null })}>Cancel</button></div>
        </div>
      )}
    </fieldset>
  )
}

// ---------------- the page to change it later, and the card that leads there ----------------

export function FreeTimesPage() {
  const [d, err, , setD] = useLoad(() => get('/helpers/me/availability'))
  const [v, setV] = useState(null)
  const [saved, setSaved] = useState(false)
  const act = useAction()
  const done = useRef(null)
  useEffect(() => { if (saved) done.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [saved])   // it is below the button
  if (err) return <Err>{err}</Err>
  if (!d) return <Loading />
  const now = v || toForm(d)
  const save = () => act.run(async () => { setD(await put('/helpers/me/availability', toServer(now))); setV(null); setSaved(true) })
  return (
    <div className="stack" style={{ maxWidth: 640 }}>
      <h1 style={{ margin: 0 }}>My free times</h1>
      <CheckedForm className="card stack" onSubmit={save} check={() => timesWrong(now)}>
        <FreeTimes value={now} onChange={(x) => { setSaved(false); setV(x) }} />
        <button disabled={act.busy}>{act.busy ? 'Saving…' : 'Save'}</button>
        <Err>{act.error}</Err>
      </CheckedForm>
      {saved && <div ref={done} className="card stack wt-saved" role="status"><b className="ok">✓ Saved. These are your free times now:</b><TimesText a={d} /></div>}
      {d.jobs_outside.length > 0 && (
        <div className="card stack">
          <b>You already accepted these jobs at other times:</b>
          {d.jobs_outside.map((j) => <Link key={j.task_id} to={`/my-jobs/${j.task_id}`}>{j.service_name} · {when(j.starts_at)}</Link>)}
          <p className="small muted" style={{ margin: 0 }}>They stay yours. If you can't go, open the job and press "I can't make it".</p>
        </div>
      )}
    </div>
  )
}

export function FreeTimesCard({ a }) {
  return (
    <div className="card stack wt-card">
      <div className="spread"><b>When you can work</b><Link to={FREE_TIMES}><button type="button" className="ghost">Change</button></Link></div>
      <TimesText a={a} />
    </div>
  )
}
