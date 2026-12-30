import { detailsAllowed } from '../consent.js'
import { inHindi } from '../i18n/index.js'
import { useLiveProfiles } from '../presence.jsx'
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, Route, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth.jsx'
import { PlanCards } from './Plans.jsx'
import { appName, get, post } from '../api.js'
import { CheckedForm } from '../form.jsx'
import { Err, useAction } from '../ui.jsx'
import SiteLayout, { CtaBand, PageHead, useMeta } from './Layout.jsx'
import { CITY_COORDS, chooseCity, detectCity, useMyCity } from './location.js'

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')

// Every public page of the website. Call as a function inside <Routes>.
export function siteRoutes(site) {
  const P = (El) => <SiteLayout site={site}><El site={site} /></SiteLayout>
  return [
    <Route key="about" path="/about" element={P(About)} />,
    <Route key="contact" path="/contact" element={P(Contact)} />,
    <Route key="safe" path="/staying-safe" element={P(SafetyPage)} />,
    <Route key="blog" path="/blog" element={P(Blog)} />,
    <Route key="post" path="/blog/:slug" element={P(Post)} />,
    ...(site.places ? [
      <Route key="places" path={site.places.base} element={P(PlacesIndex)} />,
      <Route key="city" path={`${site.places.base}/:city`} element={P(CityPage)} />,
      <Route key="act" path={`${site.places.base}/:city/:activity`} element={P(ActivityPage)} />,
    ] : []),
    <Route key="legal" path="/legal/:page" element={P(Legal)} />,
    ...(site.join ? [<Route key="join" path="/become-a-companion" element={P(Join)} />] : []),
    ...(site.pricing ? [<Route key="pricing" path="/pricing" element={P(Pricing)} />] : []),
    ...(site.demoProfiles ? [<Route key="disc" path="/discover" element={P(Discover)} />, <Route key="prof" path="/discover/:id" element={P(ProfileView)} />] : []),
  ]
}

export function HomePage({ site }) {
  return <SiteLayout site={site}><Home site={site} /></SiteLayout>
}

// ---------------- home ----------------

function Home({ site }) {
  const c = site.home
  useMeta(`${site.brand} — ${c.titleTag}`, c.sub)
  return (
    <>
      <section className="lp-hero">
        <HeroPhotos photos={c.heroPhotos} chips={c.heroChips} />
        <div className="lp-wrap lp-hero-in">
          <div className="lp-hero-copy">
            <p className="lp-pill"><span className="lp-dot" />{c.eyebrow}</p>
            <h1 className="lp-h1 lp-hero-h1">{c.headline.map((line, i) => <span key={line} className={i ? 'lp-line lp-grad-text' : 'lp-line'}>{line}</span>)}</h1>
            <p className="lp-sub">{c.sub}</p>
            <div className="lp-ctas">
              {c.ctas.map(([to, label], i) => <Link key={to} to={to} className={i === 0 ? 'lp-btn' : 'lp-btn lp-btn-ghost'}>{label}{i === 0 && ' →'}</Link>)}
            </div>
          </div>
        </div>
      </section>

      <section className="lp-trustbar">
        <div className="lp-wrap lp-trustbar-in">
          {c.trust.map(([icon, title, text]) => (
            <div key={title}><span className="lp-ticon">{icon}</span><div><b>{title}</b><span>{text}</span></div></div>
          ))}
        </div>
      </section>

      {c.tagline && (
        <section className="lp-tagline">
          <p><span>{c.tagline[0]}</span> <em>{c.tagline[1]}</em> <i aria-hidden="true">♡</i></p>
        </section>
      )}

      {c.announce && (
        <section className="lp-announce-wrap">
          <div className="lp-wrap">
            <Link to={c.announce.to} className="lp-announce">
              <span className="lp-announce-tag"><span className="lp-dot" />✨ {c.announce.tag}</span>
              <h2>{c.announce.title[0]} <span className="lp-grad-text">{c.announce.title[1]}</span></h2>
              {c.announce.text && <p>{c.announce.text}</p>}
            </Link>
          </div>
        </section>
      )}

      <LiveProfiles site={site} />

      {site.services ? <Services site={site} /> : (
      <section className="lp-sec">
          <div className="lp-wrap">
            <p className="lp-kicker">{c.activitiesKicker}</p>
            <div className="lp-spread"><h2 className="lp-h2">{c.activitiesTitle}</h2>{site.places && <Link to={site.places.base}>See all cities →</Link>}</div>
            <p className="lp-lead">{c.activitiesLead}</p>
            <Carousel interval={3000}>
              {c.tiles.map(([label, photo, note]) => (
                <Link key={label} to={site.demoProfiles ? '/discover' : '/signin'} className="lp-svc-card">
                  <img src={img(photo, 500)} alt="" loading="lazy" />
                  <span><b>{label}</b>{note && <i>{note}</i>}</span>
                </Link>
              ))}
            </Carousel>
          </div>
        </section>
      )}

      {site.pricing && (
        <section className="lp-sec lp-alt">
          <div className="lp-wrap">
            <p className="lp-kicker">Simple pricing</p>
            <div className="lp-spread"><h2 className="lp-h2">{site.pricing.title}</h2><Link to="/pricing">Full pricing →</Link></div>
            <Plans plans={site.pricing.plans} />
          </div>
        </section>
      )}

      <section id="how" className={site.pricing ? 'lp-sec' : 'lp-sec lp-alt'}>
        <div className="lp-wrap lp-split">
          <div className="lp-split-photo"><img src={img(c.howPhoto, 900)} alt="" loading="lazy" /></div>
          <div>
            <p className="lp-kicker">How it works</p>
            <h2 className="lp-h2">{c.howTitle}</h2>
            <Steps steps={c.steps} vertical />
            <Link to={c.ctas[0][0]} className="lp-btn">{c.ctas[0][1]} →</Link>
          </div>
        </div>
      </section>

      <section className="lp-sec">
        <div className="lp-wrap">
          <p className="lp-kicker">Why {site.brand}</p>
          <h2 className="lp-h2">{c.featuresTitle}</h2>
          <Carousel wide interval={4000}>
            {c.features.map(([title, text], n) => (
              <div key={title} className="lp-feat lp-feat-slide">{c.featureIcons?.[n] && <span className="lp-ficon">{c.featureIcons[n]}</span>}<h3>{title}</h3><p>{text}</p></div>
            ))}
          </Carousel>
        </div>
      </section>

      {site.join && <EarnBanner site={site} />}
      {site.join && <EarningsCalculator site={site} compact />}

      <section className="lp-sec lp-dark">
        <div className="lp-wrap lp-split lp-split-rev">
          <div>
            <p className="lp-kicker">Safety first</p>
            <h2 className="lp-h2">{c.safetyTitle}</h2>
            <p className="lp-lead">{c.safetyLead}</p>
            <ul className="lp-checks">{c.safety.map(([t, d]) => <li key={t}><b>{t}</b> {d}</li>)}</ul>
            <p className="lp-help">In an emergency call <b>112</b>. Women's helpline: <b>181</b>. <Link to="/staying-safe">Read the safety guide →</Link></p>
          </div>
          <div className="lp-split-photo"><img src={img(c.safetyPhoto, 900)} alt="" loading="lazy" /></div>
        </div>
      </section>

      {site.home.showCities !== false && site.places && <section className="lp-sec">
        <div className="lp-wrap">
          <div className="lp-spread"><h2 className="lp-h2">Popular cities</h2><Link to={site.places.base}>All cities →</Link></div>
          <div className="lp-chips">
            {site.places.cities.slice(0, 10).map((city) => <Link key={city} className="lp-chip-link" to={`${site.places.base}/${slug(city)}`}>📍 {city}</Link>)}
          </div>
        </div>
      </section>}

      <section id="faq" className="lp-sec lp-alt">
        <div className="lp-wrap lp-narrow">
          <p className="lp-kicker">FAQ</p>
          <h2 className="lp-h2">Questions people ask</h2>
          {c.faq.map(([q, a]) => <details key={q} className="lp-faq"><summary>{q}</summary><p>{a}</p></details>)}
        </div>
      </section>

      {site.home.showBlog !== false && <section className="lp-sec">
        <div className="lp-wrap">
          <div className="lp-spread"><h2 className="lp-h2">From the blog</h2><Link to="/blog">All articles →</Link></div>
          <PostCards posts={site.blog} carousel />
        </div>
      </section>}

      {site.helpline && <Helpline site={site} />}

      <CtaBand title={c.finalTitle} text={c.finalText} to={c.ctas[0][0]} label={c.ctas[0][1]} photo={c.finalPhoto} />
    </>
  )
}

function Plans({ plans }) {
  return (
    <div className="lp-plans">
      {plans.map((p) => (
        <div key={p.name} className={p.hot ? 'lp-plan lp-plan-hot' : 'lp-plan'}>
          {p.hot && <span className="lp-plan-flag">{p.hot}</span>}
          <h3>{p.name}</h3>
          <div className="lp-price">{p.price}{p.per && <small> {p.per}</small>}</div>
          <p>{p.text}</p>
          <ul>{p.items.map((i) => <li key={i}>{i}</li>)}</ul>
          <Link to={p.to} className={p.hot ? 'lp-btn' : 'lp-btn lp-btn-ghost'}>{p.cta}</Link>
        </div>
      ))}
    </div>
  )
}

function EarnBanner({ site }) {
  const e = site.join.banner
  return (
    <section className="lp-earn">
      <img src={img(e.photo, 1800)} alt="" loading="lazy" />
      <div className="lp-wrap lp-earn-in">
        <p className="lp-kicker lp-kicker-light">{e.kicker}</p>
        <h2 className="lp-h2">{e.title}</h2>
        <p className="lp-lead">{e.text}</p>
        <div className="lp-ctas"><Link to="/become-a-companion" className="lp-btn">Become a companion →</Link></div>
      </div>
    </section>
  )
}

function EarningsCalculator({ site, compact }) {
  const pct = site.commissionPct ?? 20
  const keep = (100 - pct) / 100
  const [hours, setHours] = useState(4)
  const [rate, setRate] = useState(900)
  const grossDaily = hours * rate
  const daily = Math.round(grossDaily * keep)
  const weekly = daily * 5
  const monthly = daily * 22
  const fmt = (n) => `₹${n.toLocaleString('en-IN')}`
  return (
    <section className={compact ? 'lp-sec lp-alt' : 'lp-sec'} id="earnings-calculator">
      <div className="lp-wrap">
        <p className="lp-kicker">Live earnings estimator</p>
        <h2 className="lp-h2">How much could you earn?</h2>
        <p className="lp-lead">Slide to estimate your net take-home pay after {site.brand}&apos;s {pct}% platform fee.</p>
        <div className="lp-calc">
          <div className="lp-calc-controls">
            <div className="lp-calc-row">
              <div className="lp-calc-top"><span>Hours per day</span><b>{hours} {hours === 1 ? 'hr' : 'hrs'} / day</b></div>
              <input type="range" min={1} max={8} step={1} value={hours} onChange={(e) => setHours(Number(e.target.value))} aria-label="Hours per day" />
              <div className="lp-calc-presets">
                {[[2, '2 hrs (Quick chat)'], [4, '4 hrs (Evenings)'], [8, '8 hrs (Full day)']].map(([h, label]) => (
                  <button key={h} type="button" className={hours === h ? 'lp-fchip on' : 'lp-fchip'} onClick={() => setHours(h)}>{label}</button>
                ))}
              </div>
            </div>
            <div className="lp-calc-row">
              <div className="lp-calc-top"><span>Your hourly rate</span><b>{fmt(rate)} / hr</b></div>
              <input type="range" min={500} max={2500} step={100} value={rate} onChange={(e) => setRate(Number(e.target.value))} aria-label="Your hourly rate" />
              <div className="lp-calc-presets">
                {[[600, '₹600/hr'], [900, '₹900/hr'], [1500, '₹1,500/hr']].map(([r, label]) => (
                  <button key={r} type="button" className={rate === r ? 'lp-fchip on' : 'lp-fchip'} onClick={() => setRate(r)}>{label}</button>
                ))}
              </div>
            </div>
          </div>
          <div className="lp-calc-out">
            <div className="lp-calc-big">
              <span>Estimated daily take-home</span>
              <strong>{fmt(daily)} <small style={{ fontSize: '.45em', color: 'var(--muted)' }}>/ day</small></strong>
            </div>
            <div className="lp-calc-stats">
              <div><span>Weekly (5 days)</span><b>{fmt(weekly)}</b></div>
              <div><span>Monthly (22 days)</span><b>{fmt(monthly)}</b></div>
            </div>
            <p className="lp-calc-note">Gross {fmt(grossDaily)}/day − {pct}% fee ({fmt(grossDaily - daily)}). You keep {100 - pct}%, sent to your bank account.</p>
            <Link to="/signin?role=companion" className="lp-btn">Start earning →</Link>
          </div>
        </div>
      </div>
    </section>
  )
}

function Helpline({ site }) {
  return (
    <section className="lp-sec">
      <div className="lp-wrap">
        <p className="lp-kicker">24/7 safety and support</p>
        <h2 className="lp-h2">Help and helplines</h2>
        <p className="lp-lead">If you ever feel unsafe, leave and call for help first. Then tell us, so we can act on the account.</p>
        <div className="lp-help-grid">
          {site.helpline.map(([num, label, note]) => (
            <a key={label} href={num.startsWith('[') ? undefined : `tel:${num}`} className="lp-help-card"><b>{num}</b><span>{label}</span><small>{note}</small></a>
          ))}
        </div>
      </div>
    </section>
  )
}

// Membership plans from the server (set by admins), with a button to buy.
function MembershipPlans({ site }) {
  const nav = useNavigate()
  const { user } = useAuth()
  const [data, setData] = useState(null)
  useEffect(() => { fetch('/membership-plans').then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => setData(null)) }, [])
  if (!data?.plans?.length) return null
  return (
    <section className="lp-sec lp-pt0" id="membership">
      <div className="lp-wrap">
        <p className="lp-kicker">Membership</p>
        <h2 className="lp-h2">Choose your plan</h2>
        <p className="lp-lead">Browsing and signing up are free. A plan is optional: its price goes into your wallet. Chat is paid per minute from the wallet at each companion's own rate, and a booking takes rate × hours.</p>
        <PlanCards plans={data.plans} pickLabel={user ? 'Choose plan' : 'Sign up to choose'} onPick={() => nav(user ? '/membership' : '/signin?role=seeker')} />
      </div>
    </section>
  )
}

function Pricing({ site }) {
  const pr = site.pricing
  useMeta(`Pricing — ${site.brand}`, pr.lead)
  return (
    <>
      <PageHead eyebrow="Pricing" title={pr.title} lead={pr.lead} photo={pr.photo} />
      {site.membership && <MembershipPlans site={site} />}
      <section className="lp-sec lp-pt0"><div className="lp-wrap"><Plans plans={pr.plans} /></div></section>
      <section className="lp-sec lp-alt">
        <div className="lp-wrap lp-narrow">
          <p className="lp-kicker">Example</p>
          <h2 className="lp-h2">{pr.example.title}</h2>
          <table className="lp-table">
            <thead><tr><th>Item</th><th>Amount</th></tr></thead>
            <tbody>{pr.example.rows.map(([a, b], i) => <tr key={a} className={i === pr.example.rows.length - 1 ? 'lp-table-total' : ''}><td>{a}</td><td>{b}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
      <section className="lp-sec">
        <div className="lp-wrap lp-narrow">
          <p className="lp-kicker">Cancellations</p>
          <h2 className="lp-h2">Refunds, written down</h2>
          <table className="lp-table">
            <thead><tr><th>When</th><th>You get back</th></tr></thead>
            <tbody>{pr.refunds.map(([a, b]) => <tr key={a}><td>{a}</td><td>{b}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
      <section className="lp-sec lp-alt">
        <div className="lp-wrap lp-narrow">
          <h2 className="lp-h2">Pricing questions</h2>
          {pr.faq.map(([q, a]) => <details key={q} className="lp-faq"><summary>{q}</summary><p>{a}</p></details>)}
        </div>
      </section>
      <CtaBand title="Find someone for your next plan" to="/discover" label="Explore companions" photo={site.home.finalPhoto} />
    </>
  )
}

// Horizontal slider: moves one card every few seconds, pauses on hover or touch,
// loops back to the start, and has left/right arrows.
export function Carousel({ children, interval = 3500, wide }) {
  const track = useRef(null)
  const [paused, setPaused] = useState(false)
  const step = (dir) => {
    const el = track.current
    if (!el) return
    const card = el.firstElementChild
    const w = card ? card.getBoundingClientRect().width + 16 : el.clientWidth * 0.8
    const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4
    const atStart = el.scrollLeft <= 4
    if (dir > 0 && atEnd) el.scrollTo({ left: 0, behavior: 'smooth' })
    else if (dir < 0 && atStart) el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' })
    else el.scrollBy({ left: dir * w, behavior: 'smooth' })
  }
  useEffect(() => {
    if (paused || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const t = setInterval(() => step(1), interval)
    return () => clearInterval(t)
  }, [paused, interval])
  return (
    <div className="lp-carousel" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onTouchStart={() => setPaused(true)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <button className="lp-arrow lp-arrow-l" aria-label="Previous" onClick={() => step(-1)}>‹</button>
      <div className={wide ? 'lp-track lp-track-wide' : 'lp-track'} ref={track}>{children}</div>
      <button className="lp-arrow lp-arrow-r" aria-label="Next" onClick={() => step(1)}>›</button>
    </div>
  )
}

// Unsplash photos (free licence), loaded straight from Unsplash's image CDN at the size needed.
export const img = (id, w = 800) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=75`

// Hero background: photos fade from one to the next every 6 seconds.
function HeroPhotos({ photos, chips }) {
  const [i, setI] = useState(0)
  useEffect(() => {
    if (photos.length < 2) return
    const t = setInterval(() => setI((n) => (n + 1) % photos.length), 6000)
    return () => clearInterval(t)
  }, [photos.length])
  return (
    <div className="lp-hero-media" aria-hidden="true">
      {photos.map((p, n) => <img key={p} src={img(p, 1600)} alt="" className={n === i ? 'on' : ''} />)}
      <div className="lp-hero-fade" />
      {chips.map((t, n) => <span key={t} className={`lp-float lp-float-${n}`}>{t}</span>)}
      {photos.length > 1 && <div className="lp-dots">{photos.map((p, n) => <i key={p} className={n === i ? 'on' : ''} />)}</div>}
    </div>
  )
}

function Steps({ steps, vertical }) {
  return (
    <ol className={vertical ? 'lp-steps lp-steps-v' : 'lp-steps'}>
      {steps.map(([title, text], i) => <li key={title}><span className="lp-num">{i + 1}</span><h3>{title}</h3><p>{text}</p></li>)}
    </ol>
  )
}

function Cards({ items, icons }) {
  return (
    <div className="lp-feats">
      {items.map(([title, text], n) => (
        <div key={title} className="lp-feat">{icons?.[n] && <span className="lp-ficon">{icons[n]}</span>}<h3>{title}</h3><p>{text}</p></div>
      ))}
    </div>
  )
}

function Prose({ sections }) {
  return sections.map(([h, p]) => (
    <section key={h || p.slice(0, 20)}>{h && <h2 className="lp-h3">{h}</h2>}{(Array.isArray(p) ? p : [p]).map((t) => <p key={t}>{t}</p>)}</section>
  ))
}

// ---------------- about ----------------

function About({ site }) {
  const a = site.about
  useMeta(`About ${site.brand}`, a.lead)
  return (
    <>
      <PageHead eyebrow={`About ${site.brand}`} title={a.title} lead={a.lead} photo={a.photo} />
      <section className="lp-sec lp-pt0"><div className="lp-wrap lp-narrow lp-prose"><Prose sections={a.story} /></div></section>
      {a.picture && (
        <section className="lp-sec lp-pt0"><div className="lp-wrap">
          <picture>
            <source media="(max-width: 640px)" srcSet={a.picture.phone} width="800" height="2152" />
            <img src={a.picture.wide} alt={a.picture.alt} width="2200" height="1310" loading="lazy" style={{ display: 'block', width: '100%', height: 'auto' }} />
          </picture>
        </div></section>
      )}
      <section className="lp-sec lp-alt">
        <div className="lp-wrap"><h2 className="lp-h2">What we believe</h2><Cards items={a.values} /></div>
      </section>
      <section className="lp-sec">
        <div className="lp-wrap lp-narrow lp-prose">
          <h2 className="lp-h2">The team</h2>
          <p>{a.team}</p>
          <p>Questions, ideas or press? <Link to="/contact">Write to us</Link>.</p>
        </div>
      </section>
      <CtaBand title={site.home.finalTitle} to={site.home.ctas[0][0]} label={site.home.ctas[0][1]} />
    </>
  )
}

// ---------------- contact ----------------

function Contact({ site }) {
  const c = site.contact
  useMeta(`Contact ${site.brand}`, c.lead)
  const asked = useSearchParams()[0].get('topic')   // /contact?topic=safety
  const [form, setForm] = useState({ name: '', email: '', topic: c.topics.some(([v]) => v === asked) ? asked : c.topics[0][0], message: '', website: '' })
  const [sent, setSent] = useState(false)
  const { busy, error, run } = useAction()
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const submit = (e) => {
    e.preventDefault()
    run(async () => { await post('/site/contact', { app: appName(), ...form }); setSent(true) })
  }
  return (
    <>
      <PageHead eyebrow="Contact" title="Talk to us" lead={c.lead} photo={c.photo} />
      <section className="lp-sec lp-pt0">
        <div className="lp-wrap lp-contact">
          <div className="lp-feat">
            {sent ? (
              <div className="lp-prose">
                <h2 className="lp-h3">Thanks, {form.name.split(' ')[0]}.</h2>
                <p>Your message reached our team. We reply by email to <b>{form.email}</b>, usually within two working days.</p>
              </div>
            ) : (
              <CheckedForm className="lp-form" onSubmit={submit}>
                <label>Your name<input required maxLength={80} value={form.name} onChange={set('name')} /></label>
                <label>Email<input type="email" required maxLength={200} value={form.email} onChange={set('email')} /></label>
                <label>What is it about?
                  <select value={form.topic} onChange={set('topic')}>{c.topics.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                </label>
                <label>Message<textarea required minLength={10} maxLength={3000} rows={6} value={form.message} onChange={set('message')} /></label>
                {/* hidden from people; bots fill it in */}
                <input className="lp-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={set('website')} />
                <button className="lp-btn" disabled={busy}>{busy ? 'Sending…' : 'Send message'}</button>
                <Err>{error}</Err>
              </CheckedForm>
            )}
          </div>
          <div className="lp-prose">
            <h2 className="lp-h3">Other ways to reach us</h2>
            <p><b>Urgent safety problem?</b> If anyone is in danger, call <b>112</b> first. Women's helpline: <b>181</b>. Then report the person inside the app so we can act fast.</p>
            <p><b>Complaints</b> go to our <Link to="/legal/grievance">Grievance Officer</Link>.</p>
            <p><b>Delete your account:</b> <Link to="/legal/delete-account">see how</Link>.</p>
            {c.email && !c.email.startsWith('[') && <p><b>Email:</b> {c.email}</p>}
          </div>
        </div>
      </section>
    </>
  )
}

// ---------------- safety ----------------

function SafetyPage({ site }) {
  const s = site.safetyPage
  useMeta(`Staying safe on ${site.brand}`, s.lead)
  return (
    <>
      <PageHead eyebrow="Safety" title={s.title} lead={s.lead} photo={s.photo} />
      <section className="lp-sec lp-pt0">
        <div className="lp-wrap">
          <div className="lp-emergency"><b>In danger right now?</b> Call <b>112</b>. Women's helpline: <b>181</b>.</div>
          <div className="lp-feats">
            {s.groups.map(({ title, items }) => (
              <div key={title} className="lp-feat">
                <h3>{title}</h3>
                <ul className="lp-list">{items.map((i) => <li key={i}>{i}</li>)}</ul>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="lp-sec lp-alt">
        <div className="lp-wrap"><h2 className="lp-h2">What we do</h2><Cards items={site.home.safety} /></div>
      </section>
      <section className="lp-sec">
        <div className="lp-wrap lp-narrow lp-prose">
          <h2 className="lp-h2">Report something</h2>
          <p>Use <b>Report or block</b> on any profile or chat inside the app. Every report is read by a person on our team. For anything else, <Link to="/contact">contact us</Link> and choose “Safety”.</p>
        </div>
      </section>
    </>
  )
}

// ---------------- blog ----------------

function PostCards({ posts, carousel }) {
  const cards = posts.map((p) => (
        <Link key={p.slug} to={`/blog/${p.slug}`} className="lp-post">
          {p.photo && <img src={img(p.photo, 700)} alt="" loading="lazy" />}
          <span className="lp-post-tag">{p.tag}</span>
          <h3>{p.title}</h3>
          <p>{p.summary}</p>
          <span className="lp-small">{p.readMins} min read</span>
        </Link>
      ))
  return carousel ? <Carousel wide>{cards}</Carousel> : <div className="lp-posts">{cards}</div>
}

function Blog({ site }) {
  useMeta(`${site.brand} blog`, site.blogLead)
  return (
    <>
      <PageHead eyebrow="Blog" title={site.blogTitle} lead={site.blogLead} photo={site.blogPhoto} />
      <section className="lp-sec lp-pt0"><div className="lp-wrap"><PostCards posts={site.blog} /></div></section>
    </>
  )
}

function Post({ site }) {
  const { slug: s } = useParams()
  const p = site.blog.find((x) => x.slug === s)
  useMeta(p ? `${p.title} — ${site.brand}` : site.brand, p?.summary)
  if (!p) return <Navigate to="/blog" />
  const more = site.blog.filter((x) => x.slug !== s).slice(0, 2)
  return (
    <>
      <PageHead eyebrow={p.tag} title={p.title} lead={p.summary} photo={p.photo} />
      <article className="lp-sec lp-pt0"><div className="lp-wrap lp-narrow lp-prose">
        <p className="lp-small">{p.readMins} min read</p>
        <Prose sections={p.body} />
      </div></article>
      <section className="lp-sec lp-alt"><div className="lp-wrap"><h2 className="lp-h2">Read next</h2><PostCards posts={more} /></div></section>
      <CtaBand title={site.home.finalTitle} to={site.home.ctas[0][0]} label={site.home.ctas[0][1]} />
    </>
  )
}

// ---------------- city and activity pages (for search engines) ----------------

const findCity = (site, s) => site.places.cities.find((c) => slug(c) === s)
const findAct = (site, s) => site.places.activities.find(([a]) => a === s)

function PlacesIndex({ site }) {
  const pl = site.places
  useMeta(`${pl.indexTitle} — ${site.brand}`, pl.indexLead)
  return (
    <>
      <PageHead eyebrow="Cities" title={pl.indexTitle} lead={pl.indexLead} photo={pl.photo} />
      <section className="lp-sec lp-pt0"><div className="lp-wrap">
        <div className="lp-citygrid">
          {pl.cities.map((c) => <Link key={c} to={`${pl.base}/${slug(c)}`} className="lp-feat lp-city"><h3>{c}</h3><span>{pl.cityLabel(c)} →</span></Link>)}
        </div>
      </div></section>
    </>
  )
}

function CityPage({ site }) {
  const pl = site.places
  const city = findCity(site, useParams().city)
  useMeta(city ? `${pl.cityLabel(city)} — ${site.brand}` : site.brand, city && pl.cityLead(city))
  if (!city) return <Navigate to={pl.base} />
  return (
    <>
      <PageHead eyebrow={city} title={pl.cityLabel(city)} lead={pl.cityLead(city)} photo={pl.photo} />
      <section className="lp-sec lp-pt0"><div className="lp-wrap">
        <h2 className="lp-h2">{pl.cityPick(city)}</h2>
        <div className="lp-posts">
          {pl.activities.map(([a, name, blurb, , photo]) => (
            <Link key={a} to={`${pl.base}/${slug(city)}/${a}`} className="lp-post">
              {photo && <img src={img(photo, 700)} alt="" loading="lazy" />}
              <h3>{name}</h3><p>{blurb}</p><span className="lp-more">{pl.activityLabel(name, city)} →</span>
            </Link>
          ))}
        </div>
      </div></section>
      <ProfileStrip site={site} title={site.profileMode === 'dating' ? `Singles in ${city}` : `Top companions in ${city}`} filter={(p) => p.city === city} />
      <section className="lp-sec"><div className="lp-wrap"><h2 className="lp-h2">How it works</h2><Steps steps={site.home.steps} /></div></section>
      <CtaBand title={pl.cityCta(city)} to={site.home.ctas[0][0]} label={site.home.ctas[0][1]} />
    </>
  )
}

function ActivityPage({ site }) {
  const pl = site.places
  const p = useParams()
  const city = findCity(site, p.city)
  const act = findAct(site, p.activity)
  useMeta(city && act ? `${pl.activityLabel(act[1], city)} — ${site.brand}` : site.brand, city && act && pl.activityLead(act[1], city))
  if (!city) return <Navigate to={pl.base} />
  if (!act) return <Navigate to={`${pl.base}/${slug(city)}`} />
  const [, name, blurb, tips] = act
  return (
    <>
      <PageHead eyebrow={city} title={pl.activityLabel(name, city)} lead={pl.activityLead(name, city)} photo={act[4]} />
      <section className="lp-sec lp-pt0"><div className="lp-wrap lp-narrow lp-prose">
        <p>{blurb}</p>
        <h2 className="lp-h3">Tips</h2>
        <ul className="lp-list">{tips.map((t) => <li key={t}>{t}</li>)}</ul>
        <p className="lp-small">{pl.placeNote}</p>
      </div></section>
      <ProfileStrip site={site} title={site.profileMode === 'dating' ? `Up for ${name.toLowerCase()} in ${city}` : `${name} companions in ${city}`} filter={(p) => p.city === city && p.activities.some((a) => a.toLowerCase().startsWith(name.toLowerCase().split(' ')[0]))} />
      <section className="lp-sec"><div className="lp-wrap">
        <h2 className="lp-h2">More in {city}</h2>
        <div className="lp-chips">
          {pl.activities.filter(([a]) => a !== act[0]).map(([a, n]) => <Link key={a} className="lp-chip-link" to={`${pl.base}/${slug(city)}/${a}`}>{n}</Link>)}
        </div>
      </div></section>
      <CtaBand title={pl.cityCta(city)} to={site.home.ctas[0][0]} label={site.home.ctas[0][1]} />
    </>
  )
}

// ---------------- become a companion (Saathi) ----------------

function Join({ site }) {
  const j = site.join
  useMeta(`Become a companion — ${site.brand}`, j.lead)
  return (
    <>
      <PageHead eyebrow="For companions" title={j.title} lead={j.lead} photo={j.photo}>
        <div className="lp-ctas"><Link to="/signin?role=companion" className="lp-btn">Apply as a companion</Link></div>
      </PageHead>
      <section className="lp-sec lp-alt"><div className="lp-wrap"><h2 className="lp-h2">Why companions join</h2><Cards items={j.why} /></div></section>
      {j.tiers && (
        <section className="lp-sec"><div className="lp-wrap">
          <p className="lp-kicker">Earning tiers</p>
          <h2 className="lp-h2">Choose your pace &amp; set your rate</h2>
          <p className="lp-lead">Estimated daily take-home after {site.brand}&apos;s {site.commissionPct ?? 20}% platform fee.</p>
          <div className="lp-plans">
            {j.tiers.map((t) => (
              <div key={t.name} className={t.hot ? 'lp-plan lp-plan-hot' : 'lp-plan'}>
                {t.hot && <span className="lp-plan-flag">{t.hot}</span>}
                <span className="lp-tier-tag">{t.tag}</span>
                <h3>{t.name}</h3>
                <div className="lp-price">{t.range}<small> {t.unit}</small></div>
                <p>{t.rate}</p>
                <ul>{t.items.map((i) => <li key={i}>{i}</li>)}</ul>
                <Link to={t.to} className={t.hot ? 'lp-btn' : 'lp-btn lp-btn-ghost'}>{t.cta}</Link>
              </div>
            ))}
          </div>
        </div></section>
      )}
      <EarningsCalculator site={site} />
      <section className="lp-sec"><div className="lp-wrap"><h2 className="lp-h2">How to get listed</h2><Steps steps={j.steps} /></div></section>
      <section className="lp-sec lp-alt"><div className="lp-wrap lp-narrow">
        <h2 className="lp-h2">How you get paid</h2>
        <div className="lp-prose">{j.pay.map((t) => <p key={t}>{t}</p>)}</div>
      </div></section>
      <section className="lp-sec lp-safety"><div className="lp-wrap">
        <h2 className="lp-h2">The rules</h2>
        <p className="lp-lead">Breaking these means removal from {site.brand}, and serious cases are reported to the police.</p>
        <ul className="lp-list lp-rules">{j.rules.map((r) => <li key={r}>{r}</li>)}</ul>
      </div></section>
      <section className="lp-sec"><div className="lp-wrap lp-narrow">
        <h2 className="lp-h2">Companion questions</h2>
        {j.faq.map(([q, a]) => <details key={q} className="lp-faq"><summary>{q}</summary><p>{a}</p></details>)}
      </div></section>
      <CtaBand title="Ready to apply?" text="It takes about ten minutes. Our team reviews every application." to="/signin?role=companion" label="Apply as a companion" />
    </>
  )
}

// ---------------- legal ----------------

function Legal({ site }) {
  const { page } = useParams()
  const doc = site.legal[page]
  useMeta(doc ? `${doc.title} — ${site.brand}` : site.brand)
  if (!doc) return <Navigate to="/" />
  return (
    <div className="lp-wrap lp-narrow lp-legal lp-prose">
      <h1 className="lp-h2">{doc.title}</h1>
      {inHindi() && <p className="lp-draft">This page is in English for now.</p>}
      {doc.body.some(([, p]) => /\[[A-Za-z ]+\]/.test(p)) && <p className="lp-draft">Draft for review. Replace the bracketed details and have a lawyer check this page before launch.</p>}
      {doc.body.map(([h, p]) => <section key={h}><h2 className="lp-h3">{h}</h2><p>{p}</p></section>)}
    </div>
  )
}

// ---------------- Discover (sample profiles for demos) ----------------

function Stars({ value }) {
  return <span className="lp-stars" aria-label={`${value} out of 5`}>★ {value.toFixed(1)}</span>
}

// Words that differ between the dating app and the companion app.
const words = (site) => site.profileMode === 'dating'
  ? { liveTitle: ['People', 'Near You'], liveLead: 'Real people, real vibes. Singles near you who want to make a plan.', people: 'people', person: 'person', featured: ['People', 'near you'], discoverTitle: 'Meet people near you', discoverLead: 'Browse verified singles by city and interest. Like someone, and if they like you back, you can chat.', more: 'More people in', back: '← Everyone', joinFor: 'Would love to', cta: ['💗 Like', '/signin'], cta2: ['💬 Message', '/signin'], note: 'Chat opens only after you both like each other. Phone numbers stay hidden until you both choose to share.' }
  : { liveTitle: ['Live', 'Profiles'], liveLead: 'Real people. Real vibes. Verified companions ready for your next plan.', people: 'companions', person: 'companion', featured: ['Featured', 'companions'], discoverTitle: 'Find your companion', discoverLead: 'Browse verified companions by city, activity and price. Send a request; contact details stay hidden until they accept.', more: 'More companions in', back: '← All companions', joinFor: 'Happy to join you for', cta: ['Send a booking request →', '/signin?role=seeker'], cta2: ['💬 Message', '/signin?role=seeker'], note: 'Public places only. Phone numbers stay hidden until both of you choose to share.' }

export function ProfileCard({ p, to, dating, note, badge, views, action }) {
  return (
    <Link to={to} className="lp-pcard">
      <div className="lp-pcard-img">
        <img src={img(p.photo, 420)} alt="" loading="lazy" />
        {p.online && <span className="lp-online" title="Online now" />}
        {badge ? <span className="lp-aibadge">{badge}</span> : p.verified && <span className="lp-vbadge">✓ Verified</span>}
        {action}
      </div>
      <div className="lp-pcard-body">
        <b>{p.name}, {p.age}</b>
        <span className="lp-pcard-city">📍 {p.city}{note && <em className="lp-near"> · {note}</em>}{typeof views === 'number' && <em className="lp-muted"> · 👁 {views}</em>}</span>
        {dating
          ? <span className="lp-pcard-job">{p.job}</span>
          : <div className="lp-pcard-row"><Stars value={p.rating} /></div>}
        <div className="lp-pcard-tags">{p.activities.slice(0, 2).map((a) => <i key={a}>{a}</i>)}</div>
      </div>
    </Link>
  )
}

// One endless row of cards that keeps moving; dir 1 = to the left, -1 = to the right.
// Pauses while the mouse is over it. nudge() is used by the arrow buttons.
function MarqueeRow({ children, dir = 1, speed = 40, paused, api }) {
  const track = useRef(null)
  const off = useRef(0)
  const kick = useRef(0)
  useEffect(() => {
    if (api) api.current = (n) => { kick.current += n }
    let last = performance.now(), raf
    const tick = (t) => {
      const el = track.current
      const dt = Math.min(64, t - last) / 1000
      last = t
      if (el) {
        const half = el.scrollWidth / 2
        let step = paused.current ? 0 : dir * speed * dt
        if (kick.current) { const k = kick.current * Math.min(1, dt * 6); step += k; kick.current -= k; if (Math.abs(kick.current) < 0.5) kick.current = 0 }
        off.current = (((off.current + step) % half) + half) % half
        el.style.transform = `translateX(${-off.current}px)`
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [dir, speed])
  return (
    <div className="lp-mq-row">
      <div className="lp-mq-track" ref={track}>{children}{children}</div>
    </div>
  )
}

function MiniCard({ p }) {
  return (
    <Link to={`/discover/${p.id}`} className="lp-mini" draggable="false">
      <div className="lp-mini-img">
        <img src={img(p.photo, 360)} alt="" loading="lazy" draggable="false" />
        {p.online && <span className="lp-online" title="Online now" />}
      </div>
      <b>{p.name}</b>
      <span>{p.city}</span>
    </Link>
  )
}

// "Showing companions near Noida · change" with a city picker and a re-detect button.
export function LocationBar({ site, loc }) {
  const w = words(site)
  const cities = Object.keys(CITY_COORDS)
  const far = loc.city && loc.source === 'gps' && loc.km > 150
  return (
    <div className="lp-locbar">
      <span className="lp-locpin" aria-hidden="true">📍</span>
      {loc.status === 'asking' && !loc.city && <span>Finding {w.people} near you…</span>}
      {loc.city && <span>{far ? <>We're not in your area yet. Showing the nearest city, <b>{loc.city}</b></> : <>Showing {w.people} near <b>{loc.city}</b></>}</span>}
      {!loc.city && loc.status !== 'asking' && <span>Choose your city to see {w.people} near you</span>}
      <select aria-label="Change city" value={loc.city || ''} onChange={(e) => e.target.value && chooseCity(e.target.value)}>
        <option value="">{loc.city ? 'Change city' : 'Select city'}</option>
        {cities.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <button type="button" className="lp-locbtn" onClick={detectCity}>Use my location</button>
    </div>
  )
}

export function LiveProfiles({ site }) {
  useLiveProfiles(site.demoProfiles)
  const people = site.demoProfiles || []   // hidden by Admin → AI: "Hide AI profiles"
  const paused = useRef(false)
  const a = useRef(null)
  const b = useRef(null)
  const loc = useMyCity()
  if (!people.length) return null
  const here = (p) => (loc.city && p.city === loc.city ? 1 : 0)
  const sorted = [...people].sort((x, y) => (here(y) - here(x)) || (y.online - x.online) || y.rating - x.rating)
  const row1 = sorted.filter((_, i) => i % 2 === 0).slice(0, 18)
  const row2 = sorted.filter((_, i) => i % 2 === 1).slice(0, 18)
  const w = words(site)
  const nudge = (n) => { a.current?.(n * 280); b.current?.(n * 280) }
  return (
    <section className="lp-sec lp-live">
      <div className="lp-wrap lp-live-head">
        <p className="lp-live-tag"><span className="lp-dot" />LIVE NOW</p>
        <h2 className="lp-h2">{w.liveTitle[0]} <span className="lp-grad-text">{w.liveTitle[1]}</span>{loc.city && <> near {loc.city}</>}</h2>
        <p className="lp-lead">{w.liveLead}</p>
        <LocationBar site={site} loc={loc} />
        <Link to="/discover" className="lp-live-all">View All →</Link>
      </div>
      <div className="lp-mq" onMouseEnter={() => { paused.current = true }} onMouseLeave={() => { paused.current = false }}>
        <button className="lp-arrow lp-arrow-l" aria-label="Previous" onClick={() => nudge(-1)}>‹</button>
        <MarqueeRow key={'a' + loc.city} api={a} paused={paused} dir={1}>{row1.map((p) => <MiniCard key={p.id} p={p} />)}</MarqueeRow>
        <MarqueeRow key={'b' + loc.city} api={b} paused={paused} dir={-1}>{row2.map((p) => <MiniCard key={p.id} p={p} />)}</MarqueeRow>
        <button className="lp-arrow lp-arrow-r" aria-label="Next" onClick={() => nudge(1)}>›</button>
      </div>
    </section>
  )
}

// A few matching profiles, shown on city and activity pages.
function ProfileStrip({ site, title, filter }) {
  useLiveProfiles(site.demoProfiles)
  const people = (site.demoProfiles || []).filter(filter).sort((a, b) => b.rating - a.rating).slice(0, 12)
  if (!people.length) return null
  return (
    <section className="lp-sec lp-alt">
      <div className="lp-wrap">
        <div className="lp-spread"><h2 className="lp-h2">{title}</h2><Link to="/discover">See all →</Link></div>
        <Carousel>{people.map((p) => <ProfileCard key={p.id} p={p} to={`/discover/${p.id}`} dating={site.profileMode === 'dating'} />)}</Carousel>
      </div>
    </section>
  )
}

function Services({ site }) {
  const groups = ['All', ...new Set(site.services.map((x) => x[1]))]
  const [g, setG] = useState('All')
  const list = site.services.filter((x) => g === 'All' || x[1] === g)
  const count = (name) => (site.demoProfiles || []).filter((p) => p.activities.includes(name)).length
  return (
    <section className="lp-sec">
      <div className="lp-wrap">
        <p className="lp-kicker">Find your kind of company</p>
        <h2 className="lp-h2">Our services</h2>
        <p className="lp-lead">{site.services.length} ways to spend time together. Pick one to see who offers it.</p>
        <div className="lp-fchips">{groups.map((x) => <button key={x} className={g === x ? 'lp-fchip on' : 'lp-fchip'} onClick={() => setG(x)}>{x}</button>)}</div>
        <Carousel key={g} interval={3000}>
          {list.map(([name, , photo, line]) => (
            <Link key={name} to={`/discover?activity=${encodeURIComponent(name)}`} className="lp-svc-card">
              <img src={img(photo, 500)} alt="" loading="lazy" />
              <span><b>{name}</b><i>{line}</i>{site.demoProfiles && <em>{count(name)} companions</em>}</span>
            </Link>
          ))}
        </Carousel>
      </div>
    </section>
  )
}

function Discover({ site }) {
  const { user } = useAuth()
  useLiveProfiles(site.demoProfiles)
  const people = site.demoProfiles || []   // hidden by Admin → AI: "Hide AI profiles"
  useMeta(`Discover companions — ${site.brand}`, 'Browse verified companions by city, activity and price.')
  const [params] = useSearchParams()
  const loc = useMyCity()
  const prefGender = user?.prefers === 'women' ? 'woman' : user?.prefers === 'men' ? 'man' : ''
  const [touched, setTouched] = useState(!!params.get('city'))
  const [genderTouched, setGenderTouched] = useState(!!params.get('gender'))
  const [f, setF] = useState({ q: '', city: params.get('city') || (loc.city && people.some((p) => p.city === loc.city) ? loc.city : ''), gender: params.get('gender') || prefGender, activity: params.get('activity') || '', max: '', sort: 'top', online: false })
  const [shown, setShown] = useState(24)
  const set = (k) => (e) => {
    if (k === 'city') setTouched(true)
    if (k === 'gender') setGenderTouched(true)
    setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
    setShown(24)
  }
  // When the user signs in with a saved "Interested in" preference, apply it unless they overrode the filter.
  useEffect(() => {
    if (!genderTouched && prefGender && f.gender !== prefGender) { setF((x) => ({ ...x, gender: prefGender })); setShown(24) }
  }, [prefGender]) // eslint-disable-line react-hooks/exhaustive-deps
  // When the location arrives (or the visitor picks a city in the bar), follow it unless they chose a city in the filters.
  useEffect(() => {
    if (!touched && loc.city && people.some((p) => p.city === loc.city)) { setF((x) => ({ ...x, city: loc.city })); setShown(24) }
  }, [loc.city]) // eslint-disable-line react-hooks/exhaustive-deps
  const [clicks, setClicks] = useState({})
  useEffect(() => {
    get(`/site/profile-clicks?app=${encodeURIComponent(appName())}`).then((d) => setClicks(d || {})).catch(() => {})
  }, [])
  const viewCount = (p) => Number(clicks[p.uid || p.id] || 0)
  const locMatch = (p) => (loc.city && p.city === loc.city ? 1 : 0)
  const joinedTs = (p) => { const t = Date.parse(p.joined || p.created_at || ''); return Number.isNaN(t) ? 0 : t }
  const cities = [...new Set(people.map((p) => p.city))].sort()
  const acts = site.services ? site.services.map((x) => x[0]) : [...new Set(people.flatMap((p) => p.activities))].sort()
  let list = people.filter((p) =>
    (!f.q || p.name.toLowerCase().includes(f.q.toLowerCase())) && (!f.city || p.city === f.city) &&
    (!f.gender || p.gender === f.gender) && (!f.activity || p.activities.includes(f.activity)) &&
    (!f.max || p.rate <= Number(f.max)) && (!f.online || p.online))
  // Default ranking: 1. Location, 2. Views, 3. Newly joined
  const byRecommended = (a, b) => (locMatch(b) - locMatch(a)) || (viewCount(b) - viewCount(a)) || (joinedTs(b) - joinedTs(a)) || String(b.id).localeCompare(String(a.id))
  const sorts = {
    top: byRecommended,
    views: (a, b) => (viewCount(b) - viewCount(a)) || (locMatch(b) - locMatch(a)) || (joinedTs(b) - joinedTs(a)),
    low: (a, b) => a.rate - b.rate,
    high: (a, b) => b.rate - a.rate,
    new: (a, b) => (joinedTs(b) - joinedTs(a)) || String(b.id).localeCompare(String(a.id)),
  }
  list = [...list].sort(sorts[f.sort] || byRecommended)
  return (
    <>
      <PageHead eyebrow="Discover" title={words(site).discoverTitle} lead={words(site).discoverLead} photo={site.places.photo} />
      <section className="lp-sec lp-pt0">
        <div className="lp-wrap">
          <LocationBar site={site} loc={loc} />
          <div className="lp-filters">
            <input placeholder="Search by name" value={f.q} onChange={set('q')} />
            <select value={f.city} onChange={set('city')}><option value="">All cities</option>{cities.map((c) => <option key={c}>{c}</option>)}</select>
            <select value={f.gender} onChange={set('gender')}><option value="">Anyone</option><option value="woman">Women</option><option value="man">Men</option></select>
            <select value={f.activity} onChange={set('activity')}><option value="">{site.profileMode === 'dating' ? 'Any interest' : 'Any activity'}</option>{acts.map((a) => <option key={a}>{a}</option>)}</select>
            {site.profileMode !== 'dating' && <select value={f.max} onChange={set('max')}><option value="">Any price</option>{[800, 1000, 1500, 2000].map((m) => <option key={m} value={m}>Up to ₹{m.toLocaleString('en-IN')}/hr</option>)}</select>}
            {site.profileMode !== 'dating' && <select value={f.sort} onChange={set('sort')}><option value="top">Recommended (nearby &amp; viewed)</option><option value="views">Most viewed</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option><option value="new">Newest</option></select>}
            <label className="lp-toggle"><input type="checkbox" checked={f.online} onChange={set('online')} /> Online now</label>
          </div>
          <p className="lp-count">{list.length} {list.length === 1 ? words(site).person : words(site).people} found</p>
          {list.length ? (
            <div className="lp-pgrid">{list.slice(0, shown).map((p) => <ProfileCard key={p.id} p={p} to={`/discover/${p.id}`} dating={site.profileMode === 'dating'} badge={p.uid ? null : 'AI Preview'} views={viewCount(p)} />)}</div>
          ) : <p className="lp-lead">No one matches those filters. Try another city or activity.</p>}
          {shown < list.length && <div className="lp-center"><button className="lp-btn lp-btn-ghost" onClick={() => setShown(shown + 24)}>Show more</button></div>}
          <p className="lp-small lp-muted-note">AI Preview profiles let you try chatting instantly. Every real booking is for platonic company in a public place.</p>
        </div>
      </section>
    </>
  )
}

// Book / Message on a profile: not signed in → sign in (free; then come back here); signed in → go ahead.
// Sign-up is free: the profile page shows the cost (booking total, or the chat rate) and asks for money there.
function ProfileActions({ site, id, uid, name, profile }) {
  const { user } = useAuth()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const here = `/discover/${id}`
  const act = async (what) => {
    const back = encodeURIComponent(`${here}?go=${what}`)
    if (!user) return nav(`/signin?role=seeker&next=${back}`)
    if (!uid) return setNote(`This profile can't take requests yet. Open Explore to browse companions.`)
    if (what === 'book') {
      if (user.role !== 'seeker') return setNote('You are signed in as a companion. Booking is for people who book companions.')
      return nav(`/c/${uid}#book`)
    }
    setBusy(true); setNote('')
    try {
      await post(`/ai/profile-simulations/${uid}`, profile ? {
        name: profile.name,
        age: profile.age,
        gender: profile.gender,
        city: profile.city,
        languages: Array.isArray(profile.languages) ? profile.languages.join(', ') : (profile.languages || ''),
        interests: Array.isArray(profile.activities) ? profile.activities.join(', ') : '',
        bio: profile.bio || '',
      } : undefined)
      nav(`/saathi-chat/${uid}`)
    } catch (e) {
      setNote(e.message || 'Could not open AI chat right now.')
    } finally {
      setBusy(false)
    }
  }
  // coming back after signing in: carry on with what they clicked
  const go = params.get('go')
  useEffect(() => {
    if (go && user) { setParams({}, { replace: true }); act(go) }
  }, [go, user?.user_id]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="lp-ctas lp-profile-ctas">
        <button type="button" className="lp-btn" disabled={busy} onClick={() => act('message')}>{busy ? 'Opening chat…' : `💬 Chat with ${name}`}</button>
        <button type="button" className="lp-btn lp-btn-ghost" onClick={() => act('book')}>Send a booking request →</button>
      </div>
      {!user && <p className="lp-small lp-muted">Browsing and signing up are free. Sign in to start chatting with {name}.</p>}
      {note && <p className="lp-note-box">{note} {user && <Link to="/"><b>Open Explore →</b></Link>}</p>}
    </>
  )
}

function ProfileView({ site }) {
  useLiveProfiles(site.demoProfiles)
  const { id } = useParams()
  const p = (site.demoProfiles || []).find((x) => x.id === id)
  const clickedRef = useRef(null)
  useEffect(() => {
    if (!p) return
    const key = p.uid || p.id
    if (clickedRef.current === key) return
    clickedRef.current = key
    post(`/profiles/${encodeURIComponent(key)}/click`, { app: appName(), profile_name: p.name, source: 'discover', details: detailsAllowed() }).catch(() => {})
  }, [p])
  useMeta(p ? `${p.name} — ${site.brand}` : site.brand, p?.bio)
  if (!p) return <Navigate to="/discover" />
  const similar = (site.demoProfiles || []).filter((x) => x.id !== p.id && x.city === p.city).slice(0, 12)
  return (
    <>
      <section className="lp-sec">
        <div className="lp-wrap">
          <Link to="/discover" className="lp-back">{words(site).back}</Link>
          <div className="lp-profile">
            <div className="lp-profile-photo">
              <img src={img(p.photo, 900)} alt="" />
              {p.online && <span className="lp-online-tag"><span className="lp-dot" />Online now</span>}
            </div>
            <div>
              <h1 className="lp-h1 lp-h1-sm">{p.name}, {p.age}</h1>
              <p className="lp-profile-meta">📍 {p.city} · {p.job} {p.verified && <span className="lp-vbadge lp-vbadge-inline">✓ Verified</span>}</p>
              <div className="lp-profile-stats">
                {site.profileMode === 'dating' ? (
                  <>
                    <div><b>{p.age}</b><span>years old</span></div>
                    <div><b>{p.activities.length}</b><span>shared plans</span></div>
                    <div><b>{p.languages.length}</b><span>{p.languages.join(', ')}</span></div>
                  </>
                ) : (
                  <>
                    <div><b>₹{p.rate.toLocaleString('en-IN')}</b><span>per hour</span></div>
                    <div><b>★ {p.rating.toFixed(1)}</b><span>{p.reviews} reviews</span></div>
                    <div><b>{p.languages.length}</b><span>{p.languages.join(', ')}</span></div>
                  </>
                )}
              </div>
              <h2 className="lp-h3">About</h2>
              <p className="lp-prose-p">{p.bio}</p>
              <h2 className="lp-h3">{words(site).joinFor}</h2>
              <div className="lp-chips">{p.activities.map((a) => <span key={a}>{a}</span>)}</div>
              {site.profileMode !== 'dating' ? <ProfileActions site={site} id={p.id} uid={p.uid} name={p.name} profile={p} /> : (
                <div className="lp-ctas lp-profile-ctas">
                  <Link to={words(site).cta[1]} className="lp-btn">{words(site).cta[0]}</Link>
                  <Link to={words(site).cta2[1]} className="lp-btn lp-btn-ghost">{words(site).cta2[0]}</Link>
                </div>
              )}
              <p className="lp-small lp-muted">{words(site).note} Member since {p.joined}.</p>
            </div>
          </div>
        </div>
      </section>
      {similar.length > 0 && (
        <section className="lp-sec lp-alt">
          <div className="lp-wrap">
            <h2 className="lp-h2">{words(site).more} {p.city}</h2>
            <Carousel>{similar.map((x) => <ProfileCard key={x.id} p={x} to={`/discover/${x.id}`} dating={site.profileMode === 'dating'} />)}</Carousel>
          </div>
        </section>
      )}
    </>
  )
}
