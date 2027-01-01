// Talks to the same services as the website. The sign-in is the website's too: two cookies, kept by the phone itself.
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Platform } from 'react-native'

export const SITE = Constants.expoConfig.extra.api
export const BASE = Platform.OS === 'web' ? '' : SITE   // web: only for looking at the screens on a computer
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const NO_NET = 'No internet connection. Check it and try again.'

// ---- who is signed in: undefined = not known yet, null = nobody
let user, settings = {}
const listeners = new Set()
export const getUser = () => user
export function setUser(u) { user = u; listeners.forEach((f) => f()); if (u) keep('me', u) }
export const useUser = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, getUser, getUser)
export const feature = (name) => (settings.features || {})[name] === true
export const hiring = () => feature('helper_hiring')   // only hiring helpers for now: nobody can book yet (Admin → Helpers by area)
export const payOnline = () => feature('online_payment')

// ---- what was read last, to show it without a connection; wiped at sign-out
export const keep = (key, value) => AsyncStorage.setItem(`saved:${key}`, JSON.stringify(value)).catch(() => {})
export const kept = async (key) => { try { return JSON.parse(await AsyncStorage.getItem(`saved:${key}`)) } catch { return null } }
const wipe = async () => AsyncStorage.multiRemove((await AsyncStorage.getAllKeys()).filter((k) => k.startsWith('saved:') || k === 'requests-seen')).catch(() => {})

function why(body, status) {
  if (typeof body?.detail === 'string') return body.detail
  if (Array.isArray(body?.detail)) return body.detail.map((d) => `${(d.loc || []).slice(-1)[0]}: ${d.msg}`).join('; ')
  return `Request failed (${status})`
}

// The access lasts 30 minutes and is then renewed. True: renewed. False: the sign-in is over. Anything else (no signal, a busy
// server) is thrown, because the sign-in is still good and must not be taken for a sign-out.
let renewing = null
const renew = () => (renewing ||= send('POST', '/auth/refresh', {}).then((r) => { setUser(r.user); return true }, async (e) => {
  if (![401, 403].includes(e.status)) throw e
  await wipe(); setUser(null)
  return false
}).finally(() => { renewing = null }))
export const away = (e) => !!e.offline || e.status === 429 || e.status >= 500   // says nothing about who is signed in

async function send(method, path, body) {
  const stop = new AbortController(), form = body instanceof FormData
  const t = setTimeout(() => stop.abort(), form ? 120000 : 25000)
  try {
    let r
    try {
      r = await fetch(BASE + path, { method, credentials: 'include', signal: stop.signal,
        headers: { 'X-Requested-With': 'fetch', ...(body === undefined || form ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }) })
    } catch { throw Object.assign(new Error(NO_NET), { offline: true }) }
    const text = await r.text()
    let data = null
    try { data = text ? JSON.parse(text) : null } catch { /* not ours: an error page */ }
    if (!r.ok) throw Object.assign(new Error(why(data, r.status)), { status: r.status, again: r.headers.get('X-Not-Processed') === '1' })
    return data
  } finally { clearTimeout(t) }
}

export async function api(method, path, body) {
  for (let n = 0, renewed = false; ; n++) {
    try { return await send(method, path, body) } catch (first) {
      let e = first
      if (e.status === 401 && !renewed && !/^\/auth\/(otp|signup|password)/.test(path)) {
        try { renewed = await renew(); if (renewed) continue } catch (x) { e = Object.assign(x, { again: true }) }   // not renewed, so this never ran: safe to send again
      }
      // reading again is always safe; a change is sent again only if the server says it never started it
      if (n < 2 && (e.again || (method === 'GET' && (e.offline || [429, 502, 503, 504].includes(e.status))))) { await sleep(700 * 2 ** n); continue }
      throw e
    }
  }
}
export const get = (p) => api('GET', p)
export const post = (p, b = {}) => api('POST', p, b)
export const put = (p, b = {}) => api('PUT', p, b)
export const del = (p) => api('DELETE', p)
export function upload(p, fields) {
  const form = new FormData()
  for (const [k, v] of Object.entries(fields)) form.append(k, typeof v === 'object' ? v : String(v))
  return api('POST', p, form)
}
export const picture = (url) => (url && !/^https?:/.test(url) ? BASE + url : url)
export const siteSettings = () => settings

// Once, when the app opens.
export async function start() {
  const [s, me] = await Promise.all([get('/site/settings?app=companion').catch(() => kept('settings')), get('/auth/me').catch((e) => e)])
  if (s) { settings = s; keep('settings', s) }
  if (!(me instanceof Error)) setUser(me)
  else if (user === undefined) setUser(away(me) ? await kept('me') : null)   // no signal or a busy server: still signed in, with what was saved
}

const leaving = new Set()
export const beforeSignOut = (f) => { leaving.add(f) }   // runs while they are still signed in
export async function signOut() {
  await Promise.race([Promise.allSettled([...leaving].map((f) => f())), sleep(3000)])
  await post('/auth/logout').catch(() => {})
  await wipe()
  setUser(null)
}

// Reads a page's data. Without a connection: what was read last, and offline = true.
// path null: nothing to read.
export function useLoad(path) {
  const [s, set] = useState({})
  const live = useRef(path)
  live.current = path
  const load = useCallback(async () => {
    if (!path) return
    try {
      const data = await get(path)
      keep(path, data)
      if (live.current === path) set({ data })
    } catch (e) {
      const data = e.offline ? await kept(path) : null
      if (live.current === path) set((x) => (data ? { data, offline: true } : { ...x, error: e.message }))
    }
  }, [path])
  useEffect(() => { load() }, [load])
  return { ...s, reload: load, put: (data) => set({ data }) }
}

// One thing at a time: busy while it runs, and the reason when it fails.
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const on = useRef(false)
  const run = async (f) => {
    if (on.current) return
    on.current = true; setBusy(true); setError(null)
    try { await f() } catch (e) { setError(e.message) } finally { on.current = false; setBusy(false) }
  }
  return { busy, error, run, setError }
}
