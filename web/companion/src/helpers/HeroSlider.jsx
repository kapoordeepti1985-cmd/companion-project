// The top of the helper homepage: two columns, the words on the left and a photo on the right, changing together.
// Words and photos are heroSlides in content.js; the order, and which kinds of service have a slide, come from Admin →
// Services & prices.
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { heroSlides, photoUrl } from './content.js'
import { Icon, CATEGORY_ICONS, SERVICE_ICONS } from './icons.jsx'

const SECONDS = 4   // how long a slide stays
const img = ({ photo, zoom }, w) => `${photoUrl(photo, w, zoom && Math.round(w / 1.5))}${zoom ? `&crop=focalpoint&fp-x=${zoom[0]}&fp-y=${zoom[1]}&fp-z=${zoom[2]}` : ''}`

export default function HeroSlider({ catalogue, points, slides: words = heroSlides, label = 'What Saathi helps with',
  toKind = (key) => (key ? `/book?kind=${key}` : '/book'), toService = (s) => `/book/${s.slug}` }) {
  const all = catalogue?.services || []
  const order = Object.keys(catalogue?.categories || {})
  const [first, ...kinds] = words
  // a kind of service with everything switched off in Admin has no slide
  const slides = [first, ...kinds.map((s) => ({ ...s, services: all.filter((x) => x.category === s.key).slice(0, 4) }))
    .filter((s) => s.services.length).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))]
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [resting, setResting] = useState(false)   // the mouse or the keyboard is on a link: it must not change under the click
  const [seen, setSeen] = useState(1)             // photos are loaded one slide ahead, not all at once
  const touch = useRef(null)
  const count = slides.length
  const now = Math.min(at, count - 1)

  useEffect(() => { setSeen((n) => Math.max(n, now + 1)) }, [now])
  useEffect(() => {
    if (!playing || resting || count < 2) return undefined
    const next = () => { if (!document.hidden) setAt((now + 1) % count) }
    const t = setTimeout(next, SECONDS * 1000)
    document.addEventListener('visibilitychange', next)   // back from another tab: carry on
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', next) }
  }, [playing, resting, now, count])

  // after someone picks a slide it stays for its full time, then the slider moves on; only the pause button stops it
  const go = (n) => { setSeen(count); setAt((n + count) % count) }
  const onTouchEnd = (e) => {
    if (!touch.current) return
    const dx = e.changedTouches[0].clientX - touch.current.x
    const dy = e.changedTouches[0].clientY - touch.current.y
    touch.current = null
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(now + (dx < 0 ? 1 : -1))
  }

  return (
    <section className="hs" aria-roledescription="carousel" aria-label={label}
      onMouseOver={(e) => setResting(!!e.target.closest('.hs-slide a'))} onMouseLeave={() => setResting(false)}
      onFocus={(e) => { if (e.target.matches(':focus-visible')) setResting(true) }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setResting(false) }}
      onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }} onTouchEnd={onTouchEnd}>
      <div className="hs-stage">
        {slides.map((s, n) => {
          const Title = n === 0 ? 'h1' : 'h2'
          const [before, blue, after] = s.title
          return (
            <div key={s.key} className={n === now ? 'hs-slide on' : 'hs-slide'} role="group" aria-roledescription="slide" aria-label={`${n + 1} of ${count}`} inert={n !== now}>
              <div className="hs-photo">
                {n <= seen && <img alt="" src={img(s, 1400)} srcSet={s.photo.startsWith('/') ? undefined : `${img(s, 800)} 800w, ${img(s, 1400)} 1400w, ${img(s, 2000)} 2000w`}
                  sizes="(max-width: 860px) 100vw, 62vw" style={{ objectPosition: s.focus }} fetchPriority={n === 0 ? 'high' : 'low'} />}
              </div>
              <div className="lp-wrap hp-wide hs-in">
                <p className="hs-pill">{s.services ? CATEGORY_ICONS[s.key] : <Icon name="shield-check" />}{s.pill}</p>
                <Title className="hs-title">{before} <em>{blue}</em> {after}</Title>
                <p className="hs-text">{s.text}</p>
                <ul className={s.services ? 'hs-points hs-svcs' : 'hs-points'}>
                  {s.services
                    ? s.services.map((x) => <li key={x.slug}><Link to={toService(x)}>{SERVICE_ICONS[x.slug] || CATEGORY_ICONS[s.key]}<span>{x.name.replace(/\s*\(.*\)$/, '')}</span></Link></li>)
                    : points.map(([icon, text]) => <li key={text}><span><Icon name={icon} /><span>{text}</span></span></li>)}
                </ul>
                <Link to={toKind(s.services && s.key)} className="hs-go">{s.cta} <span aria-hidden="true">→</span></Link>
              </div>
            </div>
          )
        })}
      </div>
      {count > 1 && (
        <div className="hs-ctl">
          <button type="button" className="hs-step" aria-label="Previous" onClick={() => go(now - 1)}>‹</button>
          {slides.map((s, n) => <button key={s.key} type="button" className={n === now ? 'hs-dot on' : 'hs-dot'} aria-label={`Show: ${s.pill}`} aria-current={n === now || undefined} onClick={() => go(n)}><i /></button>)}
          <button type="button" className="hs-step" aria-label="Next" onClick={() => go(now + 1)}>›</button>
          <button type="button" className="hs-play" aria-label={playing ? 'Stop the slides' : 'Play the slides'} onClick={() => setPlaying(!playing)}>
            <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true">{playing ? <path d="M3 2h4v12H3zM9 2h4v12H9z" /> : <path d="M4 2l10 6-10 6z" />}</svg>
          </button>
        </div>
      )}
    </section>
  )
}
