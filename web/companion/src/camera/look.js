// What is wrong with the picture in front of the camera, and what to tell the person about it. Everything is worked out on their own
// phone. It only advises: a photo can always be taken and used, because these checks can be wrong and our team looks at every photo.
// No browser code in here, so that the phone app can use it too.
import { findFaces } from './face.js'
import { hole, isFace, SHAPES } from './shapes.js'

const grey = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]

// How light a part of the picture is: the average (0 to 255), and how much of it is burnt out to pure white.
function light({ data, width, height }, box, without) {
  const x0 = Math.max(0, Math.floor(box.x * width)), x1 = Math.min(width, Math.ceil((box.x + box.w) * width))
  const y0 = Math.max(0, Math.floor(box.y * height)), y1 = Math.min(height, Math.ceil((box.y + box.h) * height))
  let n = 0, sum = 0, white = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (without && x / width > without.x && x / width < without.x + without.w && y / height > without.y && y / height < without.y + without.h) continue
    const i = (y * width + x) * 4
    n++; sum += grey(data, i)
    if (data[i] > 249 && data[i + 1] > 249 && data[i + 2] > 249) white++
  }
  return n ? { mean: sum / n, white: white / n } : { mean: 128, white: 0 }
}

// Bright spots: how many of the small squares of a part are mostly burnt out.
function spots(img, box) {
  let n = 0
  const cols = 16, rows = 10
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (light(img, { x: box.x + box.w * c / cols, y: box.y + box.h * r / rows, w: box.w / cols, h: box.h / rows }).white > 0.6) n++
  }
  return n / (cols * rows)
}

// How much there is to see (print, edges) in a part of the picture: an empty table has next to nothing.
function detail({ data, width, height }, box) {
  const x0 = Math.ceil(box.x * width), x1 = Math.floor((box.x + box.w) * width) - 1, y0 = Math.ceil(box.y * height), y1 = Math.floor((box.y + box.h) * height) - 1
  let n = 0, edges = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * width + x) * 4, v = grey(data, i)
    n++
    if (Math.abs(v - grey(data, i + 4)) + Math.abs(v - grey(data, i + width * 4)) > 24) edges++
  }
  return n ? edges / n : 0
}

// 0 is a smear, 1 is very sharp: how steep the steepest edges are, next to how much light and dark there is at all.
export function sharpness({ data, width, height }, box = { x: 0, y: 0, w: 1, h: 1 }) {
  const x0 = Math.max(1, Math.ceil(box.x * width)), x1 = Math.min(width - 1, Math.floor((box.x + box.w) * width))
  const y0 = Math.max(1, Math.ceil(box.y * height)), y1 = Math.min(height - 1, Math.floor((box.y + box.h) * height))
  const steps = new Uint32Array(1024), tones = new Uint32Array(256)
  let n = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * width + x) * 4, v = grey(data, i)
    steps[Math.min(1023, Math.round(Math.abs(4 * v - grey(data, i - 4) - grey(data, i + 4) - grey(data, i - width * 4) - grey(data, i + width * 4))))]++
    tones[Math.round(v)]++; n++
  }
  const at = (list, part) => { let left = n * part; for (let i = 0; i < list.length; i++) { left -= list[i]; if (left <= 0) return i } return list.length }
  return at(steps, 0.99) / Math.max(30, at(tones, 0.98) - at(tones, 0.02))
}

// How different two small pictures of the same size are: the phone or the person is moving.
export function moved(a, b) {
  if (!a || !b || a.width !== b.width || a.height !== b.height) return 0
  let sum = 0, n = 0
  for (let i = 0; i < a.data.length; i += 16) { sum += Math.abs(grey(a.data, i) - grey(b.data, i)); n++ }
  return sum / n
}

// img: the view, small (160 high for a face, about 240 wide for a card). Gives a key of HINTS; 'good' when nothing is wrong.
export function look(img, shape, before) {
  const box = hole(shape)
  const all = light(img, box)
  if (isFace(shape)) {
    const faces = findFaces(img, { sure: 0.35 }), me = faces[0], [small, large] = SHAPES[shape].face
    const part = me || { x: box.x + box.w * 0.15, y: box.y + box.h * 0.15, w: box.w * 0.7, h: box.h * 0.7 }
    const here = light(img, part), around = light(img, { x: 0, y: 0, w: 1, h: 1 }, box)
    if (here.mean < 28 || (here.mean < 45 && around.mean < 60)) return 'dark'
    if (here.mean < 75 && around.mean > here.mean + 90) return 'behind'
    if (!me) return all.mean > 235 ? 'bright' : 'find'
    if (faces.some((f) => f !== me && f.score > 0.6 && f.h > me.h * 0.5)) return 'alone'
    if (me.h < small) return 'closer'
    if (me.h > large) return 'back'
    if (Math.abs(me.x + me.w / 2 - 0.5) > 0.13 || Math.abs(me.y + me.h / 2 - 0.53) > 0.14) return 'middle'
    if (here.mean > 232) return 'bright'
    if (here.white > 0.12) return 'shine'
    return 'good'
  }
  if (all.mean < 50) return 'dark'
  const burnt = spots(img, box)
  if (burnt > 0.6) return 'bright'
  if (detail(img, box) < 0.02) return shape
  if (burnt > 0.025) return 'glare'
  if (moved(img, before) > 14) return 'still'
  return 'good'
}

// The photo that was taken. small: as for look(). large: the same picture, 450 wide for a face and 900 for a card, to see whether it is blurred.
// Gives a key of PROBLEMS, or null. In a selfie with a pose the head may be turned, so there only the light, the focus and a missing face count.
export function judge(small, large, shape) {
  const found = look(small, shape)
  const limit = isFace(shape) ? 0.045 : 0.13
  if (found !== 'good' && !(shape === 'selfie' && ['middle', 'closer', 'back'].includes(found))) return found
  return sharpness(large, hole(shape)) < limit ? 'blur' : null
}
