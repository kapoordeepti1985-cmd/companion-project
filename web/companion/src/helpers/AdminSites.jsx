// Admin → Websites: several brand websites, each with its own database (accounts, services, wallets,
// settings) and look. The switcher at the top of Admin picks the website the whole admin panel works on.
import { useEffect, useState } from 'react'
import { adminSite, get, post, put, setAdminSite } from '@shared/api.js'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import './helpers.css'

const COLOR_LABELS = { brand: 'Main colour', brand2: 'Second colour (gradients)', bg: 'Page background', card: 'Cards', text: 'Text', muted: 'Grey text', line: 'Lines and borders' }
const DEFAULTS = { brand: '#0b5fd0', brand2: '#0a4bb0', bg: '#ffffff', card: '#ffffff', text: '#101a3f', muted: '#55607d', line: '#e2e8f4' }

export function SiteSwitcher() {
  const [d] = useLoad(() => get('/admin/sites'))
  if (!d || d.sites.length < 2) return null
  const cur = adminSite() || 'here'
  const label = (k) => d.sites.find((s) => s.site_key === k)?.label || k
  return (
    <div className="card row" style={{ marginBottom: '1rem', justifyContent: 'space-between', flexWrap: 'wrap' }}>
      <span><b>Managing:</b> {cur === 'here' ? 'this website' : label(cur)} <span className="small muted">· users, tasks, services, prices, money and settings below are this website's own</span></span>
      <select value={cur} onChange={(e) => { setAdminSite(e.target.value === 'here' ? '' : e.target.value); window.location.reload() }}>
        <option value="here">This website (the address you're on)</option>
        {d.sites.map((s) => <option key={s.site_key} value={s.site_key}>{s.label}{s.active ? '' : ' (off)'}</option>)}
      </select>
    </div>
  )
}

export function SitesTab() {
  const [d, err, reload] = useLoad(() => get('/admin/sites'))
  const [edit, setEdit] = useState(null)
  const [adding, setAdding] = useState(false)
  if (err) return <Err>{err}</Err>
  if (!d) return <Loading />
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>Each business has its <b>own data</b>, in its own schema of the database (<code>site_name.users</code>, <code>site_name.tasks</code>…): its own accounts, services and prices, helpers, tasks, wallets and website settings. Here you set its addresses and its look. To manage what's inside a website, pick it in the "Managing" box at the top of Admin.</p>
      <div className="row"><button onClick={() => setAdding(true)}>Add a website</button></div>
      {d.sites.map((s) => (
        <div key={s.site_key} className="card stack">
          <div className="spread">
            <b>{s.label}</b>
            <span className="small muted">{s.site_key === 'main' ? 'Main website (schema public)' : s.db_name ? `Own database ${s.db_name}` : `Schema ${s.schema_name}`}{s.layout ? ` · design: ${s.layout}` : ''}{s.test_site ? ' · 🧪 test website' : ''}{s.active ? '' : ' · switched off'}</span>
          </div>
          <div className="small">{s.domains.length ? s.domains.map((x) => <code key={x} style={{ marginRight: '.5rem' }}>{x}</code>) : <span className="muted">{s.site_key === 'main' ? 'Every address not used by another website' : 'No address yet'}</span>}</div>
          <div className="row">
            {Object.entries({ ...DEFAULTS, ...s.colors }).slice(0, 3).map(([k, v]) => <span key={k} title={k} style={{ width: 22, height: 22, borderRadius: 6, background: v, border: '1px solid var(--line)' }} />)}
            <span className="small muted">{s.font_body !== 'System' ? s.font_body : 'Default font'}{s.custom_css ? ' · extra CSS' : ''}</span>
          </div>
          <div className="row">
            <button className="ghost small" onClick={() => setEdit(s)}>Addresses and look</button>
            <a className="small" href={`/?site_preview=${s.site_key}`} target="_blank" rel="noreferrer">Preview the look ↗</a>
          </div>
        </div>
      ))}
      {adding && <NewSite onClose={() => setAdding(false)} onDone={() => window.location.reload()} />}
      {edit && <SiteEdit s={edit} fonts={d.fonts} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload() }} />}
      <div className="card small muted">
        <b>Putting a new address online</b>
        <ol style={{ margin: '.4rem 0 0', paddingLeft: '1.2rem' }}>
          <li>Buy the domain and point it at the server: an <b>A record</b> to the server's public IP (and the same for www).</li>
          <li>Add the domain to the website here.</li>
          <li>Open it in a browser. The server gets its free HTTPS certificate by itself within a minute (only for addresses listed here).</li>
        </ol>
      </div>
    </div>
  )
}

// Admin → Websites → Design: which home page and menus the website shows
const LAYOUTS = [
  ['', 'Follow Admin → Features ("New home page")'],
  ['helpers', 'Helpers marketplace (TimBuckDo-style): services with prices, booking, staff for business with a quote form'],
  ['care', 'Parent care: visits for elderly parents, regular visits by request, call-back form'],
  ['companion', 'Companion website (the old design; its risky parts stay off in Admin → Features)'],
]
function LayoutPicker({ value, onChange }) {
  return (
    <label>Design
      <select value={value || ''} onChange={(e) => onChange(e.target.value || null)}>{LAYOUTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      {value === 'companion' && <span className="small" style={{ color: 'var(--bad)' }}>⚠️ Legal risk: companion booking, paid chat and companion pages stay switched off unless you turn them on in Admin → Features.</span>}
    </label>
  )
}

function NewSite({ onClose, onDone }) {
  const [f, setF] = useState({ site_key: '', label: '', domains: '', own_database: false, layout: 'helpers', test_site: false })
  const act = useAction()
  return (
    <Modal title="Add a website" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); act.run(async () => { await post('/admin/sites', { site_key: f.site_key, label: f.label, domains: f.domains.split(/[\s,]+/).filter(Boolean), own_database: f.own_database, layout: f.layout, test_site: f.test_site }); onDone() }) }}>
        <label>Brand name<input required minLength={2} maxLength={60} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value, site_key: f.site_key || '' })} placeholder="e.g. Pet Pals" /></label>
        <label>Short name (small letters, digits, _; can't change later)<input required pattern="[a-z][a-z0-9_]{1,30}" value={f.site_key} onChange={(e) => setF({ ...f, site_key: e.target.value.toLowerCase() })} placeholder="e.g. petpals" /></label>
        <label>Addresses (optional now; comma or space between them)<input value={f.domains} onChange={(e) => setF({ ...f, domains: e.target.value })} placeholder="petpals.in" /></label>
        <LayoutPicker value={f.layout} onChange={(v) => setF({ ...f, layout: v })} />
        <label className="row small"><input type="checkbox" checked={f.own_database} onChange={(e) => setF({ ...f, own_database: e.target.checked })} /> Its own database (only for a very big business; uses more server connections)</label>
        <label className="row small"><input type="checkbox" checked={f.test_site} onChange={(e) => setF({ ...f, test_site: e.target.checked })} /> Test website: pretend payments with any card number, only admins can sign in, and a test helper is ready. It can't become a real website later.</label>
        <p className="small muted" style={{ margin: 0 }}>The website gets its own, empty data (schema <code>site_{f.site_key || 'name'}</code>), with the built-in services and the default feature switches. Its accounts are separate from your other websites.</p>
        <button disabled={act.busy}>{act.busy ? 'Creating…' : 'Create the website'}</button>
        <Err>{act.error}</Err>
      </form>
    </Modal>
  )
}

function SiteEdit({ s, fonts, onClose, onSaved }) {
  const [f, setF] = useState({ label: s.label, domains: s.domains.join(', '), colors: { ...DEFAULTS, ...s.colors }, font_body: s.font_body, font_heading: s.font_heading,
    radius: s.radius ?? '', dark_mode: s.dark_mode, custom_css: s.custom_css, active: s.active, layout: s.layout || null })
  const act = useAction()
  // fonts for the preview box only (the rest of the admin page keeps its look)
  useEffect(() => {
    const fs = [...new Set([f.font_body, f.font_heading].filter((x) => x && x !== 'System'))]
    document.getElementById('site-preview-fonts')?.remove()
    if (!fs.length) return undefined
    const l = document.createElement('link')
    l.id = 'site-preview-fonts'; l.rel = 'stylesheet'
    l.href = `https://fonts.googleapis.com/css2?${fs.map((x) => `family=${encodeURIComponent(x)}:wght@400;700`).join('&')}&display=swap`
    document.head.appendChild(l)
    return () => l.remove()
  }, [f.font_body, f.font_heading])
  const font = (x) => (x && x !== 'System' ? `'${x}', system-ui, sans-serif` : undefined)
  const r = f.radius === '' ? undefined : +f.radius
  const save = (e) => {
    e.preventDefault()
    act.run(async () => {
      const colors = Object.fromEntries(Object.entries(f.colors).filter(([k, v]) => v && v.toLowerCase() !== DEFAULTS[k]))
      await put(`/admin/sites/${s.site_key}`, { label: f.label, domains: f.domains.split(/[\s,]+/).filter(Boolean), colors, font_body: f.font_body, font_heading: f.font_heading,
        radius: f.radius === '' ? null : +f.radius, dark_mode: f.dark_mode, custom_css: f.custom_css, active: f.active, layout: f.layout })
      onSaved()
    })
  }
  return (
    <Modal title={`${s.label}: addresses and look`} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <label>Brand name in Admin<input required minLength={2} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></label>
        <label>Addresses<input value={f.domains} onChange={(e) => setF({ ...f, domains: e.target.value })} placeholder="petpals.in, petpals.co.in" /></label>
        <LayoutPicker value={f.layout} onChange={(v) => setF({ ...f, layout: v })} />
        <div className="hm-grid" style={{ marginTop: 0, gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
          {Object.keys(DEFAULTS).map((k) => (
            <label key={k} className="small">{COLOR_LABELS[k]}<input type="color" value={f.colors[k]} onChange={(e) => setF({ ...f, colors: { ...f.colors, [k]: e.target.value } })} style={{ width: '100%', height: 36, padding: 0 }} /></label>
          ))}
        </div>
        <div className="row">
          <label>Text font<select value={f.font_body} onChange={(e) => setF({ ...f, font_body: e.target.value })}>{fonts.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Heading font<select value={f.font_heading} onChange={(e) => setF({ ...f, font_heading: e.target.value })}>{fonts.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Corner rounding (px)<input type="number" min={0} max={40} value={f.radius} placeholder="default" onChange={(e) => setF({ ...f, radius: e.target.value })} style={{ width: 100 }} /></label>
          <label>Dark mode<select value={f.dark_mode} onChange={(e) => setF({ ...f, dark_mode: e.target.value })}><option value="auto">Follow the visitor's device</option><option value="off">Always light</option></select></label>
        </div>
        <div className="card stack" style={{ background: f.colors.bg, color: f.colors.text, borderColor: f.colors.line, fontFamily: font(f.font_body) }}>
          <span className="small" style={{ color: f.colors.muted }}>Preview</span>
          <h3 style={{ margin: 0, fontFamily: font(f.font_heading) }}>Too much on your plate? <span style={{ background: `linear-gradient(120deg, ${f.colors.brand}, ${f.colors.brand2})`, WebkitBackgroundClip: 'text', color: 'transparent' }}>Get a verified helper.</span></h3>
          <div className="card" style={{ background: f.colors.card, borderColor: f.colors.line, borderRadius: r !== undefined ? r * 1.5 : undefined }}><b>Dog walking</b><div style={{ color: f.colors.muted }} className="small">A walk, water and a short report</div><b style={{ color: f.colors.brand }}>₹99</b></div>
          <div className="row"><button type="button" style={{ background: f.colors.brand, borderColor: f.colors.brand, color: '#fff', borderRadius: r, fontFamily: 'inherit' }}>Book a helper</button><button type="button" style={{ background: f.colors.card, color: f.colors.text, borderColor: f.colors.line, borderRadius: r, fontFamily: 'inherit' }}>Become a helper</button></div>
        </div>
        <label>Extra CSS (optional, for anything else)<textarea rows={5} maxLength={20000} value={f.custom_css} onChange={(e) => setF({ ...f, custom_css: e.target.value })} placeholder=".hm-hero { background: #f5fff7; }" style={{ fontFamily: 'ui-monospace, monospace' }} /></label>
        <p className="small muted" style={{ margin: 0 }}>For safety, extra CSS can't load anything from other websites (@import or url() to another site). Pictures must be on this website.</p>
        {s.site_key !== 'main' && <label className="row"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Website switched on (off: its addresses show the main website; its data is kept)</label>}
        <div className="row">
          <button disabled={act.busy}>Save</button>
          <a className="small" href={`/?site_preview=${s.site_key}`} target="_blank" rel="noreferrer">Preview saved look ↗</a>
        </div>
        <Err>{act.error}</Err>
      </form>
    </Modal>
  )
}
