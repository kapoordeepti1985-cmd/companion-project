// Public pages of the helper marketplace: home, services, for business, become a helper.
import { addNames } from '@shared/i18n/index.js'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import SiteLayout, { PageHead, useMeta } from '@shared/site/Layout.jsx'
import { get } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { payOnline } from '@shared/brand.js'
import { useLoad } from '@shared/ui.jsx'
import { becomeHelper as joinText, business as businessText, categoryPhoto, forPayMode, helperHome, photoUrl, servicePhoto, servicesPhoto } from './content.js'
import { CATEGORY_ICONS, Icon, SERVICE_ICONS } from './icons.jsx'
import HeroSlider from './HeroSlider.jsx'
import LeadForm from './LeadForm.jsx'
import './helpers.css'

export function useCatalogue() {
  const [cat, err] = useLoad(() => get('/service-catalogue'))
  if (cat) addNames(Object.fromEntries(cat.services.filter((s) => s.name_hi).map((s) => [s.name, s.name_hi])))
  return [cat, err]
}

export function ServiceCard({ s, to }) {
  return (
    <Link to={to || `/book/${s.slug}`} className="hm-svc">
      <img className="hm-svc-photo" src={servicePhoto(s, 640, 400)} alt="" loading="lazy" />
      <b>{s.name}</b>
      <span className="hm-svc-about">{s.description}</span>
      {s.needs_badge && <span className="hm-svc-care">Only helpers cleared for care work</span>}
    </Link>
  )
}

// The best rated helpers, on the front page. Shows nothing until some have enough ratings.
export function TopHelpers() {
  const [rows] = useLoad(() => get('/helpers/top'))
  if (!rows?.length) return null
  return (
    <section className="lp-sec" id="top-rated">
      <div className="lp-wrap">
        <p className="lp-kicker">Top rated</p>
        <h2 className="lp-h2">Our highest rated helpers</h2>
        <p className="lp-muted">Rated by customers after a completed job.</p>
        <div className="hm-grid">
          {rows.map((h) => (
            <div key={h.helper_id} className="hm-svc hm-top">
              <span className="hm-face" aria-hidden="true">{h.name[0]}</span>
              <b>{h.name}</b>
              <span className="hm-stars">★ {h.rating} <i>({h.ratings} ratings)</i></span>
              <span className="hm-svc-about">{h.tasks_done} jobs done{h.city ? ` · ${h.city}` : ''}</span>
              <span className="hm-top-svcs">{h.services.map((s) => <Link key={s.slug} to={`/book/${s.slug}?helper=${h.helper_id}`}>{s.name}</Link>)}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

export function HelperHome({ site }) {
  return <SiteLayout site={site}><Home site={site} /></SiteLayout>
}

const Heading = ({ children }) => <h2 className="hp-h2"><span>{children}</span></h2>

function Home({ site }) {
  const c = forPayMode(helperHome, payOnline())
  useMeta(`${site.brand} — ${c.titleTag}`, c.sub)
  const [cat] = useCatalogue()
  const [more, setMore] = useState(false)
  const kinds = Object.entries(cat?.categories || {}).filter(([key]) => cat.services.some((s) => s.category === key))
  return (
    <>
      <HeroSlider catalogue={cat} points={c.points} />

      <section className="hp-sec" id="services">
        <div className="lp-wrap hp-wide">
          <Heading>Our Services</Heading>
          <div className="hp-cards" style={{ '--n': kinds.length || 6 }}>
            {!cat && [0, 1, 2, 3, 4, 5].map((k) => <span key={k} className="hp-card hp-wait" />)}
            {kinds.map(([key, name]) => (
              <Link key={key} to={`/book?kind=${key}`} className="hp-card">
                <img src={categoryPhoto(key, 480, 300)} alt="" loading="lazy" />
                <span className="hp-ico" aria-hidden="true">{CATEGORY_ICONS[key]}</span>
                <b>{name}</b>
                <small>{c.cards[key]}</small>
                <span className="hp-arrow" aria-hidden="true">→</span>
              </Link>
            ))}
          </div>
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
          <Heading>How It Works</Heading>
          <ol className="hp-how">{c.steps.map(([t, x], n) => <li key={t}><span>{n + 1}</span><b>{t}</b><p>{x}</p></li>)}</ol>
        </div>
      </section>

      <TopHelpers />

      <section className="hp-sec" id="faq">
        <div className="lp-wrap lp-narrow">
          <Heading>Questions</Heading>
          <div>{c.faq.slice(0, more ? undefined : 4).map(([q, a]) => <details key={q} className="lp-faq"><summary>{q}</summary><p>{a}</p></details>)}</div>
          {!more && <button type="button" className="hp-more" onClick={() => setMore(true)}>More questions</button>}
        </div>
      </section>
    </>
  )
}

// One service on the services page: what it is in a line, the rest under "Learn more".
function ServiceTile({ s }) {
  const [open, setOpen] = useState(false)
  const [first, ...rest] = (s.description || '').split(/(?<=\.)\s+/)
  const extra = rest.join(' ')
  return (
    <article className="os-card">
      <Link to={`/book/${s.slug}`} tabIndex={-1} aria-hidden="true"><img src={servicePhoto(s, 640, 360)} alt="" loading="lazy" /></Link>
      <div className="os-in">
        <h2>{s.name}</h2>
        <p>{first}{open && extra && ` ${extra}`}</p>
        {open && s.needs_badge && <p>Only helpers cleared for care work do this.</p>}
        <div className="os-foot">
          <Link to={`/book/${s.slug}`} className="os-book" aria-label={`Book ${s.name}`}>Book now →</Link>
          {(extra || s.needs_badge) && <button type="button" aria-expanded={open} aria-label={`Learn more about ${s.name}`} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Learn more'}</button>}
        </div>
      </div>
    </article>
  )
}

// Every service on one page, in the order of Admin → Services & prices.
export function OurServices({ site }) {
  useMeta(`Services — ${site.brand}`, 'Everyday help from verified helpers. You see the full price before you confirm.')
  const [cat, err] = useCatalogue()
  const [params, setParams] = useSearchParams()
  const setKind = (key) => setParams(key ? { kind: key } : {}, { replace: true })
  if (err) return <div className="lp-wrap lp-sec"><p>{err}</p></div>
  const kinds = Object.entries(cat?.categories || {}).filter(([key]) => cat.services.some((s) => s.category === key))
  const kind = kinds.some(([key]) => key === params.get('kind')) ? params.get('kind') : ''
  const list = kinds.flatMap(([key]) => (kind && kind !== key ? [] : cat.services.filter((s) => s.category === key)))
  return (
    <div className="lp-wrap os">
      <header className="os-top">
        <img src={photoUrl(servicesPhoto, 1200, 672)} alt="" />
        <div><h1>Our Services</h1><p>Reliable help for a better life</p></div>
      </header>
      <div className="sp os-kinds"><div className="sp-kinds" role="group" aria-label="Kind of service">
        {kinds.length > 0 && [['', 'All services'], ...kinds].map(([key, name]) => (
          <button key={key} type="button" aria-pressed={kind === key} className={kind === key ? 'on' : ''} onClick={() => setKind(key)}>
            <span aria-hidden="true">{key ? CATEGORY_ICONS[key] : <Icon name="heart" />}</span>{name}</button>
        ))}
      </div></div>
      <div className="os-grid">
        {!cat && [0, 1, 2, 3, 4, 5].map((n) => <span key={n} className="os-card os-wait" />)}
        {list.map((s) => <ServiceTile key={s.slug} s={s} />)}
      </div>
      <p className="os-note">You see the full price before you confirm. {payOnline() ? `Free cancellation until ${cat?.cancel_free_hours ?? 24} hours before the start.` : 'You pay the helper when the service is complete.'}</p>
    </div>
  )
}

export function ForBusiness({ site }) {
  const business = forPayMode(businessText, payOnline())
  useMeta(`Hire staff — ${site.brand}`, business.lead)
  const [cat] = useCatalogue()
  const list = (cat?.services || []).filter((s) => s.for_business)
  return (
    <>
      <PageHead eyebrow="Hire staff" title={business.title} lead={business.lead}>
        <div className="lp-ctas">
          {list.length > 0 && <a href="#book-shift" className="lp-btn">Book a shift →</a>}
          <a href="#quote" className="lp-btn lp-btn-ghost">Get a quote for a big team</a>
        </div>
      </PageHead>
      <section className="lp-sec lp-pt0">
        <div className="lp-wrap">
          <div className="lp-feats">{business.points.map(([i, t, x]) => <div key={t} className="lp-feat"><span className="lp-ficon">{i}</span><h3>{t}</h3><p>{x}</p></div>)}</div>
          {list.length > 0 && <>
            <h2 className="lp-h2" id="book-shift" style={{ marginTop: '2rem' }}>Book a shift</h2>
            <p className="lp-muted">Small team? Pick the role and book. You see the full price before you confirm.</p>
            <div className="hm-grid">{list.map((s) => <ServiceCard key={s.slug} s={s} />)}</div>
          </>}
          <div className="hm-quote" id="quote">
            <div className="lp-prose">
              <p className="lp-kicker">Big team or a regular team</p>
              <h2 className="lp-h2">Get a quote</h2>
              <p>More than 25 people, several days, several cities, or the same team every week? Tell us what you need and we call you with a price.</p>
              <ul>{business.quotePoints.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
            <LeadForm kind="quote" submitLabel="Get a quote" />
          </div>
        </div>
      </section>
    </>
  )
}

export function BecomeHelper({ site }) {
  const becomeHelper = forPayMode(joinText, payOnline())
  const { user } = useAuth()
  useMeta(`Work with us — ${site.brand}`, becomeHelper.lead)
  return (
    <>
      <PageHead eyebrow="Work with us" title={becomeHelper.title} lead={becomeHelper.lead}>
        <div className="lp-ctas"><Link to={user ? '/helper-profile' : '/signin?role=companion&next=/helper-profile'} className="lp-btn">{user?.role === 'companion' ? 'Open my helper profile →' : 'Register and choose your services →'}</Link></div>
      </PageHead>
      <section className="lp-sec lp-pt0">
        <div className="lp-wrap lp-narrow">
          <ol className="hm-steps">{becomeHelper.steps.map(([t, x], n) => <li key={t}><span>{n + 1}</span><div><b>{t}</b><p>{x}</p></div></li>)}</ol>
          <div className="lp-note-box"><b>How you get paid</b><p>{becomeHelper.pay}</p></div>
        </div>
      </section>
    </>
  )
}
