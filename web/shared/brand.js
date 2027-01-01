// The brand name, company name and contact details come from the server
// (Admin → Website settings), so they can change without editing code.
// The website text is written with the default brand name and [placeholders];
// applyBrand() swaps them for the saved values before the app first draws.

const KEY = 'site-settings-v1'

// placeholder in the text → setting that fills it
const PLACEHOLDERS = {
  '[company name]': 'company_name',
  '[support email]': 'support_email',
  '[support]': 'support_phone',
  '[optional phone number]': 'support_phone',
  '[registered address]': 'registered_address',
  '[postal address]': 'postal_address',
  '[city]': 'jurisdiction_city',
  '[privacy email]': 'privacy_email',
  '[Full name]': 'grievance_officer',
  '[designation]': 'grievance_designation',
  '[grievance email]': 'grievance_email',
}

let current = {}
export const brandSettings = () => current
// Admin → Features → "Online payment for bookings". Off: the customer pays the helper directly after the job.
export const payOnline = () => (current.features || {}).online_payment === true

// Admin → Features → "Checks before approving a helper". Off: the admin can approve anybody.
export const approvalChecks = () => (current.features || {}).approval_checks === true

// Admin → Helpers by area: we are only hiring helpers, and nobody can book yet.
export const hiring = () => (current.features || {}).helper_hiring === true

// Admin → Websites → "Test website": a private copy with pretend payments.
export const testSite = () => current.test_site === true

async function fetchSettings(app) {
  const r = await fetch(`/site/settings?app=${encodeURIComponent(app)}`)
  if (!r.ok) throw new Error(String(r.status))
  return r.json()
}

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))])
}

function makeReplacer(defaultBrand, s) {
  const pairs = []
  if (s.brand_name && s.brand_name !== defaultBrand) {
    const esc = defaultBrand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    pairs.push([new RegExp(`\\b${esc}\\b`, 'g'), s.brand_name])
  }
  const fill = { ...s, postal_address: s.postal_address || s.registered_address }
  for (const [ph, field] of Object.entries(PLACEHOLDERS)) {
    if (fill[field]) pairs.push([ph, fill[field]])
  }
  if (!pairs.length) return null
  return (text) => pairs.reduce((t, [from, to]) => (typeof from === 'string' ? t.split(from).join(to) : t.replace(from, to)), text)
}

// Rewrites every string inside the site's text objects, in place.
// Functions that build text (e.g. city page titles) get their results rewritten too.
function rewrite(obj, fix, seen = new Set()) {
  if (!obj || typeof obj !== 'object' || seen.has(obj)) return
  seen.add(obj)
  for (const k of Object.keys(obj)) {
    const v = obj[k]
    if (typeof v === 'string') obj[k] = fix(v)
    else if (typeof v === 'function') obj[k] = (...a) => { const out = v(...a); return typeof out === 'string' ? fix(out) : out }
    else if (v && typeof v === 'object' && !v.$$typeof) rewrite(v, fix, seen)
  }
}

// Build-time env fallbacks (Vite injects VITE_* variables from .env).
// Admin → Website settings override these whenever saved on the server.
function envDefaults() {
  const e = import.meta.env || {}
  const d = {}
  if (e.VITE_BRAND_NAME) d.brand_name = e.VITE_BRAND_NAME
  if (e.VITE_COMPANY_NAME) d.company_name = e.VITE_COMPANY_NAME
  if (e.VITE_SUPPORT_EMAIL) d.support_email = e.VITE_SUPPORT_EMAIL
  if (e.VITE_SUPPORT_PHONE) d.support_phone = e.VITE_SUPPORT_PHONE
  if (e.VITE_REGISTERED_ADDRESS) d.registered_address = e.VITE_REGISTERED_ADDRESS
  if (e.VITE_GRIEVANCE_OFFICER) d.grievance_officer = e.VITE_GRIEVANCE_OFFICER
  if (e.VITE_GRIEVANCE_EMAIL) d.grievance_email = e.VITE_GRIEVANCE_EMAIL
  return d
}

// Call once before the app first draws. Uses the last saved copy if the server is slow or down.
export async function applyBrand(app, ...texts) {
  const defaultBrand = texts[0]?.brand || ''
  let s = null
  try {
    s = await withTimeout(fetchSettings(app), 2500)
    try { localStorage.setItem(`${KEY}-${app}`, JSON.stringify(s)) } catch { /* private mode */ }
  } catch {
    try { s = JSON.parse(localStorage.getItem(`${KEY}-${app}`) || 'null') } catch { s = null }
  }
  const merged = { ...envDefaults(), ...(s || {}) }
  // Fallbacks so the public site never shows a raw [placeholder] for these: the company name falls back to the
  // brand, the privacy and grievance emails to the support email. Admin → Website settings lists what is missing.
  if (app === 'companion') {   // the owner's choice: no person's name on the website, only the brand and the shared mailbox
    if (!merged.company_name) merged.company_name = 'Mera Saathi'
    if (!merged.support_email) merged.support_email = 'info@mera-saathi.com'
    const plain = (t) => [
      [merged.grievance_officer, '[Full name], [designation], [company name].', 'The complaints team of [company name].'],
      [merged.registered_address, '[company name], [registered address], India', '[company name], India'],
      [merged.postal_address || merged.registered_address, ' Address: [postal address].', ''],
      [merged.jurisdiction_city, 'Courts in [city] have', 'The courts of India have'],
    ].reduce((s, [known, from, to]) => (known ? s : s.split(from).join(to)), t)
    texts.forEach((t) => rewrite(t, plain))
  }
  if (!merged.company_name && (merged.brand_name || defaultBrand)) merged.company_name = merged.brand_name || defaultBrand
  for (const k of ['privacy_email', 'grievance_email']) if (!merged[k] && merged.support_email) merged[k] = merged.support_email
  current = merged
  if (!merged.support_email) {   // no support email yet: point to the Contact page instead of showing [support email]
    const noEmail = (t) => t.split('email [support email]').join('write to us through the Contact page')
      .split('[support email]').join('our support team (see the Contact page)')
    texts.forEach((t) => rewrite(t, noEmail))
  }
  if (!merged.support_phone) {   // no phone yet: drop "Phone: [optional phone number]." instead of showing the placeholder
    const drop = (t) => t.split(' Phone: [optional phone number].').join('')
    texts.forEach((t) => rewrite(t, drop))
  }
  if (merged.hide_sample_profiles && texts[0]) texts[0].demoProfiles = null   // Admin → AI: "Hide AI profiles"
  if (Array.isArray(texts[0]?.helpline) && !merged.support_phone) {
    texts[0].helpline = texts[0].helpline.filter((h) => !String(h[0]).startsWith('['))   // no support phone yet: no row
  }
  const fix = makeReplacer(defaultBrand, merged)
  if (fix) texts.forEach((t) => rewrite(t, fix))
  if (current.brand_name) document.title = document.title.replace(defaultBrand, current.brand_name)
}
