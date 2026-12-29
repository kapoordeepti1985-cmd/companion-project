// "Add Saathi to your home screen": a small line at the top of the home page, only in a phone's browser. Once closed (or
// once added) it stays away for 60 days. Not shown in the app, or when opened from the home screen.
import { useEffect, useState } from 'react'
import { likeApp, takeInstallOffer } from '@shared/native.js'

const KEY = 'home-screen-hint-closed'
const AWAY_MS = 60 * 24 * 3600 * 1000
const phone = () => {
  const ua = navigator.userAgent
  if (likeApp() || /FBAN|FBAV|Instagram|; wv\)/.test(ua)) return null   // browsers inside other apps can't add it
  return /iPhone|iPod/.test(ua) ? 'iphone' : /Android/.test(ua) ? 'android' : null
}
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
    const offer = takeInstallOffer()
    if (!offer) return setSteps(!steps)
    offer.prompt()
    if ((await offer.userChoice).outcome === 'accepted') close()
  }
  return (
    <section className="home-hint" aria-label="Add to home screen">
      <img src="/apple-touch-icon.png" alt="" width="36" height="36" />
      <span>Add {brand} to your Home screen</span>
      <button className="small" onClick={add} aria-expanded={steps}>Add</button>
      <button className="home-hint-x" onClick={close} aria-label="Close">✕</button>
      {steps && (kind === 'iphone'
        ? <ol><li>Tap <b>Share</b> <ShareIcon /> in your browser. If you don't see it, tap <b>•••</b> first.</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>.</li></ol>
        : <ol><li>Open your browser's menu: <b>⋮</b> or <b>☰</b>.</li><li>Tap <b>Add to Home screen</b> or <b>Install app</b>.</li><li>Tap <b>Install</b> or <b>Add</b>.</li></ol>)}
    </section>
  )
}

const ShareIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 15V3m0 0L8 7m4-4 4 4M7 11H5v10h14V11h-2" />
  </svg>
)
