// Alerts on this phone for new requests, also while the app is closed: modules/job-alerts (Firebase) on Android, sent by
// services/common/push.py. The iPhone has none yet.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { requireOptionalNativeModule } from 'expo'
import { useCallback, useEffect, useState } from 'react'
import { AppState, PermissionsAndroid, Platform } from 'react-native'
import { beforeSignOut, get, post } from './api.js'
import { getLang, useLang } from './i18n.js'

const phone = Platform.OS === 'android' ? requireOptionalNativeModule('JobAlerts') : null
const OFF = 'alerts-off'         // switched off here by hand, on this phone
const ASKED = 'alerts-refused'   // refused for good: only the phone's settings can change it
const is = (key) => AsyncStorage.getItem(key).then((x) => x === '1', () => false)

// 'on', 'ask' (one tap away), 'denied' (only the phone's settings can change it) or 'none'
async function state() {
  if (!phone || phone.state() === 'unavailable' || !(await get('/notifications/phones')).android) return 'none'
  if (phone.state() === 'on') return await is(OFF) ? 'ask' : 'on'
  return Platform.Version < 33 || await is(ASKED) ? 'denied' : 'ask'
}

let sent = null   // what the server knows about this phone
async function register() {
  const me = { platform: 'android', token: await phone.token(), lang: getLang() }
  if (JSON.stringify(me) === JSON.stringify(sent)) return
  await post('/notifications/phones', me)
  sent = me
}
async function forget() {
  const me = sent
  sent = null
  if (me) await post('/notifications/phones/remove', me)
}
beforeSignOut(forget)   // the next person on this phone must not get this one's requests

export function useAlerts() {
  const [s, setS] = useState(null)
  const lang = useLang()
  const look = useCallback(() => state().then(async (x) => { setS(x); if (x === 'on') await register() }).catch(() => {}), [])
  useEffect(() => { look() }, [look, lang])
  useEffect(() => { const x = AppState.addEventListener('change', (a) => { if (a === 'active') look() }); return () => x.remove() }, [look])   // back from the phone's settings
  return {
    state: s,
    turnOn: async () => {
      if (phone.state() !== 'on' && Platform.Version >= 33) {
        const answer = await PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS')
        if (answer === 'never_ask_again') await AsyncStorage.setItem(ASKED, '1')
      }
      if (phone.state() === 'on') { await AsyncStorage.removeItem(OFF); await register() }
      setS(await state())
    },
    turnOff: async () => { await forget(); await AsyncStorage.setItem(OFF, '1'); setS('ask') },
    settings: () => phone.settings(),
    test: () => post('/notifications/phones/test'),
  }
}

export const clearAlert = (tag) => { try { phone?.clear(tag) } catch { /* nothing to clear */ } }
export const ring = () => { try { phone?.ring() } catch { /* it still shakes */ } }
export const quiet = () => { try { phone?.quiet() } catch { /* silent already */ } }
export const onAlert = (f) => { const x = phone?.addListener('request', f); return () => x?.remove() }
