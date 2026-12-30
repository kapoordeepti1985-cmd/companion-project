// The website while we are only hiring helpers (Admin → Helpers by area): the homepage and the page with all the work
// and its prices. The words are in hiring.js; services and prices come from Admin → Services & prices.
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import SiteLayout, { useMeta } from '@shared/site/Layout.jsx'
import { post } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { brandSettings, payOnline } from '@shared/brand.js'
import { howLong, rupees } from '@shared/format.js'
import { CheckedForm } from '@shared/form.jsx'
import { PincodeInput } from '@shared/pincode.jsx'
import { Err, useAction } from '@shared/ui.jsx'
import { categoryPhoto, contactEmail, forPayMode, photoUrl, servicePhoto, servicesPhoto } from './content.js'
import { hiringHome, hiringSlides, JOIN, joinFor } from './hiring.js'
import { useCatalogue } from './HelperSite.jsx'
import HeroSlider from './HeroSlider.jsx'
import { CATEGORY_ICONS, Icon } from './icons.jsx'
import './helpers.css'

const Heading = ({ children }) => <h2 className="hp-h2"><span>{children}</span></h2>
const kindsOf = (cat) => Object.entries(cat?.categories || {}).filter(([key]) => cat.services.some((s) => s.category === key))
const per = (s) => (s.price_type === 'hourly' ? 'an hour' : 'a job')
const work = (key) => (key ? `/our-services?kind=${key}` : '/our-services')

export function HiringHome({ site }) {
  return <SiteLayout site={site}><Home site={site} /></SiteLayout>
}

function Home({ site }) {
  const c = forPayMode(hiringHome, payOnline())
  useMeta(`${site.brand} — ${c.titleTag}`, c.sub)
  const [cat] = useCatalogue()
  const [more, setMore] = useState(false)
  const kinds = kindsOf(cat)
  const least = (key) => cat.services.filter((s) => s.category === key).reduce((a, s) => (a && a.price_paise <= s.price_paise ? a : s), null)
  return (
    <>
      <HeroSlider catalogue={cat} points={c.points} slides={hiringSlides} label="Work you can do"
        toKind={(key) => (key ? work(key) : JOIN)} toService={(s) => work(s.category)} />

      <section className="hp-sec" id="services">
        <div className="lp-wrap hp-wide">
          <Heading>Work and Prices</Heading>
          <div className="hp-cards" style={{ '--n': kinds.length || 6 }}>
            {!cat && [0, 1, 2, 3, 4, 5].map((k) => <span key={k} className="hp-card hp-wait" />)}
            {kinds.map(([key, name]) => (
              <Link key={key} to={work(key)} className="hp-card">
                <img src={categoryPhoto(key, 480, 300)} alt="" loading="lazy" />
                <span className="hp-ico" aria-hidden="true">{CATEGORY_ICONS[key]}</span>
                <b>{key === 'business' ? 'Business shifts' : name}</b>
                <small>From {rupees(least(key).price_paise)} {per(least(key))}</small>
                <span className="hp-arrow" aria-hidden="true">→</span>
              </Link>
            ))}
          </div>
          <p className="os-note">Your work isn't here? <Link to={joinFor('other')}>Choose "Other" and tell us what you do</Link>.</p>
        </div>
      </section>

      <div className="lp-wrap hp-wide" id="trust">
        <div className="hp-band">
          <ul>{c.band.map(([icon, text]) => <li key={text}><Icon name={icon} />{text}</li>)}</ul>
          <p>{c.motto} <Icon name="heart" /></p>
        </div>
      </div>

      <section className="hp-sec" id="how">
        <div className="lp-wrap">
          <Heading>How to Join</Heading>
          <ol className="hp-how">{c.steps.map(([t, x], n) => <li key={t}><span>{n + 1}</span><b>{t}</b><p>{x}</p></li>)}</ol>
          <p className="hr-go"><Link to={JOIN} className="lp-btn">Join as a helper →</Link></p>
        </div>
      </section>

      <section className="hp-sec" id="needs">
        <div className="lp-wrap">
          <Heading>What You Need</Heading>
          <ul className="hr-needs">{c.needs.map(([t, x]) => <li key={t}><Icon name="circle-check" /><div><b>{t}</b><p>{x}</p></div></li>)}</ul>
        </div>
      </section>

      <section className="hp-sec" id="faq">
        <div className="lp-wrap lp-narrow">
          <Heading>Questions</Heading>
          <div>{c.faq.slice(0, more ? undefined : 7).map(([q, a]) => <details key={q} className="lp-faq"><summary>{q}</summary><p>{a}</p></details>)}</div>
          {!more && <button type="button" className="hp-more" onClick={() => setMore(true)}>More questions</button>}
        </div>
      </section>

      <ContactBand />
    </>
  )
}

function ContactBand() {
  const { support_phone: phone, support_whatsapp: whatsapp } = brandSettings()
  return (
    <section className="hp-sec" id="contact">
      <div className="lp-wrap lp-narrow">
        <Heading>Contact Us</Heading>
        <div className="hr-contact">
          <p>A question before you join? Write to us, and a real person answers.</p>
          <div>
            <Link to="/contact" className="lp-btn">Send us a message</Link>
            <a href={`mailto:${contactEmail()}`}>{contactEmail()}</a>
            {phone && <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a>}
            {whatsapp && <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
          </div>
          <small>Looking for a helper? Booking opens soon, area by area. <Link to="/contact?topic=booking">Tell us your pincode</Link>.</small>
        </div>
      </div>
    </section>
  )
}

function WorkTile({ s, fee }) {
  const cut = Math.round(s.price_paise * fee / 100)
  const facts = [s.price_type === 'hourly' ? s.min_hours > 1 && `At least ${s.min_hours} hours` : howLong(s.duration_minutes), s.needs_badge && 'Needs an ID and police check'].filter(Boolean)
  return (
    <article className="os-card">
      <img src={servicePhoto(s, 640, 360)} alt="" loading="lazy" />
      <div className="os-in">
        <h2>{s.name}</h2>
        <p className="hr-price"><b>{rupees(s.price_paise)}</b> {per(s)}{fee > 0 && <span>You earn {rupees(s.price_paise - cut)}</span>}</p>
        {!s.for_business && <p>Set your own price from {rupees(s.min_price_paise)} to {rupees(s.max_price_paise)}.</p>}
        {facts.length > 0 && <p>{facts.join('. ').replace('. about', '. About').replace(/^a/, 'A').replace(/^u/, 'U')}.</p>}
        <div className="os-foot"><Link to={joinFor(s.slug)} className="os-book" aria-label={`Join for ${s.name}`}>Join for this work →</Link></div>
      </div>
    </article>
  )
}

export function HiringServices({ site }) {
  useMeta(`Work and prices — ${site.brand}`, 'The work you can do as a helper, and what each service pays.')
  const [cat, err] = useCatalogue()
  const [params, setParams] = useSearchParams()
  const setKind = (key) => setParams(key ? { kind: key } : {}, { replace: true })
  if (err) return <div className="lp-wrap lp-sec"><p>{err}</p></div>
  const kinds = kindsOf(cat)
  const kind = kinds.some(([key]) => key === params.get('kind')) ? params.get('kind') : ''
  const list = kinds.flatMap(([key]) => (kind && kind !== key ? [] : cat.services.filter((s) => s.category === key)))
  const fee = payOnline() ? cat?.fee_percent || 0 : 0
  return (
    <div className="lp-wrap os">
      <header className="os-top">
        <img src={photoUrl(servicesPhoto, 1200, 672)} alt="" />
        <div><h1>Work and Prices</h1><p>{payOnline() ? 'Choose the work you like, at your own price' : 'You keep the full amount for now'}</p></div>
      </header>
      <div className="sp os-kinds"><div className="sp-kinds" role="group" aria-label="Kind of work">
        {kinds.length > 0 && [['', 'All work'], ...kinds].map(([key, name]) => (
          <button key={key} type="button" aria-pressed={kind === key} className={kind === key ? 'on' : ''} onClick={() => setKind(key)}>
            <span aria-hidden="true">{key ? CATEGORY_ICONS[key] : <Icon name="heart" />}</span>{key === 'business' ? 'Business shifts' : name}</button>
        ))}
      </div></div>
      <div className="os-grid">
        {!cat && [0, 1, 2, 3, 4, 5].map((n) => <span key={n} className="os-card os-wait" />)}
        {list.map((s) => <WorkTile key={s.slug} s={s} fee={fee} />)}
        {cat && (
          <article className="os-card hr-other">
            <div className="os-in">
              <h2>Other</h2>
              <p>Can you do something that isn't in this list? Choose "Other" when you register and type the service. We send it to our team, and if we add it you can set your price.</p>
              <div className="os-foot"><Link to={joinFor('other')} className="os-book">Tell us your service →</Link></div>
            </div>
          </article>
        )}
      </div>
      <p className="os-note">{payOnline() ? `These are our standard prices. We keep ${fee}% of what the customer pays when a job is completed.` : 'These are our standard prices. The customer pays you directly when the service is complete, by UPI or cash. A fee may come later, and we will tell you before it starts.'}</p>
    </div>
  )
}

// What a link to a booking shows until booking opens.
export function NotOpenYet({ onClose }) {
  const { user } = useAuth()
  const [pincode, setPincode] = useState('')
  const [asked, setAsked] = useState(false)
  const act = useAction()
  const ask = (e) => { e.preventDefault(); act.run(async () => { await post('/service-area/requests', { pincode }); setAsked(true) }) }
  return (
    <div className="stack" style={{ display: 'grid', gap: '.9rem', marginTop: '.6rem' }}>
      <p style={{ margin: 0 }}>We are adding helpers first, so that someone can come when you book. Then booking opens area by area.</p>
      {asked ? <p className="ok" role="status" style={{ margin: 0 }}>Thank you. We tell you by email when booking opens at {pincode}.</p>
        : user?.role === 'seeker' ? (
          <CheckedForm className="stack" summary={false} onSubmit={ask}>
            <PincodeInput required label="Your pincode" value={pincode} onChange={setPincode} />
            <button disabled={act.busy}>Tell me when it opens</button>
            <Err>{act.error}</Err>
          </CheckedForm>
        ) : !user && <Link to="/contact?topic=booking" onClick={onClose}><button type="button">Tell us your pincode</button></Link>}
      {!user && <p style={{ margin: 0 }}>Want to earn instead? <Link to={JOIN} onClick={onClose}>Join as a helper →</Link></p>}
    </div>
  )
}
