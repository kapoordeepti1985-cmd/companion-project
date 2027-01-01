// The website's own privacy policy, terms and grievance page, so that there is one text. [Placeholders] are filled as in
// web/shared/brand.js: from Admin → Website settings, and without them no name is invented.
import { helperLegal } from '../../../web/companion/src/helpers/content.js'
import { site } from '../../../web/companion/src/site.js'
import { payOnline, siteSettings } from './api.js'
import { fillIn } from './fill.js'

export const legalPage = (name) => {
  const page = helperLegal(site.legal, payOnline())[name]
  const fix = fillIn(siteSettings())
  return page && { title: page.title, body: page.body.map(([h, t]) => [fix(h), fix(t)]) }
}
