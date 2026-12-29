// "What do you need help with?": search, or tap a kind of service and then the service. Used on the homepage, in the
// "Book a helper" popup and on the signed-in home. Categories, services, order and prices come from Admin → Services & prices.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CATEGORY_ICONS, SERVICE_ICONS } from './content.js'
import './helpers.css'

const priceShort = (s) => `${s.for_business ? '' : 'around '}₹${(s.price_paise / 100).toLocaleString('en-IN')}${s.price_type === 'hourly' ? '/hour' : ''}`

// other words people type for a service
const ALSO = {
  errands: 'grocery groceries medicine pharmacy queue bill parcel', home_setup: 'moving shifting unpack cleaning furniture', elder_company: 'parents mother father old senior care visit', hospital_visit: 'doctor clinic parents appointment',
  elder_outing: 'temple park walk parents senior', pension_bank: 'atm office form parents', kids_activities: 'child children baby babysitter tuition', dog_walk: 'pet', pet_sitting: 'dog cat', event_help: 'party birthday function', event_photos: 'photographer camera video',
  tech_setup: 'mobile computer wifi whatsapp repair', research_typing: 'computer excel', shopping_helper: 'market mall', personal_shopper: 'clothes fashion', wedding_shopping: 'marriage shaadi',
}
const words = (t) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && !['a', 'an', 'the', 'for', 'my', 'to', 'and', 'i', 'need', 'help'].includes(w))

export function find(services, categories, text) {
  const asked = words(text)
  if (!asked.length) return []
  return services.filter((s) => {
    const all = words(`${s.name} ${s.description || ''} ${categories[s.category] || ''} ${ALSO[s.slug] || ''}`)
    return asked.every((w) => all.some((x) => x.startsWith(w)))
  })
}

// onCategory: told which kind is open (the homepage shows its photo). onPick: called instead of following the link.
export default function ServicePicker({ cat, onCategory, onPick, selected }) {
  const kinds = Object.entries(cat.categories).filter(([key]) => cat.services.some((s) => s.category === key))
  const [kind, setKind] = useState(cat.services.find((s) => s.slug === selected)?.category || kinds[0]?.[0])
  const [text, setText] = useState('')
  const searching = words(text).length > 0
  const list = searching ? find(cat.services, cat.categories, text) : cat.services.filter((s) => s.category === kind)
  return (
    <div className="sp">
      <input type="search" className="sp-search" aria-label="Search for a service" placeholder="Search: medicines, hospital, dog…" value={text} onChange={(e) => setText(e.target.value)} />
      {!searching && (
        <div className="sp-kinds" role="group" aria-label="Kind of help">
          {kinds.map(([key, name]) => (
            <button key={key} type="button" aria-pressed={key === kind} className={key === kind ? 'on' : ''} onClick={() => { setKind(key); onCategory?.(key) }}>
              <span aria-hidden="true">{CATEGORY_ICONS[key] || '✨'}</span>{name}
            </button>
          ))}
        </div>
      )}
      <div className="sp-list" aria-live="polite">
        {list.map((s) => (
          <Link key={s.slug} to={`/book/${s.slug}`} className={s.slug === selected ? 'sp-svc on' : 'sp-svc'} onClick={onPick && ((e) => { e.preventDefault(); onPick(s.slug) })}>
            <span className="sp-ico" aria-hidden="true">{SERVICE_ICONS[s.slug] || CATEGORY_ICONS[s.category] || '✨'}</span>
            <span className="sp-name"><b>{s.name.replace(/\s*\(.*\)$/, '')}</b><small>{priceShort(s)}</small></span>
            <span className="sp-go" aria-hidden="true">›</span>
          </Link>
        ))}
        {!list.length && <p className="muted">Nothing found for “{text.trim()}”. Try another word, or <button type="button" className="tk-link" onClick={() => setText('')}>see all services</button>.</p>}
      </div>
    </div>
  )
}
