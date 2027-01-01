// Installing the website as an app: the "Install app" button at the top right of every website page. On a narrow phone the
// top bar has no room for it: there it is in the ☰ menu, and in the line above the top bar (HomeScreenHint.jsx).
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { hasInstallOffer, likeApp, onInstallOffer, takeInstallOffer } from '@shared/native.js'
import { Modal } from '@shared/ui.jsx'
import { Icon } from './icons.jsx'

// The kind of phone, or null: a computer, the app itself, or a browser inside another app (those can't install it).
export const phone = () => {
  const ua = navigator.userAgent
  if (likeApp() || /FBAN|FBAV|Instagram|; wv\)/.test(ua)) return null
  // an iPad says it is a Mac, but has a touch screen
  return /iPhone|iPod|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iphone' : /Android/.test(ua) ? 'android' : null
}

// The browser's own install box. 'none': this browser has none (or it was used just now), so show the steps instead.
export async function install() {
  const offer = takeInstallOffer()
  if (!offer) return 'none'
  offer.prompt()
  return (await offer.userChoice).outcome   // 'accepted' or 'dismissed'
}

export function InstallSteps({ kind }) {
  return kind === 'iphone'
    ? <ol><li>Tap <b>Share</b> <ShareIcon /> in your browser. If you don't see it, tap <b>•••</b> first.</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>.</li></ol>
    : <ol><li>Open your browser's menu: <b>⋮</b> or <b>☰</b>.</li><li>Tap <b>Add to Home screen</b> or <b>Install app</b>.</li><li>Tap <b>Install</b> or <b>Add</b>.</li></ol>
}

const ShareIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 15V3m0 0L8 7m4-4 4 4M7 11H5v10h14V11h-2" />
  </svg>
)

// On a phone always (with the steps where the browser can't do it by itself); on a computer only while the browser
// offers it (Chrome and Edge, until it is installed).
export function InstallButton({ menu }) {
  const [kind] = useState(phone)
  const [offered, setOffered] = useState(hasInstallOffer)
  const [done, setDone] = useState(false)
  const [steps, setSteps] = useState(false)
  useEffect(() => {
    const installed = () => { setDone(true); setSteps(false) }
    window.addEventListener('appinstalled', installed)
    const stop = onInstallOffer(setOffered)
    return () => { window.removeEventListener('appinstalled', installed); stop() }
  }, [])
  if (done || !(kind || offered)) return null
  const go = async () => {
    const answer = await install()
    if (answer === 'accepted') setDone(true)
    else if (answer === 'none' && kind) setSteps(true)
  }
  return (
    <>
      <button type="button" aria-label="Install app" title="Install app" className={menu ? 'lp-install lp-install-menu' : 'lp-install'} onClick={go}><Icon name="download" size={18} /><span>Install app</span></button>
      {steps && createPortal(<Modal title="Install app" onClose={() => setSteps(false)}><div className="install-steps"><InstallSteps kind={kind} /></div></Modal>, document.body)}
    </>
  )
}
