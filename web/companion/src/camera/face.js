// Finds faces in a small picture, on the person's own phone: nothing is sent anywhere. Plain JavaScript without a library, so that
// the website and the phone app use the same code. It says only where a face is, never whose face it is.
import { BYTES, LAYERS } from './face-model.js'

const ANCHORS = [[1.603231, 2.094468], [6.041143, 7.080126], [2.882459, 3.518061], [4.266906, 5.178857], [9.041765, 10.66308]]
const MEAN = [117.001, 114.697, 97.404]
const sigmoid = (v) => 1 / (1 + Math.exp(-v))

let net = null
function load() {
  const text = atob(BYTES)
  let at = 0
  net = {}
  for (const [layer, part, shape, scale, low] of LAYERS) {
    const size = shape.reduce((a, b) => a * b, 1)
    const out = new Float32Array(size)
    for (let i = 0; i < size; i++) out[i] = text.charCodeAt(at + i) * scale + low
    at += size
    ;(net[layer] = net[layer] || {})[part] = out
  }
}

// A picture inside the network: {d, n, c}: n × n places with c numbers each.
function pad({ d, n, c }) {
  const m = n + 2, out = new Float32Array(m * m * c)
  for (let y = 0; y < n; y++) out.set(d.subarray(y * n * c, (y + 1) * n * c), ((y + 1) * m + 1) * c)
  return { d: out, n: m, c }
}
function pool({ d, n, c }, step) {
  const m = Math.ceil(n / step), out = new Float32Array(m * m * c)
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const y0 = y * step, x0 = x * step, y1 = Math.min(y0 + 1, n - 1), x1 = Math.min(x0 + 1, n - 1)
    const a = (y0 * n + x0) * c, b = (y0 * n + x1) * c, e = (y1 * n + x0) * c, f = (y1 * n + x1) * c, o = (y * m + x) * c
    for (let k = 0; k < c; k++) out[o + k] = Math.max(d[a + k], d[b + k], d[e + k], d[f + k])
  }
  return { d: out, n: m, c }
}
function depthwise({ d, n, c }, w) {
  const m = n - 2, out = new Float32Array(m * m * c)
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const o = (y * m + x) * c
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const p = ((y + j) * n + x + i) * c, q = (j * 3 + i) * c
      for (let k = 0; k < c; k++) out[o + k] += d[p + k] * w[q + k]
    }
  }
  return { d: out, n: m, c }
}
// size 1 or 3: how many places next to each other count together
function conv({ d, n, c }, w, bias, size, leaky) {
  const k = bias.length, m = n - size + 1, out = new Float32Array(m * m * k)
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const o = (y * m + x) * k
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const p = ((y + j) * n + x + i) * c, q = (j * size + i) * c * k
      for (let a = 0; a < c; a++) {
        const v = d[p + a]
        if (v === 0) continue
        const r = q + a * k
        for (let b = 0; b < k; b++) out[o + b] += v * w[r + b]
      }
    }
    for (let b = 0; b < k; b++) { const v = out[o + b] + bias[b]; out[o + b] = leaky && v < 0 ? v * 0.1 : v }
  }
  return { d: out, n: m, c: k }
}

const overlap = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? (w * h) / (a.w * a.h + b.w * b.h - w * h) : 0
}

// image: {data: r, g, b, a, r, …, width, height}, at most `size` wide and high (160 is enough for a face that fills an oval).
// Gives [{x, y, w, h, score}], as parts of the picture's width and height, the surest first.
export function findFaces({ data, width, height }, { size = 160, sure = 0.4 } = {}) {
  if (!net) load()
  const d = new Float32Array(size * size * 3)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let k = 0; k < 3; k++) {
    d[(y * size + x) * 3 + k] = ((x < width && y < height ? data[(y * width + x) * 4 + k] : 0) - MEAN[k]) / 255
  }
  let t = pool(conv({ d, n: size, c: 3 }, net.conv0.filters, net.conv0.bias, 3, true), 2)
  for (let i = 1; i <= 5; i++) {
    const w = net[`conv${i}`]
    t = pool(conv(depthwise(pad(t), w.depthwise_filter), w.pointwise_filter, w.bias, 1, true), i === 5 ? 1 : 2)
  }
  const out = conv(t, net.conv8.filters, net.conv8.bias, 1, false)
  const found = []
  for (let row = 0; row < out.n; row++) for (let col = 0; col < out.n; col++) for (let a = 0; a < 5; a++) {
    const o = (row * out.n + col) * out.c + a * 5, score = sigmoid(out.d[o + 4])
    if (score < sure) continue
    const px = size / out.n
    const w = Math.exp(out.d[o + 2]) * ANCHORS[a][0] * px / width, h = Math.exp(out.d[o + 3]) * ANCHORS[a][1] * px / height
    found.push({ x: (col + sigmoid(out.d[o])) * px / width - w / 2, y: (row + sigmoid(out.d[o + 1])) * px / height - h / 2, w, h, score })
  }
  found.sort((a, b) => b.score - a.score)
  return found.filter((f, i) => !found.slice(0, i).some((g) => overlap(f, g) > 0.3))
}
