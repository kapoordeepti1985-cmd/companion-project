// "Saathi on your phone [Install app]": a small line at the very top, only in a phone's browser. Once closed (or once
// installed) it stays away for 60 days. Not shown in the app, or when opened from the home screen.
import { useEffect, useState } from 'react'
import { Icon } from './icons.jsx'
import { install, InstallSteps, phone } from './install.jsx'

const KEY = 'install-line-closed'
const AWAY_MS = 60 * 24 * 3600 * 1000
const closed = () => { try { return Date.now() - Number(localStorage.getItem(KEY) || 0) < AWAY_MS } catch { return false } }

export default function HomeScreenHint({ brand }) {
  const [kind] = useState(phone)
  const [gone, setGone] = useState(closed)
  const [steps, setSteps] = useState(false)
  const close = () => { try { localStorage.setItem(KEY, String(Date.now())) } catch { /* private mode */ } setGone(true) }
  useEffect(() => {
    window.addEventListener('appinstalled', close)
    return () => window.removeEventListener('appinstalled', close)
  }, [])
  if (!kind || gone) return null
  // Chrome on Android can add it with one tap; every other browser needs the person to do it from the menu.
  const add = async () => {
    const answer = await install()
    if (answer === 'none') setSteps(!steps)
    else if (answer === 'accepted') close()
  }
  return (
    <section className="home-hint" aria-label="Add to home screen">
      <img src="/apple-touch-icon.png" alt="" width="36" height="36" />
      <span>{brand} on your phone</span>
      <button className="lp-install" onClick={add} aria-expanded={steps}><Icon name="download" size={18} />Install app</button>
      <button className="home-hint-x" onClick={close} aria-label="Close">✕</button>
      {steps && <InstallSteps kind={kind} />}
    </section>
  )
}
