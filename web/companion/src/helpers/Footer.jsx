// The footer of the helper marketplace: the booking band, balanced columns, how to reach us, and one line of legal links.
// The kinds of service come from Admin → Services & prices, the email from Admin → Website settings.
import { Link, useLocation } from 'react-router-dom'
import { BrandLogo } from '@shared/site/Logo.jsx'
import TextSize from '@shared/TextSize.jsx'
import { brandSettings } from '@shared/brand.js'
import { askConsent } from '@shared/consent.js'
import { useMenu } from './ServicesMenu.jsx'
import { contactEmail } from './content.js'
import './helpers.css'

export default function Footer({ site }) {
  const cat = useMenu()
  const { pathname } = useLocation()
  const kinds = Object.entries(cat?.categories || {}).filter(([key]) => key !== 'business' && cat.services.some((s) => s.category === key))
  const { support_phone: phone, support_whatsapp: whatsapp } = brandSettings()
  const email = contactEmail()
  const columns = [
    [site.footerServices || 'Services', [...kinds.map(([key, name]) => [`/our-services?kind=${key}`, name]), ['/our-services', site.footerServices ? 'All work and prices' : 'All services']]],
    ['Company', site.footerCompany],
    ['Work with us', site.footerWork],
  ]
  // a link to the page you are on goes to the top of it (or to its part of the page), instead of doing nothing
  const go = (e) => {
    const a = e.target.closest('a[href]')
    if (!a || a.origin !== window.location.origin || a.pathname !== pathname) return
    const part = a.hash && document.getElementById(a.hash.slice(1))
    if (part) part.scrollIntoView(); else window.scrollTo(0, 0)
  }
  return (
    <footer className="ft" onClick={go}>
      <div className="lp-wrap">
        <div className="ft-band">
          {site.footerBand
            ? <><div><b>{site.footerBand[0]}</b><span>{site.footerBand[1]}</span></div><Link to={site.footerBand[2]} className="ft-go">{site.footerBand[3]} →</Link></>
            : <><div><b>Life is better with {site.brand}</b><span>Your trusted helper, always by your side.</span></div><Link to="/book" className="ft-go">Book a helper →</Link></>}
        </div>
        <div className="ft-grid">
          <div className="ft-about">
            <Link to="/" aria-label={site.brand}><BrandLogo brand={site.brand} /></Link>
            <p>{site.footerTagline}</p>
          </div>
          {columns.map(([title, links]) => (
            <nav key={title} aria-label={title}><b>{title}</b>{links.map(([to, label]) => <Link key={to} to={to}>{label}</Link>)}</nav>
          ))}
          <div className="ft-contact">
            <b>Contact us</b>
            <a href={`mailto:${email}`}>{email}</a>
            {phone && <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a>}
            {whatsapp && <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
            <Link to="/contact">Send us a message</Link>
          </div>
        </div>
        <div className="ft-end">
          <span>© {new Date().getFullYear()} {site.brand}. For people aged 18 and over.</span>
          <nav aria-label="Legal"><Link to="/legal/terms">Terms</Link><Link to="/legal/privacy">Privacy</Link><Link to="/legal/grievance">Grievance officer</Link><button type="button" className="cookie-again" onClick={askConsent}>Cookie choice</button></nav>
          <TextSize />
        </div>
      </div>
    </footer>
  )
}
