// Floating "Chat with support" button: WhatsApp and/or Telegram, set in Admin → Website settings.
// Shown only when at least one is set. Opens the person's own WhatsApp / Telegram app.
import { useState } from 'react'
import { brandSettings } from './brand.js'

export default function SupportButton({ brand }) {
  const s = brandSettings()
  const [open, setOpen] = useState(false)
  const wa = s.support_whatsapp
  const tg = s.support_telegram
  if (!wa && !tg) return null
  const name = s.brand_name || brand || 'support'
  const text = encodeURIComponent(`Hi ${name} team, I need help with `)
  const links = [
    wa && ['WhatsApp', `https://wa.me/${wa}?text=${text}`, 'support-wa'],
    tg && ['Telegram', `https://t.me/${tg}`, 'support-tg'],
  ].filter(Boolean)
  return (
    <div className="support-fab">
      {open && (
        <div className="support-menu" role="menu">
          <b>Questions about payments or safety?</b>
          <span className="small">Chat with our team. In an emergency call 112.</span>
          {links.map(([label, href, cls]) => (
            <a key={label} role="menuitem" className={`support-link ${cls}`} href={href} target="_blank" rel="noopener noreferrer">Chat on {label}</a>
          ))}
        </div>
      )}
      <button type="button" className="support-btn" aria-expanded={open} onClick={() => setOpen(!open)} aria-label="Chat with support">
        {open ? '✕' : '💬'}<span>Help</span>
      </button>
    </div>
  )
}
