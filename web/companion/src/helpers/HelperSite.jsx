// Public pages of the helper marketplace: home, services, for business, become a helper.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import SiteLayout, { PageHead, useMeta } from '@shared/site/Layout.jsx'
import { get } from '@shared/api.js'
import { payOnline } from '@shared/brand.js'
import { howLong, rupees } from '@shared/format.js'
import { Err, useLoad } from '@shared/ui.jsx'
import { becomeHelper as joinText, business as businessText, categoryPhotos, CATEGORY_ICONS, forPayMode, helperHome, SERVICE_ICONS } from './content.js'
import LeadForm from './LeadForm.jsx'
import ServicePicker from './ServicePicker.jsx'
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
      <span className="hm-svc-ico" aria-hidden="true">{SERVICE_ICONS[s.slug] || CATEGORY_ICONS[s.category] || '✨'}</span>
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

function Home({ site }) {
  const c = forPayMode(helperHome, payOnline())
  useMeta(`${site.brand} — ${c.titleTag}`, c.sub)
  const [cat, err] = useCatalogue()
  const [kind, setKind] = useState(null)
  const shown = kind || Object.keys(cat?.categories || {}).find((k) => cat.services.some((s) => s.category === k))
  return (
    <>
      <section className="hp">
        <div className="lp-wrap hp-in">
          <div>
            <h1 className="hp-h1">What do you need help with?</h1>
            {err ? <Err>{err}</Err> : cat ? <ServicePicker cat={cat} onCategory={setKind} /> : <div className="hp-wait" aria-hidden="true" />}
          </div>
          <CategoryPhoto photo={categoryPhotos[shown]} />
        </div>
      </section>

      <section className="lp-sec hp-how" id="how">
        <div className="lp-wrap">
          <ol>{c.steps.map(([t, x], n) => <li key={t}><span>{n + 1}</span><div><b>{t}</b><p>{x}</p></div></li>)}</ol>
          <ul className="hp-trust" id="trust">{c.trust.map((t) => <li key={t}>✓ {t}</li>)}</ul>
        </div>
      </section>

      <TopHelpers />

      <section className="lp-sec lp-pt0" id="faq">
        <div className="lp-wrap lp-narrow">
          <h2 className="lp-h3">Questions</h2>
          <div>{c.faq.map(([q, a]) => <details key={q} className="lp-faq"><summary>{q}</summary><p>{a}</p></details>)}</div>
        </div>
      </section>
    </>
  )
}

// beside the services on a computer; not loaded on a phone, where the services come first
function CategoryPhoto({ photo }) {
  const [wide] = useState(() => window.matchMedia('(min-width: 961px)').matches)
  if (!wide || !photo) return null
  const { id, zoom, focus } = photo
  const src = (w) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&h=${w}&q=70${zoom ? `&crop=focalpoint&fp-x=${zoom[0]}&fp-y=${zoom[1]}&fp-z=${zoom[2]}` : ''}`
  return <img className="hp-photo" alt="" src={src(900)} srcSet={`${src(600)} 600w, ${src(1000)} 1000w`} sizes="460px" style={{ objectPosition: focus }} />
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
