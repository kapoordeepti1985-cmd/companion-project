// Draws every app icon and the opening screen from the website's logo: npm run icons
import sharp from 'sharp'
import { mkdir, readFile } from 'node:fs/promises'
const root = new URL('..', import.meta.url).pathname
const logo = await readFile(`${root}../web/companion/public/logo-mark.svg`)
// size: the picture; part: how much of it the logo takes; bg: its background
async function draw(out, size, part, bg = '#ffffff', round = false) {
  const w = Math.round(size * part)
  const mark = await sharp(logo, { density: 72 * Math.max(1, w / 80) }).resize(w, w, { fit: 'contain', background: '#0000' }).png().toBuffer()
  let img = sharp({ create: { width: size, height: size, channels: 4, background: bg } }).composite([{ input: mark }])
  if (round) img = sharp(await img.png().toBuffer()).composite([{ input: Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></svg>`), blend: 'dest-in' }])
  else if (bg === '#ffffff') img = sharp(await img.png().toBuffer()).removeAlpha()   // Apple refuses icons with see-through parts
  await mkdir(out.replace(/[^/]+$/, ''), { recursive: true })
  await img.png().toFile(out)
}
const res = `${root}android/app/src/main/res/`
for (const [name, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  await draw(`${res}mipmap-${name}/ic_launcher.png`, 48 * k, 0.7)
  await draw(`${res}mipmap-${name}/ic_launcher_round.png`, 48 * k, 0.6, '#ffffff', true)
  await draw(`${res}mipmap-${name}/ic_launcher_foreground.png`, 108 * k, 0.42, '#00000000')
}
const ios = `${root}ios/App/App/Assets.xcassets/`
await draw(`${ios}AppIcon.appiconset/AppIcon-512@2x.png`, 1024, 0.68)
await draw(`${ios}Splash.imageset/splash.png`, 2732, 0.13)
await draw(`${root}icons/play-store-512.png`, 512, 0.68)
