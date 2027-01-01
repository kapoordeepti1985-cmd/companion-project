// English → Hindi for one text. The rules are the website's (web/shared/i18n/index.js): {} is a changing part, {#} a number.
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function translator(dictionary) {
  const words = new Map(), patterns = [], names = new Map()
  for (const [en, hi] of Object.entries(dictionary)) {
    if (/\{#?\}/.test(en)) patterns.push([new RegExp(`^${en.split(/(\{#?\})/).map((x) => (x === '{}' ? '([\\s\\S]+?)' : x === '{#}' ? '([\\d.,]+)' : escape(x))).join('')}$`), hi, en.replace(/\{#?\}/g, '').length])
    else words.set(en, hi)
  }
  patterns.sort((a, b) => b[2] - a[2])   // the one with the most fixed words first, or "{}, then {}" takes longer sentences
  const exact = (s) => names.get(s) ?? words.get(s) ?? null
  const pattern = (s) => {
    for (const [re, hi] of patterns) { const m = re.exec(s); if (m) return hi.replace(/\{(\d)\}/g, (_, n) => find(m[+n + 1])) }
    return null
  }
  function find(text) {
    if (typeof text !== 'string' || !/[A-Za-z]/.test(text)) return text
    const s = text.trim()
    const m = /^([^A-Za-z0-9"'₹(]*)([\s\S]*?)(\s*[→›…:]?)$/.exec(s)   // the same text with an icon or an arrow around it
    const bare = m && (m[1] || m[3]) && m[2]
    const inside = (hi) => (hi === null ? null : m[1] + hi + m[3])
    const out = exact(s) ?? (bare ? inside(exact(bare)) : null) ?? pattern(s) ?? (bare ? inside(pattern(bare)) : null)
    return out === null ? text : text.replace(s, () => out)
  }
  find.addNames = (services) => services.forEach((x) => x.name_hi && names.set(x.name, x.name_hi))   // Admin → Services & prices
  return find
}
