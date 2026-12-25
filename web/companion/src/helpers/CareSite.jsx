// Design "care" (Admin → Websites → Design): care and company for parents, with a care manager, plans and a
// call-back form. Visits and errands are booked as normal helper tasks once a family signs in.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import SiteLayout, { CtaBand, PageHead, useMeta } from '@shared/site/Layout.jsx'
import { careHome as c, carePlans } from './content.js'
import { ServiceCard, TopHelpers, useCatalogue } from './HelperSite.jsx'
import LeadForm from './LeadForm.jsx'
import './helpers.css'

const img = (id, w) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=70`
const CARE_SERVICES = ['elder_company', 'errands', 'tech_setup', 'shopping_helper', 'research_typing']
const toForm = () => document.getElementById('callback')?.scrollIntoView({ behavior: 'smooth' })

export function CareHome({ site }) {
  return <SiteLayout site={site}><Home site={site} /></SiteLayout>
}

function Plans({ onPick }) {
  return (
    <div className="hm-plans">
      {carePlans.map((p) => (
        <div key={p.name} className={`hm-plan${p.best ? ' hm-plan-best' : ''}`}>
          {p.best && <span className="hm-plan-tag">Most families choose</span>}
          <h3>{p.name}</h3>
          <p className="lp-muted">{p.for}</p>
          <ul>{p.items.map((i) => <li key={i}>{i}</li>)}</ul>
          <p className="small lp-muted">Price in your written plan, after a free call</p>
          <button type="button" className={p.best ? 'lp-btn' : 'lp-btn lp-btn-ghost'} onClick={() => onPick(p.name)}>Request a call-back</button>
        </div>
      ))}
    </div>
  )
}

function CallBack({ plan, setPlan }) {
  return (
    <section className="lp-sec" id="callback">
      <div className="lp-wrap lp-contact">
        <div className="lp-prose">
          <p className="lp-kicker">Free call</p>
          <h2 className="lp-h2">{c.finalTitle}</h2>
          <p>{c.finalText}</p>
          <ol className="hm-steps">{c.steps.slice(0, 3).map(([t, x], n) => <li key={t}><span>{n + 1}</span><div><b>{t}</b><p>{x}</p></div></li>)}</ol>
        </div>
        <LeadForm kind="callback" plans={carePlans} plan={plan} onPlan={setPlan} submitLabel="Request a call-back" />
      </div>
    </section>
  )
}

function Home({ site }) {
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
              <button type="button" className="lp-btn" onClick={toForm}>Request a call-back →</button>
              <Link to="/care-plans" className="lp-btn lp-btn-ghost">See care plans</Link>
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
          <p className="lp-kicker">One place for your parents' care</p>
          <h2 className="lp-h2">Everything they need, one team</h2>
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
          <p className="lp-kicker">Care plans</p>
          <div className="lp-spread"><h2 className="lp-h2">Pick a starting point</h2><Link to="/care-plans">Compare the plans →</Link></div>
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
            <p className="lp-kicker">Without a plan</p>
            <div className="lp-spread"><h2 className="lp-h2">Book a single visit or errand</h2><Link to="/our-services">All services and prices →</Link></div>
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
  useMeta(`Care plans — ${site.brand}`, 'Care plans for your parents: visits, a care manager, hospital trips and help in an emergency.')
  const [plan, setPlan] = useState('')
  return (
    <>
      <PageHead eyebrow="Care plans" title="Care that fits your parents" lead="Start with a free call. After a first visit you get a written plan and a price; nothing starts until you agree." />
      <section className="lp-sec lp-pt0"><div className="lp-wrap"><Plans onPick={(n) => { setPlan(n); toForm() }} /></div></section>
      <CallBack plan={plan} setPlan={setPlan} />
      <CtaBand title="Prefer to book one visit first?" text="Book a companion visit or an errand without a plan." to="/our-services" label="See services" />
    </>
  )
}
