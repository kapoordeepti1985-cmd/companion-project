// The visitor's cookie choice, kept in this browser only. Until they accept, a visit is counted without saying who it was
// (services/profile_service: record_site_visit). v2: the first notice promised nameless counts only, so everyone is asked again.
const KEY = 'cookie-consent-v2'
export const readConsent = () => { try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null } }
export const saveConsent = (choice) => {
  const v = { ...choice, at: new Date().toISOString() }
  try { localStorage.setItem(KEY, JSON.stringify(v)) } catch { /* private mode */ }
  return v
}
export const detailsAllowed = () => readConsent()?.analytics === true
export const ASK = 'saathi:cookie-choice'   // the footer's "Cookie choice" opens the notice again
export const askConsent = () => window.dispatchEvent(new Event(ASK))
