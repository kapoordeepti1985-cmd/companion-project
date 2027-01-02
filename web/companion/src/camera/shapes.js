// The oval and the frames of the guided camera, and its words. Their Hindi: web/shared/i18n/hi-app.js.

// view: width ÷ height of what is seen and kept. hole: the oval or the frame on it, as parts of the view. face: how high a face in
// it may be (a selfie with a pose needs room for the hands).
export const SHAPES = {
  face: { view: 3 / 4, hole: { w: 0.66, h: 0.68 }, face: [0.34, 0.66] },
  selfie: { view: 3 / 4, hole: { w: 0.54, h: 0.56 }, face: [0.26, 0.56] },
  card: { view: 1.15, hole: { w: 0.9, h: 0.653 } },     // a bank card, an Aadhaar card, a PAN card: 85.6 × 54 mm
  paper: { view: 3 / 4, hole: { w: 0.86, h: 0.9 } },      // a bill or a letter
}
export const isFace = (shape) => shape === 'face' || shape === 'selfie'

export const HINTS = {
  find: 'Put your face in the oval', closer: 'Come closer', back: 'Move back a little', middle: 'Move your face to the middle of the oval',
  alone: 'Only you should be in the photo', card: 'Put the whole card in the frame', paper: 'Put the whole page in the frame',
  dark: 'Too dark. Find more light', bright: 'Too bright. Move away from the strong light', behind: 'The light is behind you. Turn around',
  glare: 'No glare, please. Tilt the card a little', shine: 'No glare on your face, please. Turn a little', still: 'Hold still',
  good: 'Good! Take the photo now',
}
export const PROBLEMS = {
  find: 'We can\'t see your whole face in this photo.', closer: 'Your face is too small in this photo.', back: 'Your face is too close in this photo.',
  middle: 'Your face is not in the middle of this photo.', alone: 'There is more than one face in this photo.',
  card: 'We can\'t see a card in this photo.', paper: 'We can\'t see a page in this photo.',
  dark: 'This photo is too dark.', bright: 'This photo is too bright.', behind: 'Your face is too dark, because the light is behind you.',
  glare: 'There is glare on this photo. Something may be hard to read.', shine: 'There is glare on your face.', blur: 'This photo is blurred. Hold the phone still.',
}

export const hole = (shape) => { const { w, h } = SHAPES[shape].hole; return { x: (1 - w) / 2, y: (1 - h) / 2, w, h } }
