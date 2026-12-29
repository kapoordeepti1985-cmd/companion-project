// Public pages of the helper marketplace: home, services, for business, become a helper.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import SiteLayout, { PageHead, useMeta } from '@shared/site/Layout.jsx'
import { get } from '@shared/api.js'
import { payOnline } from '@shared/brand.js'
import { howLong, rupees } from '@shared/format.js'
import { useLoad } from '@shared/ui.jsx'
import { becomeHelper as joinText, business as businessText, categoryPhoto, forPayMode, helperHome, servicePhoto } from './content.js'
import { CATEGORY_ICONS, Icon, SERVICE_ICONS } from './icons.jsx'
import HeroSlider from './HeroSlider.jsx'
import LeadForm from './LeadForm.jsx'
import './helpers.css'

export function priceLine(s) {
  if (!s) return ''
  const about = s.for_business ? '' : 'Around '   // each helper sets their own charge; this is the standard price
  return s.price_type === 'hourly'
    ? `${about}${rupees(s.price_paise)}/hour${s.min_hours > 1 ? ` · min ${s.min_hours} h` : ''}`
    : `${about}${rupees(s.price_paise)}${s.duration_minutes ? ` · ${howLong(s.duration_minutes)}` : ''}`
}

export function useCatalogue() {
  const [cat, err] = useLoad(() => get('/service-catalogue'))
  return [cat, err]
}

export function ServiceCard({ s, to }) {
  return (
    <Link to={to || `/book/${s.slug}`} className="hm-svc">
      <img className="hm-svc-photo" src={servicePhoto(s, 640, 400)} alt="" loading="lazy" />
      <b>{s.name}</b>
      <span className="hm-svc-about">{s.description}</span>
      <span className="hm-svc-price">{priceLine(s)}{s.needs_badge && <i title="Only helpers cleared for care work"> · care-cleared</i>}</span>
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

export function OurServices({ site }) {
  useMeta(`Services and prices — ${site.brand}`, 'Everyday help from verified helpers. See each helper\'s price before you book.')
  const [cat, err] = useCatalogue()
  if (err) return <div className="lp-wrap lp-sec"><p>{err}</p></div>
  const services = cat?.services || []
  const cats = Object.entries(cat?.categories || {})
  return (
    <>
      <PageHead eyebrow="Services and prices" title="What can we help with?"
        lead={`Each helper sets their own charge, so these are typical prices. You see the exact price before you book. ${payOnline() ? `Free cancellation until ${cat?.cancel_free_hours ?? 24} hours before the start.` : 'You pay the helper after the job is done.'}`} />
      <section className="lp-sec lp-pt0">
        <div className="lp-wrap">
          {!cat && <p className="lp-muted">Loading…</p>}
          {cats.map(([key, name]) => {
            const list = services.filter((s) => s.category === key)
            if (!list.length) return null
            return (
              <div key={key} className="hm-cat">
                <h2 className="lp-h3">{CATEGORY_ICONS[key]} {name}</h2>
                <div className="hm-grid">{list.map((s) => <ServiceCard key={s.slug} s={s} />)}</div>
              </div>
            )
          })}
        </div>
      </section>
    </>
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
            <p className="lp-muted">Small team? Pick the role, see the price per helper per hour, and book.</p>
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
  useMeta(`Become a helper — ${site.brand}`, becomeHelper.lead)
  return (
    <>
      <PageHead eyebrow="For helpers" title={becomeHelper.title} lead={becomeHelper.lead}>
        <div className="lp-ctas"><Link to="/signin?role=companion" className="lp-btn">Join as a helper →</Link></div>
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
