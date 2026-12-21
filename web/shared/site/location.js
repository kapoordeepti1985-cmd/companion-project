import { useEffect, useState } from 'react'

// City centres used to match a visitor's location to the nearest city we serve.
export const CITY_COORDS = {
  Delhi: [28.6139, 77.209], Noida: [28.5355, 77.391], Gurugram: [28.4595, 77.0266], Ghaziabad: [28.6692, 77.4538],
  Mumbai: [19.076, 72.8777], Pune: [18.5204, 73.8567], Bengaluru: [12.9716, 77.5946], Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707], Kolkata: [22.5726, 88.3639], Ahmedabad: [23.0225, 72.5714], Jaipur: [26.9124, 75.7873],
  Lucknow: [26.8467, 80.9462], Chandigarh: [30.7333, 76.7794], Indore: [22.7196, 75.8577], Kochi: [9.9312, 76.2673],
}

const KEY = 'my-city-v1'
const km = ([a, b], [c, d]) => {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(x))
}
export function nearestCity(lat, lng) {
  let best = null
  for (const [name, c] of Object.entries(CITY_COORDS)) {
    const d = km([lat, lng], c)
    if (!best || d < best.km) best = { city: name, km: Math.round(d) }
  }
  return best
}

// One shared value for the whole page: { city, km, source: 'gps' | 'manual' } or a status.
let state = { status: 'idle' }
try { const saved = JSON.parse(localStorage.getItem(KEY)); if (saved?.city) state = { status: 'ready', ...saved } } catch { /* storage off */ }
const subs = new Set()
const set = (s) => {
  state = s
  if (s.city) { try { localStorage.setItem(KEY, JSON.stringify({ city: s.city, km: s.km, source: s.source })) } catch { /* storage off */ } }
  subs.forEach((f) => f(state))
}

export function detectCity() {
  if (!navigator.geolocation) { set({ status: 'unsupported' }); return }
  set({ ...state, status: 'asking' })
  navigator.geolocation.getCurrentPosition(
    (pos) => { const n = nearestCity(pos.coords.latitude, pos.coords.longitude); set({ status: 'ready', source: 'gps', ...n }) },
    () => set({ status: state.city ? 'ready' : 'denied', city: state.city, km: state.km, source: state.source }),
    { timeout: 10000, maximumAge: 30 * 60 * 1000 },
  )
}
export const chooseCity = (city) => set({ status: 'ready', city, km: 0, source: 'manual' })
export const clearCity = () => { try { localStorage.removeItem(KEY) } catch { /* storage off */ } set({ status: 'idle' }) }

// React hook: asks for the location once, the first time any page needs it.
export function useMyCity() {
  const [s, setS] = useState(state)
  useEffect(() => {
    subs.add(setS)
    if (state.status === 'idle') detectCity()
    return () => subs.delete(setS)
  }, [])
  return s
}
