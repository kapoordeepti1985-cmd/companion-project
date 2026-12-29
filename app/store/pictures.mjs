// Makes the store pictures from the test phones' screenshots: node store/pictures.mjs <folder with android-*.png> <out folder>
// Play wants 1080 × 1920 and a 1024 × 500 banner.
import { chromium } from 'playwright'
import { readFileSync, mkdirSync, existsSync } from 'node:fs'
const [from, out] = process.argv.slice(2)
const web = new URL('../../web/companion/public/', import.meta.url).pathname
const data = (f, t) => `data:image/${t};base64,${readFileSync(f).toString('base64')}`
const SHOTS = {
  en: [['1-home', 'Helper work near your home'], ['2-services', 'Choose the work you like'], ['3-join', 'Join in a few steps'], ['3-contact', 'Real people answer you']],
  hi: [['hi-home', 'घर के पास हेल्पर का काम'], ['hi-services', 'अपनी पसंद का काम चुनें'], ['hi-join', 'कुछ ही कदमों में जुड़ें'], ['hi-contact', 'सवाल? हमसे पूछें']],
}
const FONT = `font-family: 'Plus Jakarta Sans', 'Noto Sans Devanagari', system-ui, sans-serif`
mkdirSync(out, { recursive: true })
const b = await chromium.launch()
const shoot = async (html, w, h, file) => {
  const p = await b.newPage({ viewport: { width: w, height: h } })
  await p.setContent(html, { waitUntil: 'load' })
  await p.screenshot({ path: `${out}/${file}` })
  await p.close()
}
for (const [lang, shots] of Object.entries(SHOTS)) for (const [i, [name, title]] of shots.entries()) {
  const f = `${from}/android-${name}.png`
  if (!existsSync(f)) { console.log('missing', f); continue }
  await shoot(`<body style="margin:0;height:1920px;overflow:hidden;background:linear-gradient(170deg,#0b5fd0,#0b1550);${FONT};text-align:center">
    <h1 style="color:#fff;font-size:76px;line-height:1.15;font-weight:800;margin:90px 70px 60px;min-height:176px;display:grid;place-items:center">${title}</h1>
    <img src="${data(f, 'png')}" style="width:820px;border-radius:56px;border:14px solid #0a1233;box-shadow:0 40px 90px rgba(0,0,0,.5)"></body>`, 1080, 1920, `${lang}-${i + 1}-${name.replace(/^(\d|hi)-/, '')}.png`)
}
const banner = (a, c) => `<body style="margin:0;width:1024px;height:500px;overflow:hidden;background:#fff;${FONT};position:relative">
  <img src="${data(`${web}hero-care.webp`, 'webp')}" style="position:absolute;right:0;top:0;width:560px;height:500px;object-fit:cover;object-position:50% 20%">
  <div style="position:absolute;inset:0;background:linear-gradient(90deg,#fff 46%,#fff0 68%)"></div>
  <div style="position:absolute;left:60px;top:0;height:500px;width:480px;display:flex;flex-direction:column;justify-content:center;gap:18px;color:#0b1550">
    <img src="${data(`${web}logo-mark.svg`, 'svg+xml')}" style="width:96px"><div style="font-size:58px;line-height:1.1;font-weight:800">${a}</div><div style="font-size:27px;font-weight:600;color:#0b5fd0">${c}</div></div></body>`
await shoot(banner('Become a helper near your home', 'Your work. Your price. Your areas.'), 1024, 500, 'en-banner.png')
await shoot(banner('घर के पास हेल्पर बनें', 'आपका काम। आपकी कीमत। आपके इलाके।'), 1024, 500, 'hi-banner.png')
await b.close()
