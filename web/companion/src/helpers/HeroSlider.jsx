// The big slider at the top of the helper homepage: one slide for each kind of service, with every service in it and
// its price. The services and their order come from Admin → Services & prices; the words and photos are heroSlides in content.js.
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CATEGORY_ICONS, heroSlides, SERVICE_ICONS } from './content.js'

const SECONDS = 8   // how long a slide stays
const img = ({ photo, zoom, side }, w) => `https://images.unsplash.com/${photo}?auto=format&fit=crop&w=${w}&q=70${zoom ? `&h=${Math.round(side ? w : w / 1.5)}&crop=focalpoint&fp-x=${zoom[0]}&fp-y=${zoom[1]}&fp-z=${zoom[2]}` : ''}`
const noBreak = (text) => text.replace(/(Around|about|min) (\S+)( h| min)?/g, (m) => m.replace(/ /g, '\u00a0'))   // keep "min 2 h" on one line
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export default function HeroSlider({ title, catalogue, failed, priceLine }) {
  const all = catalogue?.services || []
  const loading = !catalogue && !failed
  // a kind of service with everything switched off in Admin has no slide
  const order = Object.keys(catalogue?.categories || {})
  const slides = [...heroSlides].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)).map((s) => ({ ...s, services: all.filter((x) => x.category === s.key) }))
    .filter((s) => !catalogue || s.services.length)
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(() => !calm())
  const [resting, setResting] = useState(false)   // the mouse or the keyboard is on the slider
  const [seen, setSeen] = useState(1)             // photos are loaded one slide ahead, not all at once
  const touch = useRef(null)
  const tabs = useRef([])
  const count = slides.length
  const now = Math.min(at, Math.max(count - 1, 0))

  useEffect(() => {
    setSeen((n) => Math.max(n, now + 1))
    const tab = tabs.current[now]   // on a phone the tabs scroll sideways: keep the current one in view
    if (tab) tab.parentElement.scrollTo({ left: tab.offsetLeft - 20, behavior: calm() ? 'auto' : 'smooth' })
  }, [now])
  useEffect(() => {
    if (!playing || resting || count < 2) return undefined
    const t = setTimeout(() => { if (!document.hidden) setAt((now + 1) % count) }, SECONDS * 1000)
    const wake = () => { if (!document.hidden) setAt((now + 1) % count) }   // back from another tab: carry on
    document.addEventListener('visibilitychange', wake)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', wake) }
  }, [playing, resting, now, count])

  // someone who picks a slide wants to read it, so the slider stops moving by itself
  const go = (n) => { setPlaying(false); setAt((n + count) % count) }
  const onKey = (e) => {
    const n = { ArrowRight: now + 1, ArrowLeft: now - 1, Home: 0, End: count - 1 }[e.key]
    if (n === undefined) return
    e.preventDefault()
    go(n)
    tabs.current[(n + count) % count]?.focus()
  }
  const onTouchEnd = (e) => {
    if (!touch.current) return
    const dx = e.changedTouches[0].clientX - touch.current.x
    const dy = e.changedTouches[0].clientY - touch.current.y
    touch.current = null
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(now + (dx < 0 ? 1 : -1))
  }
  if (!count) return <section className="hs hs-empty"><div className="lp-wrap"><h1 className="hs-h1">{title}</h1></div></section>

  return (
    <section className="hs" aria-roledescription="carousel" aria-label="Our services"
      onMouseEnter={() => setResting(true)} onMouseLeave={() => setResting(false)}
      onFocus={(e) => { if (e.target.matches(':focus-visible')) setResting(true) }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setResting(false) }}
      onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }} onTouchEnd={onTouchEnd}>
      <div className="hs-top"><div className="lp-wrap"><h1 className="hs-h1">{title}</h1></div></div>
      <div className="hs-track" style={{ transform: `translateX(-${now * 100}%)` }}>
        {slides.map((s, n) => (
          <div key={s.key} id={`hs-${s.key}`} className="hs-slide" style={{ '--tone': s.tone }} role="tabpanel" aria-labelledby={`hs-tab-${s.key}`} inert={n !== now}>
            {n <= seen && (
              <img className={s.side ? 'hs-photo hs-side' : 'hs-photo'} alt="" src={img(s, 1400)} srcSet={`${img(s, 800)} 800w, ${img(s, 1400)} 1400w, ${img(s, 2000)} 2000w`}
                sizes="(max-width: 860px) 100vw, (max-width: 1500px) 65vw, 62rem" style={{ objectPosition: s.focus }} fetchPriority={n === 0 ? 'high' : 'low'} />
            )}
            <div className="lp-wrap hs-in">
              <h2 className="hs-title">{s.title}</h2>
              <p className="hs-text">{s.text}</p>
              <ul className="hs-list">
                {loading && [0, 1, 2, 3].map((k) => <li key={k} className="hs-wait" aria-hidden="true" />)}
                {s.services.map((x) => (
                  <li key={x.slug}>
                    <Link to={`/book/${x.slug}`} className="hs-svc">
                      <span className="hs-ico" aria-hidden="true">{SERVICE_ICONS[x.slug] || CATEGORY_ICONS[x.category] || '✨'}</span>
                      <span className="hs-name"><b>{x.name.replace(/\s*\(.*\)$/, '')}</b><span>{noBreak(priceLine(x)).split(' · ').map((part, k) => <span key={part}>{k > 0 && ' · '}{part}</span>)}</span></span>
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="lp-ctas">
                <Link to={s.to || '/book'} className="lp-btn lp-btn-light">{s.cta || 'Book a helper'} →</Link>
                <Link to="/become-a-helper" className="lp-btn hs-ghost">Become a helper</Link>
              </div>
            </div>
          </div>
        ))}
      </div>
      {count > 1 && (
        <div className="hs-bar">
          <div className="lp-wrap hs-bar-in">
            <div className="hs-tabs" role="tablist" aria-label="Kinds of service" onKeyDown={onKey}>
              {slides.map((s, n) => (
                <button key={s.key} id={`hs-tab-${s.key}`} type="button" role="tab" aria-selected={n === now} aria-controls={`hs-${s.key}`} tabIndex={n === now ? 0 : -1}
                  ref={(el) => { tabs.current[n] = el }} className={n === now ? 'on' : ''} onClick={() => go(n)}>
                  <span aria-hidden="true">{CATEGORY_ICONS[s.key]}</span>{s.tab}
                </button>
              ))}
            </div>
            <div className="hs-ctl">
              <button type="button" className="hs-step" aria-label="Previous slide" onClick={() => go(now - 1)}>‹</button>
              <button type="button" aria-label={playing ? 'Stop the slides' : 'Play the slides'} onClick={() => setPlaying(!playing)}>
                <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">{playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M4 2l10 6-10 6z" />}</svg>
              </button>
              <button type="button" className="hs-step" aria-label="Next slide" onClick={() => go(now + 1)}>›</button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
