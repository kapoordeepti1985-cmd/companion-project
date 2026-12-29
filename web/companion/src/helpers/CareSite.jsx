// Design "care" (Admin → Websites → Design): company and help for elderly parents. Families book visits as normal
// helper tasks ("Someone else" on the booking form), once or every week; they can also ask for a call-back.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import SiteLayout, { CtaBand, PageHead, useMeta } from '@shared/site/Layout.jsx'
import { payOnline } from '@shared/brand.js'
import { careHome, carePlans, forPayMode } from './content.js'
import { ServiceCard, TopHelpers, useCatalogue } from './HelperSite.jsx'
import LeadForm from './LeadForm.jsx'
import './helpers.css'

const img = (id, w) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=70`
const CARE_SERVICES = ['hospital_visit', 'elder_company', 'elder_outing', 'pension_bank', 'errands', 'tech_setup', 'shopping_helper', 'research_typing']
const toForm = () => document.getElementById('callback')?.scrollIntoView({ behavior: 'smooth' })

export function CareHome({ site }) {
  return <SiteLayout site={site}><Home site={site} /></SiteLayout>
}

const text = () => forPayMode(careHome, payOnline())

function Plans({ onPick }) {
  return (
    <div className="hm-plans">
      {carePlans.map((p) => (
        <div key={p.name} className="hm-plan">
          <h3>{p.name}</h3>
          <p className="lp-muted">{p.for}</p>
          <ul>{p.items.map((i) => <li key={i}>{i}</li>)}</ul>
          <p className="small lp-muted">We tell you the price on the call, before anything is booked</p>
          <button type="button" className="lp-btn lp-btn-ghost" onClick={() => onPick(p.name)}>Request a call-back</button>
        </div>
      ))}
    </div>
  )
}

function CallBack({ plan, setPlan }) {
  const c = text()
  return (
    <section className="lp-sec" id="callback">
      <div className="lp-wrap lp-contact">
        <div className="lp-prose">
          <p className="lp-kicker">Free call</p>
          <h2 className="lp-h2">{c.finalTitle}</h2>
          <p>{c.finalText}</p>
          <ol className="hm-steps">{c.callSteps.map(([t, x], n) => <li key={t}><span>{n + 1}</span><div><b>{t}</b><p>{x}</p></div></li>)}</ol>
        </div>
        <LeadForm kind="callback" plans={carePlans} plan={plan} onPlan={setPlan} submitLabel="Request a call-back" />
      </div>
    </section>
  )
}

function Home({ site }) {
  const c = text()
  useMeta(`${site.brand} — ${c.titleTag}`, c.sub)
  const [plan, setPlan] = useState('')
  const [cat] = useCatalogue()
  const services = CARE_SERVICES.map((slug) => (cat?.services || []).find((s) => s.slug === slug)).filter(Boolean)
  const pick = (name) => { setPlan(name); toForm() }
  return (
    <>
      <section className="hm-hero hm-care-hero">
        <div className="lp-wrap hm-hero-in">
          <div>
            <p className="lp-pill"><span className="lp-dot" />{c.eyebrow}</p>
            <h1 className="lp-h1 lp-hero-h1">{c.headline.map((l, i) => <span key={l} className={i ? 'lp-line lp-grad-text' : 'lp-line'}>{l}</span>)}</h1>
            <p className="lp-sub">{c.sub}</p>
            <div className="lp-ctas">
              <Link to="/book/elder_company" className="lp-btn">Book a visit →</Link>
              <button type="button" className="lp-btn lp-btn-ghost" onClick={toForm}>Request a call-back</button>
            </div>
          </div>
          <div className="hm-hero-photo"><img src={img(c.heroPhoto, 900)} alt="" /></div>
        </div>
      </section>

      <section className="lp-trustbar">
        <div className="lp-wrap lp-trustbar-in">
          {c.stats.map(([title, text]) => <div key={title}><span className="lp-ticon">✓</span><div><b>{title}</b><span>{text}</span></div></div>)}
        </div>
      </section>

      <section className="lp-sec" id="what">
        <div className="lp-wrap">
          <p className="lp-kicker">What companions help with</p>
          <h2 className="lp-h2">A helping hand, and someone to talk to</h2>
          <div className="lp-feats">{c.pillars.map(([i, t, x]) => <div key={t} className="lp-feat"><span className="lp-ficon">{i}</span><h3>{t}</h3><p>{x}</p></div>)}</div>
        </div>
      </section>

      <section className="lp-sec lp-alt">
        <div className="lp-wrap hm-split">
          <div className="hm-hero-photo"><img src={img(c.heroPhoto, 700)} alt="" loading="lazy" /></div>
          <div className="lp-prose">
            <p className="lp-kicker">Companionship</p>
            <h2 className="lp-h2">{c.companionTitle}</h2>
            <p>{c.companionText}</p>
            <ul>{c.companionPoints.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
        </div>
      </section>

      <section className="lp-sec" id="plans">
        <div className="lp-wrap">
          <p className="lp-kicker">Regular visits</p>
          <h2 className="lp-h2">Want someone to come every week?</h2>
          <p className="lp-muted">Set it up yourself: <Link to="/book/elder_company">book a visit</Link> and choose "Every week" under "More options". Or let us help you on a call.</p>
          <Plans onPick={pick} />
        </div>
      </section>

      <section className="lp-sec lp-alt">
        <div className="lp-wrap hm-for">
          <div className="hm-for-card"><span className="lp-ficon">✈️</span><h3>{c.abroadTitle}</h3><p>{c.abroadText}</p><button type="button" className="lp-btn lp-btn-ghost" onClick={toForm}>Talk to us →</button></div>
          <div className="hm-for-card"><span className="lp-ficon">🏢</span><h3>{c.employerTitle}</h3><p>{c.employerText}</p><Link to="/contact" className="lp-btn lp-btn-ghost">Contact us →</Link></div>
        </div>
      </section>

      {services.length > 0 && (
        <section className="lp-sec">
          <div className="lp-wrap">
            <p className="lp-kicker">Book now</p>
            <div className="lp-spread"><h2 className="lp-h2">Book a visit or an errand</h2><Link to="/our-services">All services and prices →</Link></div>
            <div className="hm-grid">{services.map((s) => <ServiceCard key={s.slug} s={s} />)}</div>
          </div>
        </section>
      )}

      <TopHelpers />

      <section className="lp-sec lp-alt" id="how">
        <div className="lp-wrap">
          <p className="lp-kicker">How it works</p>
          <h2 className="lp-h2">{c.howTitle}</h2>
          <ol className="hm-steps">{c.steps.map(([t, x], n) => <li key={t}><span>{n + 1}</span><div><b>{t}</b><p>{x}</p></div></li>)}</ol>
        </div>
      </section>

      <section className="lp-sec">
        <div className="lp-wrap">
          <p className="lp-kicker">Examples</p>
          <h2 className="lp-h2">{c.examplesTitle}</h2>
          <div className="lp-feats">{c.examples.map(([t, x]) => <div key={t} className="lp-feat"><h3>{t}</h3><p>{x}</p></div>)}</div>
        </div>
      </section>

      <section className="lp-sec lp-alt" id="faq">
        <div className="lp-wrap lp-narrow">
          <p className="lp-kicker">Questions, answered</p>
          <h2 className="lp-h2">Good to know</h2>
          <div>{c.faq.map(([q, a]) => <details key={q} className="lp-faq"><summary>{q}</summary><p>{a}</p></details>)}</div>
        </div>
      </section>

      <CallBack plan={plan} setPlan={setPlan} />
    </>
  )
}

export function CarePlansPage({ site }) {
  useMeta(`Regular visits — ${site.brand}`, 'Regular visits for your parents: company, doctor visits and errands, arranged after a short call.')
  const [plan, setPlan] = useState('')
  return (
    <>
      <PageHead eyebrow="Regular visits" title="Visits that fit your parents' week" lead={'Book a visit, choose "Every week" under "More options" and pick the days and the companion. Or tell us what would help and we call you; nothing starts until you agree.'} />
      <section className="lp-sec lp-pt0"><div className="lp-wrap"><Plans onPick={(n) => { setPlan(n); toForm() }} /></div></section>
      <CallBack plan={plan} setPlan={setPlan} />
      <CtaBand title="Prefer to book one visit first?" text="See companions near your parents and book one visit." to="/our-services" label="See services" />
    </>
  )
}
