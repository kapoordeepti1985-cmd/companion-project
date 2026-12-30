import TextSize from '../TextSize.jsx'
import LangPicker from '../i18n/LangPicker.jsx'
import { tr } from '../i18n/index.js'
import SupportButton from '../SupportButton.jsx'
import { BrandLogo } from './Logo.jsx'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useAuth } from '../auth.jsx'
import { ASK, askConsent, detailsAllowed, readConsent, saveConsent } from '../consent.js'
import '../landing.css'

// Sets the browser title and the search-engine description for a page.
export function useMeta(english, about) {
  const title = tr(english)
  const description = tr(about)
  useEffect(() => {
    document.title = title
    let m = document.querySelector('meta[name="description"]')
    if (!m) { m = document.createElement('meta'); m.name = 'description'; document.head.appendChild(m) }
    if (description) m.content = description
  }, [title, description])
}

// Header, footer and scroll handling shared by every public page.
export default function SiteLayout({ site, children }) {
  const { user } = useAuth()
  const { pathname, hash } = useLocation()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    setOpen(false)
    if (!hash) { window.scrollTo(0, 0); return undefined }
    const show = () => document.getElementById(hash.slice(1))?.scrollIntoView()
    show()
    // what loads above it moves that part of the page down: stay on it for a moment, unless the visitor scrolls
    const grow = new ResizeObserver(show)
    const stop = () => grow.disconnect()
    grow.observe(document.body)
    const hands = ['wheel', 'touchstart', 'pointerdown', 'keydown']
    hands.forEach((e) => window.addEventListener(e, stop, { once: true, passive: true }))
    const timer = setTimeout(stop, 3000)
    return () => { stop(); clearTimeout(timer); hands.forEach((e) => window.removeEventListener(e, stop)) }
  }, [pathname, hash])
  return (
    <div className="lp">
      {site.ticker && (
        <div className="lp-ticker" aria-label="Announcements">
          <div className="lp-ticker-track">
            {[0, 1].map((k) => <span key={k} aria-hidden={k === 1}>{site.ticker.map((t) => <em key={t}>{t}</em>)}</span>)}
          </div>
        </div>
      )}
      <header className="lp-nav">
        <div className="lp-wrap lp-nav-in">
          <Link to="/" className="lp-logo" aria-label={site.brand}><BrandLogo brand={site.brand} tagline={site.tagline} /></Link>
          <nav className={open ? 'lp-links open' : 'lp-links'}>
            {site.nav.map(([to, label]) => site.navMenus?.[to] ? <NavDrop key={to} to={to} label={label} Menu={site.navMenus[to]} /> : to.includes('#') ? <Link key={to} to={to}>{label}</Link> : <NavLink key={to} to={to} end={to === '/'}>{label}</NavLink>)}
            {!user && <Link to="/signin" className="lp-links-signin">Sign in</Link>}
            {site.InstallButton && <site.InstallButton menu />}
          </nav>
          {site.workLink && <Link to={site.workLink[0]} className="lp-work">{site.workLink[1]}</Link>}
          {user
            ? <Link to="/" className="lp-btn lp-btn-sm">Open app</Link>
            : <><Link to="/signin" className="lp-signin">Sign in</Link><Link to={site.home.ctas[0][0]} className="lp-btn lp-btn-sm">{site.registerIcon}{site.registerLabel || 'Join free'}</Link></>}
          {!site.quietHeader && <TextSize />}
          {site.InstallButton && <site.InstallButton />}
          <LangPicker />
          <button className="lp-burger" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>☰</button>
        </div>
        {site.workLink && <Link to={site.workLink[0]} className="lp-work-strip">{site.workLink[2]} <b>{site.workLink[1]} →</b></Link>}
      </header>
      <main>{children}</main>
      <SupportButton brand={site.brand} />
      {site.Footer ? <site.Footer site={site} /> : <SiteFooter site={site} />}
      <CookieConsent />
    </div>
  )
}

// A menu entry with a drop-down (site.navMenus: { '/page': Menu }). It opens on mouse-over; the arrow button opens it
// by touch or keyboard. On a phone it unfolds inside the ☰ menu.
function NavDrop({ to, label, Menu }) {
  const [open, setOpen] = useState(false)
  const timer = useRef(null)
  const { pathname } = useLocation()
  const later = (value, ms) => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(value), ms) }
  const wide = (e) => e.pointerType === 'mouse' && window.matchMedia('(min-width: 1121px)').matches
  useEffect(() => { setOpen(false) }, [pathname])
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <div className={open ? 'lp-drop open' : 'lp-drop'}
      onPointerEnter={(e) => wide(e) && later(true, 80)} onPointerLeave={(e) => wide(e) && later(false, 250)}
      onKeyDown={(e) => { if (e.key === 'Escape' && open) { setOpen(false); e.currentTarget.querySelector('button').focus() } }}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <NavLink to={to}>{label}</NavLink>
      <button type="button" aria-expanded={open} aria-label={`Show all: ${label}`} onClick={() => { clearTimeout(timer.current); setOpen(!open) }}>
        <svg viewBox="0 0 12 8" width="12" height="8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1 1.5l5 5 5-5" /></svg>
      </button>
      <div className="lp-drop-panel" hidden={!open}><Menu open={open} onPick={() => setOpen(false)} /></div>
    </div>
  )
}

// Cookie choice banner.
function CookieConsent() {
  const [choice, setChoice] = useState(readConsent)
  const [custom, setCustom] = useState(false)
  const [analytics, setAnalytics] = useState(false)
  useEffect(() => {
    const ask = () => { setAnalytics(detailsAllowed()); setChoice(null) }
    window.addEventListener(ASK, ask)
    return () => window.removeEventListener(ASK, ask)
  }, [])
  if (choice) return null
  const save = (c) => setChoice(saveConsent(c))
  return (
    <div className="lp-cookie" role="dialog" aria-label="Cookie preferences">
      <div className="lp-cookie-head">
        <span className="lp-cookie-ico" aria-hidden="true">🛡️</span>
        <div>
          <h3>Your privacy, your choice</h3>
          <p>We use essential cookies to keep you signed in. We count visits without your name. If you accept, we also record who you are, your IP address, device and place. We never sell your data.</p>
        </div>
      </div>
      {custom && (
        <div className="lp-cookie-opts">
          <label><span>Essential<small>Sign-in, security and your settings. Always on.</small></span><input type="checkbox" checked disabled /></label>
          <label><span>Visit details<small>Your name if signed in, IP address, device and place, to improve the site.</small></span><input type="checkbox" checked={analytics} onChange={(e) => setAnalytics(e.target.checked)} /></label>
        </div>
      )}
      <div className="lp-cookie-btns">
        {custom
          ? <button className="lp-cookie-all" onClick={() => save({ essential: true, analytics })}>Save my choice</button>
          : <button className="lp-cookie-all" onClick={() => save({ essential: true, analytics: true })}>Accept all</button>}
        <button className="lp-cookie-ess" onClick={() => save({ essential: true, analytics: false })}>Essential only</button>
        {!custom && <button className="lp-cookie-link" onClick={() => setCustom(true)}>Customise</button>}
      </div>
    </div>
  )
}

function SiteFooter({ site }) {
  return (
    <footer className="lp-foot">
      <div className="lp-wrap lp-foot-grid">
        <div>
          <Link to="/" className="lp-logo" aria-label={site.brand}><BrandLogo brand={site.brand} /></Link>
          <p>{site.footerTagline}</p>
          <p className="lp-small">18+ only. © {new Date().getFullYear()} {site.brand}.</p>
          <button type="button" className="cookie-again" onClick={askConsent}>Cookie choice</button>
          {site.quietHeader && <TextSize />}
        </div>
        {site.footerColumns.map(([title, links]) => (
          <nav key={title}>
            <b>{title}</b>
            {links.map(([to, label]) => <Link key={to} to={to}>{label}</Link>)}
          </nav>
        ))}
      </div>
    </footer>
  )
}

// A plain page heading block used by the inner pages.
export function PageHead({ eyebrow, title, lead, photo, children }) {
  return (
    <section className={photo ? 'lp-pagehead lp-pagehead-photo' : 'lp-pagehead'}>
      {photo && <img className="lp-pagehead-img" src={`https://images.unsplash.com/${photo}?auto=format&fit=crop&w=1800&q=70`} alt="" />}
      <div className="lp-wrap lp-narrow lp-pagehead-in">
        {eyebrow && <p className="lp-pill"><span className="lp-dot" />{eyebrow}</p>}
        <h1 className="lp-h1 lp-h1-sm">{title}</h1>
        {lead && <p className="lp-sub">{lead}</p>}
        {children}
      </div>
    </section>
  )
}

export function CtaBand({ title, text, to, label, photo }) {
  return (
    <section className={photo ? 'lp-final lp-final-has' : 'lp-final'}>
      {photo && <img className="lp-final-img" src={`https://images.unsplash.com/${photo}?auto=format&fit=crop&w=1800&q=70`} alt="" loading="lazy" />}
      <div className="lp-wrap lp-narrow lp-final-in">
        <h2 className="lp-h2">{title}</h2>
        {text && <p className="lp-lead">{text}</p>}
        <Link to={to} className="lp-btn lp-btn-light">{label} →</Link>
      </div>
    </section>
  )
}
