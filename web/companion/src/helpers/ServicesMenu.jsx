// The drop-down under "Services" in the top menu: the main categories first; the services of a category, with prices,
// show beside it when the mouse is on it (or it is clicked). On a phone they unfold under the category.
// The list comes from Admin → Services & prices. Layout.jsx opens and closes the drop-down.
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '@shared/api.js'
import { CATEGORY_ICONS, SERVICE_ICONS } from './content.js'
import { priceLine } from './HelperSite.jsx'
import './helpers.css'

let saved = null   // asked for once per visit, not again on every page

const wide = () => window.matchMedia('(min-width: 1121px)').matches

export default function ServicesMenu({ open, onPick }) {
  const [cat, setCat] = useState(saved)
  const [on, setOn] = useState(null)   // the category whose services are showing
  const timer = useRef(null)
  useEffect(() => {
    if (saved) return undefined
    let here = true
    get('/service-catalogue').then((c) => { saved = c; if (here) setCat(c) }).catch(() => {})   // the link below still works
    return () => { here = false }
  }, [])
  useEffect(() => { if (!open) setOn(null); return () => clearTimeout(timer.current) }, [open])
  // a short wait, so that crossing another category on the way to the services doesn't switch to it
  const hover = (e, key) => {
    if (e.pointerType !== 'mouse' || !wide()) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOn(key), on ? 150 : 0)
  }
  const stay = () => clearTimeout(timer.current)
  const services = cat?.services || []
  return (
    <div className="sm">
      {Object.entries(cat?.categories || {}).map(([key, name]) => {
        const list = services.filter((s) => s.category === key)
        if (!list.length) return null
        return (
          <div key={key} className={on === key ? 'sm-cat on' : 'sm-cat'}>
            <button type="button" aria-expanded={on === key} onPointerEnter={(e) => hover(e, key)} onPointerLeave={stay}
              onClick={() => { stay(); setOn(on === key && !wide() ? null : key) }}>
              <span aria-hidden="true">{CATEGORY_ICONS[key]}</span><b>{name}</b>
              <svg viewBox="0 0 8 12" width="8" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1.5 1l5 5-5 5" /></svg>
            </button>
            <div className="sm-list" hidden={on !== key} onPointerEnter={stay}>
              {list.map((s) => (
                <Link key={s.slug} to={`/book/${s.slug}`} className="sm-svc" onClick={onPick}>
                  <span aria-hidden="true">{SERVICE_ICONS[s.slug] || CATEGORY_ICONS[key] || '✨'}</span>
                  <span><b>{s.name.replace(/\s*\(.*\)$/, '')}</b><small>{priceLine(s).split(' · ')[0]}</small></span>
                </Link>
              ))}
            </div>
          </div>
        )
      })}
      <Link to="/our-services" className="sm-all" onClick={onPick}>All services and prices →</Link>
    </div>
  )
}
