// The drop-down under "Services" in the top menu: every service that can be booked, by kind, with its price.
// The list comes from Admin → Services & prices. Layout.jsx opens and closes it.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '@shared/api.js'
import { CATEGORY_ICONS, SERVICE_ICONS } from './content.js'
import { priceLine } from './HelperSite.jsx'
import './helpers.css'

let saved = null   // asked for once per visit, not again on every page

export default function ServicesMenu({ onPick }) {
  const [cat, setCat] = useState(saved)
  useEffect(() => {
    if (saved) return undefined
    let here = true
    get('/service-catalogue').then((c) => { saved = c; if (here) setCat(c) }).catch(() => {})   // the link below still works
    return () => { here = false }
  }, [])
  const services = cat?.services || []
  return (
    <div className="sm">
      <div className="sm-cols">
        {Object.entries(cat?.categories || {}).map(([key, name]) => {
          const list = services.filter((s) => s.category === key)
          if (!list.length) return null
          return (
            <div key={key} className="sm-col">
              <p className="sm-head"><span aria-hidden="true">{CATEGORY_ICONS[key]}</span> {name}</p>
              {list.map((s) => (
                <Link key={s.slug} to={`/book/${s.slug}`} className="sm-svc" onClick={onPick}>
                  <span aria-hidden="true">{SERVICE_ICONS[s.slug] || CATEGORY_ICONS[key] || '✨'}</span>
                  <span><b>{s.name.replace(/\s*\(.*\)$/, '')}</b><small>{priceLine(s).split(' · ')[0]}</small></span>
                </Link>
              ))}
            </div>
          )
        })}
      </div>
      <Link to="/our-services" className="sm-all" onClick={onPick}>All services and prices →</Link>
    </div>
  )
}
