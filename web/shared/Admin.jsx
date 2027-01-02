import { useEffect, useState } from 'react'
import { adminApp, appName, authedObjectUrl, del, get, post, put, setAdminApp } from './api.js'
import { when } from './format.js'
import { Err, Loading, Modal, useAction, useLoad } from './ui.jsx'
import { PincodeInput } from './pincode.jsx'
import Growth from './Growth.jsx'

// Admin page: shows only to emails listed in ADMIN_EMAILS on the server.
// Left panel with every admin page, grouped. Each item: [key, label, component, list endpoint for its waiting count].
// Apps add their own pages with groups = { people: [...], money: [...], settings: [...] }.
export default function AdminPage({ groups = {}, UserExtra = null, top = null }) {
  const other = !!adminApp()   // managing the dating website from the main admin panel
  if (other) { groups = {}; UserExtra = null; top = null }   // bookings, money and helpers belong to the main website
  const dating = other || appName() === 'dating'
  const sections = [
    ...(dating ? [] : [['Results', [['growth', 'Growth', Growth]]]]),
    ['People', [['users', 'Users', Users],
      ['visits', 'Website visits', SiteVisitsAdmin],
      ['clicks', 'Profile views', ProfileClicksAdmin],
      ['verify', 'Selfie checks', Verifications, '/admin/verifications'],
      ...(dating ? [['photos', 'Photo checks', PhotoChecks, '/admin/photos']] : []),
      ['reports', 'Reports', Reports, '/admin/reports'],
      ['deletions', 'Deletion requests', DeletionRequests, '/admin/deletion-requests'], ...(groups.people || [])]],
    ['Bookings & money', groups.money || []],
    ['Support', [['messages', 'Messages', Messages, '/admin/contact'], ['audit', 'Audit log', AuditLog], ['errors', 'Error log', ErrorLog]]],
    ['Settings', [...(groups.settings || []), ['settings', 'Website settings', SiteSettings]]],
  ].filter(([, items]) => items.length)
  const items = sections.flatMap(([, list]) => list)
  const counted = items.filter((t) => t[3])
  const fromHash = () => (window.location.hash || '').slice(1)
  const [tab, setTabState] = useState(() => (items.some((t) => t[0] === fromHash()) ? fromHash() : 'overview'))
  const [counts, setCounts] = useState({})
  const [menuOpen, setMenuOpen] = useState(false)
  const setTab = (k) => { setTabState(k); setMenuOpen(false); window.history.replaceState(null, '', `#${k}`) }
  useEffect(() => {
    counted.forEach(([k, , , path]) => {
      get(path).then((rows) => setCounts((c) => ({ ...c, [k]: Array.isArray(rows) ? rows.length : '?' })))
        .catch(() => setCounts((c) => ({ ...c, [k]: '!' })))
    })
  }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps
  const current = items.find((t) => t[0] === tab)
  const Comp = current ? current[2] : null
  const Item = ([k, label]) => (
    <button key={k} className={tab === k ? 'admin-link on' : 'admin-link'} onClick={() => setTab(k)}>
      <span>{label}</span>{counts[k] ? <span className="admin-badge">{counts[k]}</span> : null}
    </button>
  )
  return (
    <div className="admin-layout">
      <aside className={menuOpen ? 'admin-side open' : 'admin-side'}>
        <button className="admin-menu-btn" onClick={() => setMenuOpen(!menuOpen)}>☰ {current ? current[1] : 'Overview'}</button>
        <nav>
          <div className="admin-group">
            <button className={tab === 'overview' ? 'admin-link on' : 'admin-link'} onClick={() => setTab('overview')}><span>Overview</span></button>
          </div>
          {sections.map(([title, list]) => (
            <div className="admin-group" key={title}>
              <div className="admin-group-title">{title}</div>
              {list.map(Item)}
            </div>
          ))}
        </nav>
      </aside>
      <section className="admin-main">
        {appName() === 'companion' && <AppSwitcher other={other} />}
        {top}
        <h1>{current ? current[1] : 'Admin overview'}</h1>
        {Comp ? <Comp Extra={UserExtra} /> : <Overview tabs={counted} counts={counts} open={setTab} />}
      </section>
    </div>
  )
}

// One admin panel for every phase: this website (and its brand websites), or the dating website.
function AppSwitcher({ other }) {
  return (
    <div className="card row" style={{ marginBottom: '1rem', justifyContent: 'space-between', flexWrap: 'wrap' }}>
      <span><b>{other ? 'Managing: dating website' : 'Managing: services websites'}</b> <span className="small muted">· {other ? 'the people, photo checks, reports, messages and settings below belong to the dating website' : 'choose the dating website to manage its members'}</span></span>
      <select aria-label="Website type to manage" value={other ? 'dating' : ''} onChange={(e) => { setAdminApp(e.target.value); window.location.reload() }}>
        <option value="">Services websites</option>
        <option value="dating">Dating website</option>
      </select>
    </div>
  )
}

// Dating photos wait here until an admin has looked at them; nobody else sees them before that.
function PhotoChecks() {
  const [rows, err, reload] = useLoad(() => get('/admin/photos'))
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  if (!rows.length) return <p className="muted">Nothing to check.</p>
  const decide = (r, approve) => act.run(async () => { await post(`/admin/photos/${r.user_id}/${r.photo_id}`, { approve }); reload() })
  return (
    <div>
      <p className="muted small">Approve a clear photo of the person. Refuse nudity, children, celebrities, text with a phone number, and photos that look taken from the internet. If they have other approved photos, check that it is the same person.</p>
      <Err>{act.error}</Err>
      {rows.map((r) => (
        <div className="card" key={r.photo_id}>
          <div className="spread"><b>{r.display_name}{r.is_verified && ' ✓'}</b><span className="muted small">{r.created_at ? when(r.created_at) : ''}</span></div>
          {r.same_photo?.length > 0 && <p className="warn">The same photo is also on another account: <b>{r.same_photo.join(', ')}</b>. One of them may be fake.</p>}
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <img src={r.url} alt="Waiting for a check" style={{ width: 220, borderRadius: 10 }} />
            {r.approved_photos.map((p) => <img key={p.photo_id} src={p.url} alt="Already approved" style={{ width: 90, borderRadius: 10, opacity: 0.85 }} />)}
          </div>
          <div className="row">
            <button disabled={act.busy} onClick={() => decide(r, true)}>Approve</button>
            <button className="ghost" disabled={act.busy} onClick={() => decide(r, false)}>Refuse</button>
          </div>
        </div>
      ))}
    </div>
  )
}

// Counts of everything waiting for an admin, so nothing gets forgotten.
function Overview({ tabs, counts, open }) {
  const total = Object.values(counts).reduce((n, v) => n + (typeof v === 'number' ? v : 0), 0)
  return (
    <div>
      <p className="muted">{Object.keys(counts).length < tabs.length ? 'Checking what is waiting…' : total ? `${total} item${total === 1 ? '' : 's'} waiting for you.` : 'Nothing is waiting. All clear.'}</p>
      <div className="grid">
        {tabs.map(([k, label]) => {
          const n = counts[k]
          return (
            <button key={k} className="card admin-tile" onClick={() => open(k)}>
              <span className="admin-count" style={{ color: n ? 'var(--brand)' : 'var(--muted)' }}>{n ?? '…'}</span>
              <span>{label}</span>
            </button>
          )
        })}
      </div>
      <p className="small muted">“!” means that list could not be loaded. Check that its service is running.</p>
    </div>
  )
}

const TOPICS = { general: 'General', account: 'Account', safety: 'Safety', payments: 'Payments', companions: 'Becoming a companion', press: 'Press', booking: 'Wants to book (not open yet)', quote: 'Staff quote (business)', callback: 'Call-back (parent care)', new_service: 'New service to add' }

// Messages sent from the website's Contact page, and services that helpers would like us to add.
function Messages() {
  const [rows, err, reload] = useLoad(() => get('/admin/contact'))
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  if (!rows.length) return <p className="muted">No open messages.</p>
  return rows.map((m) => (
    <div className="card" key={m.message_id} style={m.topic === 'safety' ? { borderColor: 'var(--bad)' } : undefined}>
      <div className="spread">
        <b>{m.name} <span className="muted small">&lt;{m.email}&gt;</span></b>
        <span className="muted small">{when(m.created_at)}</span>
      </div>
      <p><span className="tag">{TOPICS[m.topic] || m.topic}</span><span className="tag">{m.app}</span>{m.phone && <a className="tag" href={`tel:${m.phone}`}>📞 {m.phone}</a>}</p>
      <p style={{ whiteSpace: 'pre-wrap' }}>{m.message}</p>
      <div className="row">
        <a href={`mailto:${m.email}?subject=${encodeURIComponent('Re: your message')}`}><button className="small">Reply by email</button></a>
        <button className="ghost small" disabled={act.busy} onClick={() => act.run(async () => { await post(`/admin/contact/${m.message_id}/close`); reload() })}>Mark done</button>
      </div>
      <Err>{act.error}</Err>
    </div>
  ))
}

function Selfie({ path }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let url
    authedObjectUrl(path).then((u) => { url = u; setSrc(u) }).catch(() => {})
    return () => url && URL.revokeObjectURL(url)
  }, [path])
  return src ? <img src={src} alt="Selfie" style={{ width: 160, borderRadius: 10 }} /> : <span className="muted">No selfie</span>
}

function Verifications() {
  const [rows, err, reload] = useLoad(() => get('/admin/verifications'))
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  if (!rows.length) return <p className="muted">Nothing to check.</p>
  const decide = (r, approve) => act.run(async () => {
    const reason = approve ? null : (prompt('Reason shown to the person (optional)') || null)
    await post(`/admin/verifications/${r.user_id}/${r.verification_id}`, { approve, reason }); reload()
  })
  return rows.map((r) => (
    <div className="card" key={r.verification_id}>
      <div className="spread"><b>{r.display_name}</b><span className="muted small">{when(r.created_at)}</span></div>
      <p>Asked pose: <b>{r.challenge}</b></p>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        {r.selfie_url && <Selfie path={r.selfie_url} />}
        {(r.photos || []).map((p) => <img key={p.photo_id} src={p.url} alt="" style={{ width: 110, borderRadius: 10 }} />)}
      </div>
      <p className="small muted">Approve only if the same person is in the selfie and the photos, doing the pose.</p>
      <div className="row">
        <button disabled={act.busy} onClick={() => decide(r, true)}>Approve</button>
        <button className="ghost" disabled={act.busy} onClick={() => decide(r, false)}>Reject</button>
      </div>
      <Err>{act.error}</Err>
    </div>
  ))
}

// Dating: nudity, impersonation, threats and under 18 within 2 hours, everything else within a day.
const URGENT = ['inappropriate_photos', 'sexual_request', 'fake_profile', 'harassment', 'underage', 'safety_threat', 'sos']
function ActBy({ report }) {
  const hours = URGENT.includes(report.reason) ? 2 : 24
  const left = Date.parse(report.created_at) + hours * 3600000 - Date.now()
  return left > 0
    ? <p className="small warn" style={{ margin: 0 }}>Decide within {hours} hours: {left > 5400000 ? `${Math.round(left / 3600000)} hours` : `${Math.ceil(left / 60000)} minutes`} left.</p>
    : <p className="small err" style={{ margin: 0 }}>Late: this should have been decided within {hours} hours.</p>
}

function Reports() {
  const [rows, err, reload] = useLoad(() => get('/admin/reports'))
  const act = useAction()
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  if (!rows.length) return <p className="muted">No open reports.</p>
  const close = (r, action) => act.run(async () => {
    if ((action === 'ban' || action === 'suspend') && !confirm(`${action === 'ban' ? 'Ban' : 'Suspend'} ${r.reported_name}?`)) return
    await post(`/admin/reports/${r.report_id}/close`, { action }); reload()
  })
  return rows.map((r) => (
    <div className="card" key={r.report_id} style={r.reason === 'sos' ? { borderColor: 'var(--bad)' } : undefined}>
      <div className="spread">
        <b>{r.reason === 'sos' ? 'SOS from a booking' : r.reason.replaceAll('_', ' ')}</b>
        <span className="muted small">{when(r.created_at)}</span>
      </div>
      {appName() === 'dating' || adminApp() ? <ActBy report={r} /> : null}
      <p>About <b>{r.reported_name}</b> ({r.reports_against_user} report{r.reports_against_user === 1 ? '' : 's'} in total). Context: {r.context_type}.</p>
      {r.details && <p className="muted">“{r.details}”</p>}
      <div className="row">
        <button className="ghost small" disabled={act.busy} onClick={() => close(r, 'dismiss')}>Dismiss</button>
        <button className="ghost small" disabled={act.busy} onClick={() => close(r, 'warn')}>Warn</button>
        <button className="small" disabled={act.busy} onClick={() => close(r, 'suspend')}>Suspend</button>
        <button className="small danger" disabled={act.busy} onClick={() => close(r, 'ban')}>Ban</button>
      </div>
      <Err>{act.error}</Err>
    </div>
  ))
}

// Brand name, company and contact details shown all over the website and legal pages.
// Empty fields keep the text that is written in the code.
const SETTINGS = [
  ['brand_name', 'Brand name', 'Shown everywhere: logo, page titles, all website text'],
  ['company_name', 'Company name', 'Legal name, e.g. "Example Technologies Pvt Ltd"'],
  ['support_email', 'Support email', ''],
  ['support_phone', 'Support phone', ''],
  ['support_whatsapp', 'Support WhatsApp number', 'With country code, e.g. 919876543210. Shows a "Chat on WhatsApp" help button on every page'],
  ['support_telegram', 'Support Telegram username', 'e.g. saathi_support. Adds "Chat on Telegram" to the help button'],
  ['registered_address', 'Registered address', ''],
  ['registered_pincode', 'Registered office pincode', 'The state fills in automatically'],
  ['registered_state', 'Registered office state', ''],
  ['postal_address', 'Postal address', 'Leave empty to use the registered address'],
  ['jurisdiction_city', 'City for legal jurisdiction', 'Courts in this city, used in the Terms'],
  ['privacy_email', 'Privacy email', ''],
  ['grievance_officer', 'Grievance officer name', ''],
  ['grievance_designation', 'Grievance officer designation', ''],
  ['grievance_email', 'Grievance email', ''],
]

// Legal pages (Terms, Privacy, Grievance) need these by law (IT Rules 2021, DPDP Act 2023).
const REQUIRED_FOR_LAUNCH = ['company_name', 'support_email', 'registered_address', 'jurisdiction_city', 'grievance_officer', 'grievance_designation']

function SiteSettings() {
  const [saved, err] = useLoad(() => get('/admin/site-settings'))
  const [form, setForm] = useState(null)
  const [done, setDone] = useState(false)
  const { busy, error, run } = useAction()
  useEffect(() => { if (saved) setForm(saved) }, [saved])
  if (err) return <Err>{err}</Err>
  if (!form) return <Loading />
  const save = (e) => {
    e.preventDefault()
    setDone(false)
    run(async () => {
      setForm(await put('/admin/site-settings', form))
      setDone(true)
    })
  }
  const missing = SETTINGS.filter(([k]) => REQUIRED_FOR_LAUNCH.includes(k) && !String(form[k] || '').trim()).map(([, label]) => label)
  return (
    <form className="card stack" onSubmit={save} style={{ maxWidth: 640 }}>
      {missing.length > 0 && <p className="warn">Fill these before launch. Until then the Terms, Privacy and Contact pages show [placeholders] in their place: <b>{missing.join(', ')}</b>.</p>}
      <p className="muted small">These replace the names and contact details across the whole website, including legal pages. Visitors see the change when they next open or refresh a page.</p>
      {SETTINGS.map(([k, label, hint]) => k === 'registered_pincode' ? (
        <PincodeInput key={k} label={label} value={form[k] || ''}
          onChange={(pin) => { setDone(false); setForm((x) => ({ ...x, [k]: pin })) }}
          onFound={(p) => setForm((x) => ({ ...x, registered_pincode: p.pincode, registered_state: p.state }))} />
      ) : (
        <label key={k}>{label}
          <input value={form[k] || ''} onChange={(e) => { setDone(false); setForm({ ...form, [k]: e.target.value }) }} />
          {hint && <span className="small muted">{hint}</span>}
        </label>
      ))}
      <h3 style={{ margin: '.75rem 0 0' }}>Launch</h3>
      <p className={form.signups_are_test ? 'test-note' : 'small ok'}>
        {form.signups_are_test
          ? <>🧪 <b>Before launch:</b> every new sign-up is marked as a <b>Test</b> account. When you go live, set <code>SIGNUPS_ARE_TEST=false</code> in the server's <code>.env</code> and restart.</>
          : <>✓ Live: every new sign-up is marked as a <b>Real</b> person.</>}
      </p>
      <Err>{error}</Err>
      {done && <p className="small" style={{ color: '#15803d' }}>Saved. Refresh the page to see it everywhere.</p>}
      <button disabled={busy}>Save settings</button>
    </form>
  )
}

const VISIT_RANGES = [['today', 'Today'], ['yesterday', 'Yesterday'], ['month', '1 month'], ['all', 'All time']]

function SiteVisitsAdmin() {
  const [range, setRange] = useState('today')
  const [data, err] = useLoad(() => get(`/admin/site-visits?range=${range}`), [range])
  if (err) return <Err>{err}</Err>
  return (
    <div className="stack">
      <div className="card spread">
        <div>
          <h2 style={{ margin: 0 }}>Website visits</h2>
          <p className="muted small" style={{ margin: '.2rem 0 0' }}>How many times the website has been opened (signed-in and anonymous).</p>
        </div>
        <div className="row" style={{ gap: '.35rem' }}>
          {VISIT_RANGES.map(([v, l]) => (
            <button key={v} type="button" className={range === v ? 'small' : 'ghost small'} onClick={() => setRange(v)}>{l}</button>
          ))}
        </div>
      </div>
      {!data ? <Loading /> : (
        <>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
            <div className="card">
              <div className="muted small">Total opens</div>
              <div style={{ fontSize: '1.8rem', fontWeight: 700 }}>{data.total_visits}</div>
            </div>
            <div className="card">
              <div className="muted small">Anonymous</div>
              <div style={{ fontSize: '1.8rem', fontWeight: 700 }}>{data.anonymous_visits}</div>
            </div>
            <div className="card">
              <div className="muted small">Signed in</div>
              <div style={{ fontSize: '1.8rem', fontWeight: 700 }}>{data.signed_in_visits}</div>
            </div>
          </div>
          <div className="card">
            <div className="spread" style={{ flexWrap: 'wrap', gap: '.75rem' }}>
              <span>Today: <b>{data.today}</b></span>
              <span>Yesterday: <b>{data.yesterday}</b></span>
              <span>Last 30 days: <b>{data.month}</b></span>
              <span>All time: <b>{data.all}</b></span>
            </div>
          </div>
          {(data.recent || []).length > 0 && (
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Recent visits (latest {data.recent.length})</h3>
              <div style={{ overflowX: 'auto' }}>
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Date &amp; time</th>
                      <th>Visitor</th>
                      <th>IP</th>
                      <th>Location / TZ</th>
                      <th>Device / Browser / OS</th>
                      <th>Page</th>
                      <th>Referrer</th>
                      <th>Screen</th>
                      <th>Lang</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent.map((v) => {
                      const geo = [v.city, v.region, v.country].filter(Boolean).join(', ')
                      const locText = geo ? (v.timezone ? `${geo} (${v.timezone})` : geo) : (v.timezone || '—')
                      return (
                        <tr key={v.visit_id}>
                          <td className="small muted">{v.created_at ? when(v.created_at) : '—'}</td>
                          <td><b>{v.viewer_name}</b></td>
                          <td className="small">{/^anon-/.test(v.ip_address || '') ? 'Not recorded' : <code>{v.ip_address || '—'}</code>}</td>
                          <td className="small">{locText}</td>
                          <td className="small">{[v.device_type, v.browser, v.os_name].filter(Boolean).join(' · ') || '—'}</td>
                          <td className="small">{v.path || '/'}</td>
                          <td className="small muted">{v.referrer || 'Direct'}</td>
                          <td className="small muted">{v.screen || '—'}{v.viewport ? ` (${v.viewport})` : ''}</td>
                          <td className="small muted">{v.language || '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function ProfileClicksAdmin() {
  const [range, setRange] = useState('all')
  const [data, err] = useLoad(() => get(`/admin/profile-clicks?range=${range}`), [range])
  const [openKey, setOpenKey] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailErr, setDetailErr] = useState('')
  const toggle = async (key) => {
    if (openKey === key) { setOpenKey(null); setDetail(null); return }
    setOpenKey(key); setDetail(null); setDetailErr('')
    try { setDetail(await get(`/admin/profile-clicks/${encodeURIComponent(key)}`)) } catch (e) { setDetailErr(e.message) }
  }
  if (err) return <Err>{err}</Err>
  const rows = data?.profiles || []
  return (
    <div className="stack">
      <div className="card spread">
        <div>
          <h2 style={{ margin: 0 }}>Profile views &amp; clicks</h2>
          <p className="muted small" style={{ margin: '.2rem 0 0' }}>Ranked by total clicks so you can highlight most viewed or top star profiles.</p>
        </div>
        <div className="row" style={{ gap: '.35rem' }}>
          {VISIT_RANGES.map(([v, l]) => (
            <button key={v} type="button" className={range === v ? 'small' : 'ghost small'} onClick={() => setRange(v)}>{l}</button>
          ))}
        </div>
      </div>
      {!data ? <Loading /> : (
        <>
          <div className="muted small">{data.total_clicks || 0} total clicks in this period</div>
          {rows.length === 0 ? (
            <p className="muted">No profile clicks recorded yet.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="admin-table">
                <thead><tr><th>Rank</th><th>Profile</th><th>Total clicks</th><th>Unique viewers</th><th>Last viewed</th><th>Details</th></tr></thead>
                <tbody>
                  {rows.map((p, i) => (
                    <tr key={p.profile_key}>
                      <td><b>{i < 3 ? `⭐ #${i + 1}` : `#${i + 1}`}</b></td>
                      <td><b>{p.profile_name}</b></td>
                      <td>{p.total_clicks}</td>
                      <td>{p.unique_viewers}</td>
                      <td className="small muted">{p.last_clicked_at ? when(p.last_clicked_at) : '—'}</td>
                      <td><button type="button" className="ghost small" onClick={() => toggle(p.profile_key)}>{openKey === p.profile_key ? 'Hide' : 'View clickers'}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {openKey && (
        <div className="card">
          <div className="spread">
            <h3 style={{ margin: 0 }}>Who clicked this profile</h3>
            <button type="button" className="ghost small" onClick={() => { setOpenKey(null); setDetail(null) }}>Close</button>
          </div>
          {detailErr && <Err>{detailErr}</Err>}
          {!detail ? (!detailErr && <Loading />) : (
            <div className="stack" style={{ marginTop: '.75rem', gap: '.4rem' }}>
              <p className="muted small" style={{ margin: 0 }}>{detail.total_clicks} clicks from {detail.unique_viewers} unique viewer{detail.unique_viewers === 1 ? '' : 's'}.</p>
              {(detail.viewers || []).map((v, idx) => (
                <div key={v.viewer_user_id || `anon-${idx}`} className="spread" style={{ borderBottom: '1px solid var(--line)', padding: '.4rem 0' }}>
                  <span><b>{v.viewer_name}</b>{!v.viewer_user_id && <span className="muted small"> (signed out)</span>}</span>
                  <span className="small"><b>{v.clicks}</b> {v.clicks === 1 ? 'click' : 'clicks'} · <span className="muted">{when(v.last_clicked_at)}</span></span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

const STATUS_COLOR = { active: '#15803d', suspended: '#b45309', banned: '#b91c1c', deleted: '#6b6976', paused: '#6b6976' }

// Every account of this app: search, filter, suspend, ban, change role, delete.
function Users({ Extra }) {
  const [open, setOpen] = useState(null)
  const [q, setQ] = useState('')
  const [filters, setFilters] = useState({ q: '', role: '', status: '', kind: '' })
  const [data, err, reload] = useLoad(() => post('/admin/users/search', filters), [filters.q, filters.role, filters.status, filters.kind])
  const act = useAction()
  const search = (e) => { e.preventDefault(); setFilters({ ...filters, q }) }
  const doIt = (msg, fn) => { if (window.confirm(msg)) act.run(async () => { await fn(); reload() }) }
  const name = (u) => u.display_name || u.email
  return (
    <div>
      <form className="card row" onSubmit={search}>
        <label style={{ flex: 1 }}>Search name or email<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. priya or @gmail.com" /></label>
        <label>Role
          <select value={filters.role} onChange={(e) => setFilters({ ...filters, role: e.target.value })}>
            <option value="">All</option>
            {(data?.roles || []).map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label>Data
          <select value={filters.kind} onChange={(e) => setFilters({ ...filters, kind: e.target.value })}>
            <option value="">Real + test</option><option value="real">Real people only</option><option value="fake">Test accounts only</option>
          </select>
        </label>
        <label>Status
          <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
            <option value="">All (not deleted)</option>
            {['active', 'suspended', 'banned', 'deleted'].map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>
        <button>Search</button>
      </form>
      <Err>{err || act.error}</Err>
      {!data ? <Loading /> : (
        <>
          <p className="muted small">{data.total} user{data.total === 1 ? '' : 's'} · <b>{data.real}</b> real · <b>{data.fake}</b> test{data.total > data.users.length ? ` · showing the newest ${data.users.length}` : ''}</p>
          <div style={{ overflowX: 'auto' }}>
            <table className="admin-table">
              <thead><tr><th>Name</th><th>Email</th><th>Data</th><th>Role</th><th>Gender · age</th><th>Joined</th><th>Last active</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.user_id}>
                    <td><b>{u.display_name || '—'}</b>{u.is_admin && <span className="tag">admin</span>}</td>
                    <td>{u.email}{u.phone_repeated && <span className="tag" title="An older account has the same mobile number">same mobile number as another account</span>}</td>
                    <td>
                      <button type="button" className={u.is_fake ? 'data-tag fake' : 'data-tag real'} title="Click to change" disabled={act.busy}
                        onClick={() => doIt(`Mark ${name(u)} as ${u.is_fake ? 'a REAL person' : 'a TEST account'}?`, () => post(`/admin/users/${u.user_id}/fake`, { is_fake: !u.is_fake }))}>
                        {u.is_fake ? 'Test' : 'Real'}
                      </button>
                    </td>
                    <td>
                      {u.is_admin || u.status === 'deleted' ? u.role : (
                        <select value={u.role} disabled={act.busy}
                          onChange={(e) => { const role = e.target.value; doIt(`Change ${name(u)} to ${role}?`, () => post(`/admin/users/${u.user_id}/role`, { role })) }}>
                          {data.roles.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                      )}
                    </td>
                    <td>{u.gender || '—'}{u.age ? ` · ${u.age}` : ''}</td>
                    <td className="small">{u.created_at ? when(u.created_at) : '—'}</td>
                    <td className="small">{u.last_active_at ? when(u.last_active_at) : '—'}</td>
                    <td><b style={{ color: STATUS_COLOR[u.status] || 'inherit' }}>{u.status}</b></td>
                    <td><div className="row" style={{ gap: '.3rem', flexWrap: 'nowrap' }}>
                      {Extra && <button className="small ghost" onClick={() => setOpen(u)}>View</button>}
                      {!u.is_admin && u.status !== 'deleted' && (
                        <>
                          {u.status !== 'active' && <button className="small" disabled={act.busy} onClick={() => doIt(`Reactivate ${name(u)}?`, () => post(`/admin/users/${u.user_id}/status`, { status: 'active' }))}>Activate</button>}
                          {u.status === 'active' && <button className="small ghost" disabled={act.busy} onClick={() => doIt(`Suspend ${name(u)}? They are signed out and cannot use the app until you reactivate them.`, () => post(`/admin/users/${u.user_id}/status`, { status: 'suspended' }))}>Suspend</button>}
                          {u.status !== 'banned' && <button className="small ghost" disabled={act.busy} onClick={() => doIt(`Ban ${name(u)} permanently? They cannot sign in again with this email.`, () => post(`/admin/users/${u.user_id}/status`, { status: 'banned' }))}>Ban</button>}
                          <button className="small ghost" disabled={act.busy} onClick={() => doIt(`Delete ${name(u)}'s account? This closes it and frees the email for a new sign-up. Use Ban if they should not come back.`, () => del(`/admin/users/${u.user_id}`))}>Delete</button>
                        </>
                      )}
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {open && Extra && (
        <Modal title={`${open.display_name || open.email} · ${open.email}`} onClose={() => setOpen(null)}>
          <div className="admin-wide"><Extra user={open} /></div>
        </Modal>
      )}
    </div>
  )
}

// Every admin change: who did it, when, from which IP, and what changed.
function AuditLog() {
  const [rows, err] = useLoad(() => get('/admin/audit'))
  if (err) return <Err>{err}</Err>
  if (!rows) return <Loading />
  if (!rows.length) return <p className="muted">No admin changes yet.</p>
  return (
    <div style={{ overflowX: 'auto' }}>
      <p className="small muted">Kept for every admin action: user status and role, credits, plans, refunds, payouts, settings. It can't be edited from here.</p>
      <table className="admin-table">
        <thead><tr><th>When</th><th>Admin</th><th>Action</th><th>On</th><th>Details</th><th>IP</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.audit_id}>
            <td className="small">{when(r.created_at)}</td><td className="small">{r.admin_email}</td>
            <td><b>{r.action}</b></td><td className="small">{r.target_type} {r.target_id ? String(r.target_id).slice(0, 8) : ''}</td>
            <td className="small" style={{ maxWidth: 360, wordBreak: 'break-word' }}>{r.detail && r.detail !== '{}' ? r.detail : ''}</td>
            <td className="small muted">{r.ip || ''}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

// Which services are running, and how many errors each had today.
function ServiceStatus({ onPick }) {
  const [rows, err, reload] = useLoad(() => get('/admin/errors/services'), [])
  return (
    <div style={{ marginBottom: '1rem' }}>
      <Err>{err}</Err>
      <div className="row" style={{ flexWrap: 'wrap', gap: '.5rem' }}>
        {(rows || []).map((r) => (
          <button key={r.service} type="button" className="ghost small" onClick={() => onPick(r.service)} title="Show this service's errors">
            <span aria-hidden="true" style={{ color: r.up ? '#1a8f4c' : '#c62828' }}>●</span> <b>{r.service.replace('-service', '')}</b>{' '}
            {r.up ? 'running' : 'NOT RUNNING'} · {r.errors_24h} error{r.errors_24h === 1 ? '' : 's'} in 24 h
          </button>
        ))}
        {rows && <button type="button" className="ghost small" onClick={reload}>Check again</button>}
      </div>
    </div>
  )
}

// Errors on the server (requests, background work, one service not reaching another) and in people's browsers, last 30 days.
function ErrorLog() {
  const [f, setF] = useState({ days: 3, source: '', q: '' })
  const [text, setText] = useState('')
  const [trace, setTrace] = useState('')   // a request id: only what happened in that one request, first thing first
  const [found, err] = useLoad(() => post('/admin/errors/search', trace ? { days: 30, source: '', q: trace } : f), [f, trace])
  const rows = trace && found ? [...found].reverse() : found
  const [open, setOpen] = useState(null)
  const search = (q) => { setText(q); setTrace(''); setF({ ...f, q }) }
  return (
    <div>
      <p className="muted small">What failed, where and why: on the server, in background work, and in people's browsers. Click a line for the details. If a customer gives you a reference, search for it here.</p>
      <ServiceStatus onPick={search} />
      <form className="row" onSubmit={(e) => { e.preventDefault(); search(text.trim()) }} style={{ marginBottom: '1rem', flexWrap: 'wrap' }}>
        <select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} aria-label="Server or browser">
          <option value="">Server and browser</option><option value="server">Server only</option><option value="browser">Browser only</option>
        </select>
        <select value={f.days} onChange={(e) => setF({ ...f, days: Number(e.target.value) })} aria-label="Days">
          {[1, 3, 7, 30].map((d) => <option key={d} value={d}>Last {d} day{d > 1 ? 's' : ''}</option>)}
        </select>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search message, page, service or reference" style={{ flex: 1, minWidth: 180 }} />
        <button>Search</button>
      </form>
      {trace && <p className="row" style={{ flexWrap: 'wrap' }}><b>One request from start to end ({trace.slice(0, 12)}). The first line is usually the cause.</b>
        <button type="button" className="ghost small" onClick={() => setTrace('')}>Back to all errors</button></p>}
      <Err>{err}</Err>
      {!rows ? <Loading /> : !rows.length ? <p className="muted">No errors. 🎉</p> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="admin-table">
            <thead><tr><th>When</th><th>Where</th><th>Error</th><th>Page / API</th><th>Request</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.error_id} onClick={() => setOpen(open === r.error_id ? null : r.error_id)} style={{ cursor: 'pointer', verticalAlign: 'top' }}>
                <td className="small" style={{ whiteSpace: 'nowrap' }}>{when(r.created_at)}</td>
                <td className="small"><span className="tag">{r.source}</span> {r.service}</td>
                <td className="small" style={{ maxWidth: 420 }}>
                  <b className={r.level === 'error' ? 'warn' : ''}>{r.message}</b>
                  {open === r.error_id && (<>
                    {r.detail && <pre style={{ whiteSpace: 'pre-wrap', fontSize: '.72rem', maxHeight: 300, overflow: 'auto', background: 'var(--bg)', padding: '.5rem', borderRadius: 8 }}>{r.detail}</pre>}
                    <div className="muted">User {r.user_id || '-'} · {r.user_agent || ''}</div>
                  </>)}
                </td>
                <td className="small">{r.method} {r.path}{r.status ? ` → ${r.status}` : ''}</td>
                <td className="small"><code>{(r.request_id || '').slice(0, 12)}</code>
                  {!trace && (r.request_id || '').length > 7 && <div><button type="button" className="ghost small" onClick={(e) => { e.stopPropagation(); setTrace(r.request_id) }}>Whole request</button></div>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}


// People who asked to delete their account. Their account is already deactivated (signed out, hidden, can't sign in).
// Only an admin deletes it: name, photos and profile text are erased; booking and payment records stay, without the name.
function DeletionRequests() {
  const [status, setStatus] = useState('pending')
  const [rows, err, reload] = useLoad(() => get(`/admin/deletion-requests?status=${status}`), [status])
  const act = useAction()
  const go = (r, how) => {
    const q = how === 'delete'
      ? `Delete ${r.email} for good? Their name, photos and profile text are erased. This can't be undone.`
      : `Restore ${r.email}? Their account works again and they get an email.`
    if (window.confirm(q)) act.run(async () => { await post(`/admin/deletion-requests/${r.user_id}/${how}`); reload() })
  }
  return (
    <div className="card stack">
      <p className="small muted" style={{ margin: 0 }}>These people asked to delete their account. It is deactivated while you review. Delete within 7 days (the
        person was told so), or restore it if they changed their mind or the request wasn't theirs.</p>
      <div className="row"><select value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="pending">Waiting for review</option><option value="deleted">Deleted</option><option value="restored">Restored</option>
      </select></div>
      <Err>{err || act.error}</Err>
      {!rows ? <Loading /> : !rows.length ? <p className="muted">Nothing here.</p> : (
        <table className="admin-table"><thead><tr><th>Person</th><th>Asked</th><th>Reason</th><th>{status === 'pending' ? 'Before deleting' : 'Done'}</th><th /></tr></thead>
          <tbody>{rows.map((r) => {
            const days = Math.floor((Date.now() - new Date(r.requested_at).getTime()) / 86400000)
            return (
              <tr key={r.user_id}>
                <td><b>{r.display_name || '—'}</b><div className="small muted">{r.email} · {r.role}</div></td>
                <td>{when(r.requested_at)}{status === 'pending' && <div className={days >= 7 ? 'small warn' : 'small muted'}>{days} day{days === 1 ? '' : 's'} ago</div>}</td>
                <td className="small">{r.reason || <span className="muted">—</span>}</td>
                <td className="small">{status === 'pending'
                  ? (r.blockers?.length ? <span className="warn">{r.blockers.join(' ')}</span> : <span className="ok">Nothing open</span>)
                  : when(r.decided_at)}</td>
                <td>{status === 'pending' && <div className="row">
                  <button className="small danger" disabled={act.busy || r.blockers?.length > 0} onClick={() => go(r, 'delete')}>Delete for good</button>
                  <button className="small ghost" disabled={act.busy} onClick={() => go(r, 'restore')}>Restore</button>
                </div>}</td>
              </tr>
            )
          })}</tbody></table>
      )}
    </div>
  )
}
