// Alerts on this phone for new requests, also while the website or app is closed (services/common/push.py).
// In a browser and on the home screen: the browser's own notifications (public/sw.js shows them). In the Android app: the
// app's JobAlerts part (app/android/.../JobAlerts.java).
import { useCallback, useEffect, useState } from 'react'
import { beforeLogout, get, post } from '@shared/api.js'
import { getLang } from '@shared/i18n/index.js'
import { inApp } from '@shared/native.js'
import { phone } from './install.jsx'

const native = () => window.Capacitor?.Plugins?.JobAlerts
const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const OFF = 'alerts-off'   // switched off here by hand, on this device
const off = (v) => { try { if (v === undefined) return localStorage.getItem(OFF) === '1'; v ? localStorage.setItem(OFF, '1') : localStorage.removeItem(OFF) } catch { /* private mode */ } return false }

// 'on', 'ask' (one tap away), 'denied' (only the phone's settings can change it), 'install' (an iPhone needs the website on
// its home screen first), 'later' (an app version without alerts) or 'none' (this browser can't)
async function state() {
  if (inApp()) {
    if (!native() || !(await get('/notifications/phones')).android) return 'later'
    const { state: s } = await native().status()
    return s === 'granted' ? (off() ? 'ask' : 'on') : s === 'denied' ? 'denied' : s === 'prompt' ? 'ask' : 'later'
  }
  if (!canPush()) return phone() === 'iphone' ? 'install' : 'none'
  if (Notification.permission === 'denied') return 'denied'
  return Notification.permission === 'granted' && !off() ? 'on' : 'ask'
}

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const same = (a, b) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i])

let sent = null   // what the server knows about this phone
// Tells the server where this phone gets its alerts. Done again each time the website opens: browsers change the address.
async function register() {
  let me
  if (inApp()) me = { platform: 'android', token: (await native().enable()).token }
  else {
    const reg = await navigator.serviceWorker.ready
    const key = bytes((await get('/notifications/phones')).key)
    let sub = await reg.pushManager.getSubscription()
    if (sub && !same(sub.options.applicationServerKey, key)) { await sub.unsubscribe(); sub = null }
    sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
    const { endpoint, keys } = sub.toJSON()
    me = { platform: 'web', endpoint, p256dh: keys.p256dh, auth: keys.auth }
  }
  me.lang = getLang()
  if (JSON.stringify(me) === JSON.stringify(sent)) return
  await post('/notifications/phones', me)
  sent = me
}

async function forget() {
  const me = sent
  sent = null
  if (me) await post('/notifications/phones/remove', me)
}
beforeLogout(forget)   // the next person on this phone must not get this one's requests

export function useAlerts() {
  const [s, setS] = useState(null)
  const look = useCallback(() => state().then(async (x) => { if (x === 'on') await register(); setS(x) }).catch(() => setS((x) => x || 'none')), [])
  useEffect(() => {
    look()
    const back = () => { if (!document.hidden) look() }   // they may come back from the phone's settings
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [look])
  return {
    state: s,
    turnOn: async () => {
      off(false)
      const answer = inApp() ? (await native().enable()).state : await Notification.requestPermission()
      if (answer === 'granted') await register()
      setS(await state())
    },
    turnOff: async () => { await forget(); off(true); setS('ask') },
    settings: inApp() && native()?.settings ? () => native().settings() : null,
    test: () => post('/notifications/phones/test'),
  }
}

// The phone's own notification goes away once the request is on the screen.
export async function closeNotification(tag) {
  try {
    if (inApp()) return await native()?.clear({ tag })
    const reg = await navigator.serviceWorker?.getRegistration()
    for (const n of (await reg?.getNotifications({ tag })) || []) n.close()
  } catch { /* nothing to close */ }
}
