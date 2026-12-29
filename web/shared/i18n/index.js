// Hindi for the helper website. The pages are written in English; hi.js says what each text is in Hindi, and our own JSX
// runtime (jsx-runtime.js, switched on in vite.companion.config.js) swaps the text when an element is made. So a page needs
// no extra code: a text that isn't in hi.js simply stays in English.
//   'Joining is free': '…'            one text
//   '{#} of {#}'             {#} stands for a number only
//   'Hello {}, you have {} jobs': '…{0}…{1}…'    a text with changing parts; {0} is the first of them
// What people typed themselves (chats, names) must not be swapped: put translate="no" on the element around it.
import { useSyncExternalStore } from 'react'

export { createElement, Fragment } from 'react'

const KEY = 'saathi.lang'
export const LANGS = [['en', 'English'], ['hi', 'हिन्दी']]
let lang = 'en'
let words = null       // Map: English → Hindi
let patterns = []      // [regular expression, Hindi]
let cache = new Map()
let extra = {}          // names of services with their Hindi name from Admin
let where = () => false // which pages can be in Hindi at all: main.jsx says so
const listeners = new Set()

export const getLang = () => lang
export const inHindi = () => lang === 'hi' && !!words && where()
export const offered = () => where()
export const onlyWhere = (fn) => { where = fn }
export const useLang = () => useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn) }, getLang)

export async function setLang(to) {
  if (to === 'hi' && !words) add((await import('./hi.js')).default)
  lang = to === 'hi' ? 'hi' : 'en'
  try { localStorage.setItem(KEY, lang) } catch { /* private mode */ }
  document.documentElement.lang = lang === 'hi' ? 'hi' : 'en'
  listeners.forEach((fn) => fn())
}

// The language chosen on this device, or the one in the address (?lang=hi, for links on Hindi posters).
export async function startLang() {
  const ask = window.confirm.bind(window)
  window.confirm = (text) => ask(tr(text))
  let to = null
  try { to = new URLSearchParams(window.location.search).get('lang') || localStorage.getItem(KEY) } catch { /* private mode */ }
  if (to === 'hi' || to === 'en') await setLang(to).catch(() => {})   // no connection: stay in English
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
function add(dictionary) {
  words = words || new Map()
  for (const [en, hi] of Object.entries(dictionary)) {
    if (/\{#?\}/.test(en)) patterns.push([new RegExp(`^${en.split(/(\{#?\})/).map((x) => (x === '{}' ? '([\\s\\S]+?)' : x === '{#}' ? '([\\d.,]+)' : escape(x))).join('')}$`), hi])
    else words.set(en, hi)
  }
  cache = new Map()
}

// Hindi names of services, from Admin → Services & prices
export function addNames(names) {
  if (Object.entries(names).every(([en, hi]) => extra[en] === hi)) return
  extra = { ...extra, ...names }
  cache = new Map()
}
const exact = (s) => extra[s] ?? words.get(s) ?? null
function pattern(s) {
  for (const [re, hi] of patterns) {
    const m = re.exec(s)
    if (m) return hi.replace(/\{(\d)\}/g, (_, n) => tr(m[+n + 1]))
  }
  return null
}

function find(s) {
  if (!/[A-Za-z]/.test(s)) return s
  if (cache.has(s)) return cache.get(s)
  // the same text with an icon or an arrow around it counts as well
  const m = /^([^A-Za-z0-9"'₹(]*)([\s\S]*?)(\s*[→›…:]?)$/.exec(s)
  const bare = m && (m[1] || m[3]) && m[2]
  const inside = (hi) => (hi === null ? null : m[1] + hi + m[3])
  const out = exact(s) ?? (bare ? inside(exact(bare)) : null) ?? pattern(s) ?? (bare ? inside(pattern(bare)) : null)
  if (cache.size > 5000) cache.clear()
  cache.set(s, out)
  return out
}

// The text in Hindi, with the spaces around it kept; unchanged when we have no Hindi for it or the page is in English.
export function tr(text) {
  if (typeof text !== 'string' || !inHindi()) return text
  const s = text.trim()
  if (!s) return text
  const out = find(s)
  if (out === null) { window.i18nMissing?.add(s); return text }
  return out === s ? text : text.replace(s, () => out)
}

const isText = (c) => typeof c === 'string' || typeof c === 'number'
const isNothing = (c) => c === null || c === undefined || typeof c === 'boolean'

// "From ", "₹149", " an hour" next to each other are one text. The Hindi goes in the first place and the others become
// empty, so that the elements after them keep their place (and what is typed in them).
function children(list) {
  const out = list.slice()
  for (let i = 0; i < out.length; i++) {
    if (!isText(out[i])) continue
    let end = i
    for (let k = i + 1; k < out.length && (isText(out[k]) || isNothing(out[k])); k++) if (isText(out[k])) end = k
    const whole = out.slice(i, end + 1).filter(isText).join('')
    const s = whole.trim()
    const hi = s && find(s)
    if (end > i && hi) {
      out[i] = whole.replace(s, () => hi)
      for (let k = i + 1; k <= end; k++) out[k] = null
    } else for (let k = i; k <= end; k++) out[k] = tr(out[k])
    i = end
  }
  return out
}

const ATTRS = ['placeholder', 'aria-label', 'title', 'alt', 'label']
export function translated(props) {
  if (!props || !inHindi() || props.translate === 'no') return props
  let next = null
  const set = (key, value) => { if (value !== props[key]) { next = next || { ...props }; next[key] = value } }
  if (typeof props.children === 'string') set('children', tr(props.children))
  else if (Array.isArray(props.children)) set('children', children(props.children))
  for (const key of ATTRS) if (typeof props[key] === 'string') set(key, tr(props[key]))
  return next || props
}
