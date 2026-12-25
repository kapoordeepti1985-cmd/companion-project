// Admin → Websites: the look of the website this page is on (each brand website has its own colours, fonts,
// corner rounding and extra CSS). Loaded once, before the page is drawn.
const FONT_STACK = (f) => (f && f !== 'System' ? `'${f}', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif` : '')

export function themeCss(t) {
  if (!t) return ''
  const c = t.colors || {}
  const vars = []
  for (const [k, v] of Object.entries(c)) vars.push(`--${k}: ${v};`)
  if (c.brand) vars.push('--brand-ink: #fff;')
  const body = FONT_STACK(t.font_body)
  const head = FONT_STACK(t.font_heading)
  let css = `:root, .companion, .lp { ${vars.join(' ')} }\n`
  if (t.dark_mode === 'off') css += `@media (prefers-color-scheme: dark) { :root, .companion, .lp { ${vars.join(' ')} } }\n`
  if (body) css += `:root, body, .lp, button, input, select, textarea { font-family: ${body}; }\n`
  if (head) css += `h1, h2, h3, .lp-h1, .lp-h2, .lp-h3 { font-family: ${head}; }\n`
  if (t.radius !== null && t.radius !== undefined) {
    css += `button, .lp-btn, .lp-signin, .lp-pill, input, select, textarea { border-radius: ${t.radius}px; }\n`
    css += `.card, .lp-feat, .hm-svc, .hm-for-card, .lp-faq, .lp-trustbar-in { border-radius: ${Math.round(t.radius * 1.5)}px; }\n`
  }
  return css + (t.custom_css || '')
}

export function applyThemeObject(t, id = 'site-theme') {
  document.getElementById(id)?.remove()
  document.getElementById(`${id}-fonts`)?.remove()
  if (!t) return
  const fonts = [...new Set([t.font_body, t.font_heading].filter((f) => f && f !== 'System'))]
  if (fonts.length) {
    const link = document.createElement('link')
    link.id = `${id}-fonts`
    link.rel = 'stylesheet'
    link.href = `https://fonts.googleapis.com/css2?${fonts.map((f) => `family=${encodeURIComponent(f)}:wght@400;600;700;800`).join('&')}&display=swap`
    document.head.appendChild(link)
  }
  const style = document.createElement('style')
  style.id = id
  style.textContent = themeCss(t)
  document.head.appendChild(style)
}

export async function applyTheme() {
  try {
    const preview = new URLSearchParams(window.location.search).get('site_preview') || ''
    const r = await fetch(`/site/theme${preview ? `?preview=${encodeURIComponent(preview)}` : ''}`)
    if (!r.ok) return
    applyThemeObject((await r.json()).theme)
  } catch { /* the built-in look */ }
}
