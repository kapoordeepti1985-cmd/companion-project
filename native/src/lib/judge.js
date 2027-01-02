// Looks at a photo that was just taken, with the website's own checks (web/companion/src/camera/look.js), on the phone. Nothing is sent.
import { decode } from 'jpeg-js'
import { judge } from '../../../web/companion/src/camera/look.js'
import { isFace } from '../../../web/companion/src/camera/shapes.js'

export const LARGE = (shape) => (isFace(shape) ? 450 : 900)   // as wide as the checks want it

// the same picture `w` wide, each new point the average of those it stands for
export function shrink({ data, width, height }, w) {
  const k = width / w, h = Math.round(height / k), out = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor(x * k), x1 = Math.max(x0 + 1, Math.min(width, Math.floor((x + 1) * k))), y0 = Math.floor(y * k), y1 = Math.max(y0 + 1, Math.min(height, Math.floor((y + 1) * k)))
    let r = 0, g = 0, b = 0, n = 0
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const p = (j * width + i) * 4; r += data[p]; g += data[p + 1]; b += data[p + 2]; n++ }
    const o = (y * w + x) * 4
    out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255
  }
  return { data: out, width: w, height: h }
}

// jpeg: the bytes of the picture, LARGE(shape) wide. Gives a key of PROBLEMS, or null.
export function judgeJpeg(jpeg, shape) {
  const large = decode(jpeg, { useTArray: true, formatAsRGBA: true })
  return judge(shrink(large, isFace(shape) ? 120 : 240), large, shape)
}
