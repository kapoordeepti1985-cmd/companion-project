// The camera for a photo of a face or a card: an oval or a frame to fill, a hint about what is still wrong ("No glare, please"), and
// after the photo a look at it with "Try again". What counts as wrong: look.js. Nothing of this leaves the phone.
//   <GuidedCamera shape="face" title="Photo of your face" onPhoto={(file) => …} onClose={…} />
// shape: face, selfie (with `pose`), card or paper. busy and error: while the photo is sent, for a caller that keeps the camera open.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Err } from '@shared/ui.jsx'
import { HINTS, PROBLEMS, SHAPES, hole, isFace } from './shapes.js'
import './camera.css'

const TYPES = 'image/jpeg,image/png,image/webp'
const KEY = 'saathi.camera'   // a computer with more than one camera: which one was picked
const saved = () => { try { return localStorage.getItem(KEY) || '' } catch { return '' } }

// The part of the video that is seen in a view of this shape, at `width`.
function grab(video, view, width, quick) {
  const { videoWidth: vw, videoHeight: vh } = video
  const w = Math.min(vw, vh * view), h = w / view
  const c = document.createElement('canvas')
  c.width = Math.round(Math.min(width, w)); c.height = Math.round(c.width / view)
  c.getContext('2d', quick ? { willReadFrequently: true } : undefined).drawImage(video, (vw - w) / 2, (vh - h) / 2, w, h, 0, 0, c.width, c.height)
  return c
}
function smaller(canvas, width) {
  const c = document.createElement('canvas')
  c.width = Math.min(width, canvas.width); c.height = Math.round(c.width * canvas.height / canvas.width)
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height)
  return pixels(c)
}
const pixels = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height)
// of a card only the card is kept, with a little around it: bigger digits, and nothing of the room
function cut(canvas, shape) {
  const b = hole(shape), m = 0.04
  const x = Math.max(0, b.x - m) * canvas.width, y = Math.max(0, b.y - m) * canvas.height
  const c = document.createElement('canvas')
  c.width = Math.round(canvas.width - 2 * x); c.height = Math.round(canvas.height - 2 * y)
  c.getContext('2d').drawImage(canvas, x, y, c.width, c.height, 0, 0, c.width, c.height)
  return c
}

export default function GuidedCamera({ shape, title, pose, busy, error, onPhoto, onClose }) {
  const face = isFace(shape), { view } = SHAPES[shape], frame = hole(shape), small = face ? 120 : 240
  const video = useRef(null), stream = useRef(null), box = useRef(null), checks = useRef(null), close = useRef(onClose)
  const [front, setFront] = useState(face)
  const [cams, setCams] = useState([])
  const [camId, setCamId] = useState(saved)
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState('')
  const [hint, setHint] = useState(null)
  const [shot, setShot] = useState(null)   // {url, file, wrong}
  const phone = window.matchMedia('(pointer: coarse)').matches
  const mirror = face && front
  close.current = onClose

  useEffect(() => {
    let live = true
    const stop = () => stream.current?.getTracks().forEach((t) => t.stop())
    setReady(false); setProblem(''); setHint(null)
    if (!navigator.mediaDevices?.getUserMedia) { setProblem('This browser can\'t open the camera here.'); return undefined }
    const which = camId && !phone ? { deviceId: { exact: camId } } : { facingMode: front ? 'user' : 'environment' }
    navigator.mediaDevices.getUserMedia({ video: { ...which, width: { ideal: face ? 1280 : 2560 }, height: { ideal: face ? 960 : 1440 } }, audio: false })
      .then(async (s) => {
        if (!live) { s.getTracks().forEach((t) => t.stop()); return }
        stream.current = s
        const track = s.getVideoTracks()[0]
        if (!face && track.getCapabilities?.().focusMode?.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {})
        track.addEventListener('ended', () => live && setProblem('The camera stopped. Close other apps that use it and try again.'))
        video.current.srcObject = s
        await video.current.play().catch(() => {})
        const all = await navigator.mediaDevices.enumerateDevices().catch(() => [])
        if (!live) return
        setCams(all.filter((d) => d.kind === 'videoinput'))
        setReady(true)
      })
      .catch((e) => {
        if (!live) return
        if (camId && !phone && /Overconstrained|NotFound/.test(e?.name)) { setCamId(''); return }   // the picked camera is gone
        setProblem(e?.name === 'NotAllowedError' ? 'The camera is not allowed. Allow it for this website in your browser, then try again. Or choose a photo.'
          : e?.name === 'NotFoundError' ? 'No camera was found on this device.' : 'The camera couldn\'t start. Close other apps that use it and try again. Or choose a photo.')
      })
    return () => { live = false; stop() }
  }, [front, camId])

  // the hint: looks a few times a second, and changes only when it saw the same thing twice
  useEffect(() => {
    if (!ready || shot) return undefined
    let live = true, timer = 0, before = null, last = null
    const tick = async () => {
      try {
        checks.current = checks.current || await import('./look.js')
        const v = video.current
        if (!live) return
        if (v?.videoWidth) {
          const now = pixels(grab(v, view, small, true))
          const found = checks.current.look(now, shape, before)
          before = now
          if (found === last) setHint(found)
          last = found
        }
        timer = setTimeout(tick, 300)
      } catch { /* no connection for the checks: the camera works without hints */ }
    }
    tick()
    return () => { live = false; clearTimeout(timer) }
  }, [ready, shot, shape])

  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url) }, [shot])

  useEffect(() => {
    const was = document.activeElement, scroll = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    box.current.focus()
    const key = (e) => {
      if (e.key === 'Escape') close.current()
      if (e.key !== 'Tab') return
      const all = [...box.current.querySelectorAll('button:not(:disabled), select, input')]
      const end = e.shiftKey ? all[0] : all.at(-1)
      if (document.activeElement === end || document.activeElement === box.current) { e.preventDefault(); (e.shiftKey ? all.at(-1) : all[0])?.focus() }
    }
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = scroll; was?.focus?.() }
  }, [])

  const take = () => {
    const v = video.current
    if (!v?.videoWidth) return
    const full = grab(v, view, 1800)
    let wrong = null
    try { wrong = checks.current?.judge(smaller(full, small), smaller(full, face ? 450 : 900), shape) || null } catch { /* only advice */ }
    const keep = face ? full : cut(full, shape)
    keep.toBlob((b) => { if (b) setShot({ url: URL.createObjectURL(b), file: new File([b], face ? 'face.jpg' : 'card.jpg', { type: 'image/jpeg' }), wrong }) }, 'image/jpeg', 0.92)
  }
  const choose = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onPhoto(f) }
  const pick = (id) => { try { localStorage.setItem(KEY, id) } catch { /* private mode */ } setCamId(id) }

  const how = pose ? 'Face in the oval, no sunglasses. Do the pose, then take the photo.' : face ? 'Take off sunglasses and a cap. Look at the camera.' : 'Lay it flat, in good light.'
  const good = hint === 'good'
  return createPortal(
    <div className="modal-back gc-back" onClick={(e) => e.stopPropagation()}>
      <div className="gc" role="dialog" aria-modal="true" aria-label={title} ref={box} tabIndex={-1} style={{ '--view': view }}>
        <div className="gc-head"><b>{title}</b><button type="button" onClick={onClose} aria-label="Close">✕</button></div>
        {pose && <p className="gc-pose">Your pose: <b>{pose}</b></p>}
        {problem ? (
          <div className="gc-none">
            <p role="alert">{problem}</p>
            <label className="gc-choose">Choose a photo<input type="file" accept={TYPES} onChange={choose} /></label>
          </div>
        ) : (
          <>
            <div className={`gc-view${mirror ? ' mirror' : ''}`} style={shot && !face ? { aspectRatio: 'auto' } : undefined}>
              <video ref={video} playsInline muted autoPlay style={shot ? { display: 'none' } : undefined} />
              {shot ? <img src={shot.url} alt="Your photo" /> : (
                <>
                  <div className={`gc-hole ${face ? 'oval' : 'frame'}${good ? ' good' : ''}`} style={{ left: `${frame.x * 100}%`, top: `${frame.y * 100}%`, width: `${frame.w * 100}%`, height: `${frame.h * 100}%` }} />
                  {!ready && <p className="gc-wait">Starting the camera…</p>}
                  {ready && hint && <p className={`gc-hint${good ? ' good' : ''}`} role="status">{HINTS[hint]}</p>}
                </>
              )}
            </div>
            {shot ? (
              <>
                <p className={`gc-say ${shot.wrong ? 'bad' : 'good'}`} role="status">{shot.wrong ? PROBLEMS[shot.wrong] : face ? '✓ Good photo' : '✓ Can you read everything? Then use this photo.'}</p>
                <Err>{error}</Err>
                <div className="gc-row">
                  <button type="button" className={shot.wrong ? 'main' : ''} disabled={busy} onClick={() => setShot(null)}>Try again</button>
                  <button type="button" className={shot.wrong ? '' : 'main'} disabled={busy} onClick={() => onPhoto(shot.file)}>{busy ? 'Sending…' : shot.wrong ? 'Use it anyway' : 'Use this photo'}</button>
                </div>
              </>
            ) : (
              <>
                <p className="gc-say">{how}</p>
                <div className="gc-bar">
                  <span>{!pose && <label className="gc-choose">Choose a photo<input type="file" accept={TYPES} onChange={choose} /></label>}</span>
                  <button type="button" className={`gc-take${good ? ' good' : ''}`} disabled={!ready} onClick={take} aria-label="Take the photo" />
                  <span>{phone && cams.length > 1 && <button type="button" onClick={() => setFront(!front)}>🔄 Other camera</button>}</span>
                </div>
                {!phone && cams.length > 1 && (
                  <label className="gc-cams">Camera<select value={camId} onChange={(e) => pick(e.target.value)}>
                    {!cams.some((c) => c.deviceId === camId) && <option value="">Choose</option>}
                    {cams.map((c, i) => <option key={c.deviceId || i} value={c.deviceId}>{c.label || `Camera ${i + 1}`}</option>)}
                  </select></label>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>, document.body)
}
