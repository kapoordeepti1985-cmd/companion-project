import { useEffect, useRef, useState } from 'react'
import { get } from './api.js'
import { when } from './format.js'
import { Err, Loading, useLoad } from './ui.jsx'
import './growth.css'

// Admin → Growth: is the website growing? Today's numbers first, then charts by day, week or month.
const STEPS = [['day', 'By day', 'the last 30 days'], ['week', 'By week', 'the last 12 weeks'], ['month', 'By month', 'the last 12 months']]
const TILES = [
  ['visitors', 'Visitors', 'People who opened the website'],
  ['customers', 'New customers', 'Registered to book'],
  ['helpers', 'New helpers', 'Registered to work'],
  ['bookings', 'Bookings made', ''],
  ['completed', 'Bookings completed', ''],
  ['served', 'Used our service', 'People with a completed booking'],
]
const CHARTS = [
  ['Visitors', [['visitors', 'Visitors', 'a']]],
  ['New registrations', [['customers', 'Customers', 'a'], ['helpers', 'Helpers', 'b']]],
  ['Bookings', [['bookings', 'Made', 'a'], ['completed', 'Completed', 'b']]],
  ['People who used our service', [['served', 'People', 'a']]],
]
const n = (v) => v.toLocaleString('en-IN')
const day = (iso, opts) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', ...opts })
const short = (by, iso) => (by === 'month' ? day(iso, { month: 'short' }) : day(iso, { day: 'numeric', month: 'short' }))
const full = (by, iso) => (by === 'month' ? day(iso, { month: 'long', year: 'numeric' })
  : `${by === 'week' ? 'Week from ' : ''}${day(iso, { weekday: by === 'day' ? 'short' : undefined, day: 'numeric', month: 'short', year: 'numeric' })}`)

export default function Growth() {
  const [by, setBy] = useState('day')
  const [data, err, reload] = useLoad(() => get(`/admin/growth?by=${by}`), [by])
  if (!data) return err ? <Err>{err}</Err> : <Loading />
  const t = data.totals
  const span = STEPS.find((s) => s[0] === data.by)[2]
  return (
    <div className="growth">
      <Err>{err}</Err>
      <h2>Today</h2>
      <div className="gr-tiles">
        {TILES.map(([k, label, hint]) => (
          <div className="card" key={k}>
            <div className="gr-label">{label}</div>
            <div className="gr-big">{n(t[k].today)}</div>
            <dl>
              <dt>Yesterday</dt><dd>{n(t[k].yesterday)}</dd>
              <dt>Last 7 days</dt><dd>{n(t[k].week)}</dd>
              <dt>Week before</dt><dd>{n(t[k].week_before)}</dd>
              <dt>In total</dt><dd>{n(t[k].all)}</dd>
              {k === 'helpers' && <><dt>Approved</dt><dd>{n(data.helpers_approved)}</dd></>}
            </dl>
            {hint && <div className="small muted">{hint}</div>}
          </div>
        ))}
      </div>
      <div className="gr-bar">
        <h2>Over time</h2>
        <div className="row" role="group" aria-label="Show the charts">
          {STEPS.map(([v, l]) => <button key={v} type="button" aria-pressed={by === v} className={by === v ? 'small' : 'ghost small'} onClick={() => setBy(v)}>{l}</button>)}
          <button type="button" className="ghost small" onClick={reload}>Refresh</button>
        </div>
      </div>
      <div className="gr-charts" style={data.by === by ? undefined : { opacity: 0.5 }}>
        {CHARTS.map(([title, series]) => <Chart key={title} title={title} span={span} series={series} by={data.by} points={data.points} />)}
      </div>
      <details className="card">
        <summary>See the numbers as a table</summary>
        <div style={{ overflowX: 'auto' }}>
          <table className="admin-table">
            <thead><tr><th>{{ day: 'Day', week: 'Week', month: 'Month' }[data.by]}</th>{[['visitors', 'Visitors'], ['visits', 'Visits'], ['customers', 'New customers'], ['helpers', 'New helpers'], ['bookings', 'Bookings made'], ['completed', 'Completed'], ['served', 'Used our service']].map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
            <tbody>
              {[...data.points].reverse().map((p) => (
                <tr key={p.start}><td style={{ whiteSpace: 'nowrap' }}>{full(data.by, p.start)}</td>
                  {['visitors', 'visits', 'customers', 'helpers', 'bookings', 'completed', 'served'].map((k) => <td key={k}>{n(p[k])}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="small muted">
        Not counted: test accounts, deleted accounts, admin accounts and their bookings{data.test_bookings > 0 && ` (${n(data.test_bookings)} test or admin booking${data.test_bookings === 1 ? '' : 's'} left out)`}, and search engine robots.
        {' '}Visitors are counted by phone or computer and internet connection, so someone who uses two phones, or moves from Wi-Fi to mobile data, can count twice.
        {data.visits_since && ` Visits have been recorded since ${when(data.visits_since, { timeStyle: undefined })}.`}
      </p>
    </div>
  )
}

const H = 170, TOP = 18, LEFT = 34, BOTTOM = 22

// The top of the scale and its step: whole numbers only, 2 to 5 lines
function scale(max) {
  if (max <= 4) return [4, 1]
  const p = 10 ** Math.floor(Math.log10(max / 4))
  const step = Math.ceil([1, 2, 5, 10].find((m) => m * p >= max / 4) * p)
  return [Math.ceil(max / step) * step, step]
}

const column = (x, y, w, h) => {   // a bar with a rounded top that stands on the line
  const r = Math.min(4, h, w / 2)
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

function Chart({ title, span, series, by, points }) {
  const box = useRef(null)
  const [width, setWidth] = useState(480)
  const [on, setOn] = useState(null)
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(Math.max(220, e.contentRect.width)))
    o.observe(box.current)
    return () => o.disconnect()
  }, [])
  const [top, step] = scale(Math.max(...points.flatMap((p) => series.map(([k]) => p[k]))))
  const band = (width - LEFT) / points.length
  const plot = H - TOP - BOTTOM
  const y = (v) => TOP + plot * (1 - v / top)
  const bar = Math.min(24, (band * 0.76 - 2 * (series.length - 1)) / series.length)
  const every = Math.ceil(52 / band)   // room for a date under every nth bar
  const last = points.length - 1
  const empty = points.every((p) => series.every(([k]) => !p[k]))
  const left = on === null ? 0 : LEFT + band * (on + 0.5)
  return (
    <figure className="card gr-chart">
      <figcaption><b>{title}</b> <span className="small muted">{span}</span></figcaption>
      {series.length > 1 && <div className="gr-legend">{series.map(([k, l, c]) => <span key={k}><i className={`gr-${c}`} />{l}</span>)}</div>}
      <div className="gr-plot" ref={box} onPointerLeave={() => setOn(null)}>
        <svg width={width} height={H} role="group" aria-label={`${title}, ${span}`}>
          {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((v) => (
            <g key={v}><line className={v ? 'gr-grid' : 'gr-base'} x1={LEFT} x2={width} y1={y(v)} y2={y(v)} />
              <text className="gr-tick" x={LEFT - 6} y={y(v) + 4} textAnchor="end">{n(v)}</text></g>
          ))}
          {points.map((p, i) => {
            const x0 = LEFT + band * (i + 0.5) - (bar * series.length + 2 * (series.length - 1)) / 2
            const text = `${full(by, p.start)}${i === last ? ' (so far)' : ''}: ${series.map(([k, l]) => `${l} ${n(p[k])}`).join(', ')}`
            return (
              <g key={p.start} tabIndex={0} role="img" aria-label={text} className={on === i ? 'gr-on' : undefined}
                onPointerEnter={() => setOn(i)} onPointerDown={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)}>
                <rect className="gr-hit" x={LEFT + band * i} y={TOP} width={band} height={plot} />
                {series.map(([k, , c], j) => p[k] > 0 && <path key={k} className={`gr-${c}`} d={column(x0 + j * (bar + 2), y(p[k]), bar, y(0) - y(p[k]))} />)}
                {(last - i) % every === 0 && <text className="gr-tick" x={Math.min(LEFT + band * (i + 0.5), width - 18)} y={H - 6} textAnchor="middle">{short(by, p.start)}</text>}
              </g>
            )
          })}
        </svg>
        {empty && <p className="gr-empty muted">Nothing yet</p>}
        {on !== null && (
          <div className="gr-tip" style={left > width / 2 ? { right: width - left + band / 2 + 4 } : { left: left + band / 2 + 4 }}>
            <div className="small muted">{full(by, points[on].start)}{on === last && ', so far'}</div>
            {series.map(([k, l, c]) => <div key={k}><i className={`gr-${c}`} /><b>{n(points[on][k])}</b> {l}</div>)}
          </div>
        )}
      </div>
    </figure>
  )
}
