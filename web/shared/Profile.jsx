import { useEffect, useRef, useState } from 'react'
import { appName, del, get, put, upload } from './api.js'
import { Chips, Err, Loading, useAction, useLoad } from './ui.jsx'
import { useAuth } from './auth.jsx'
import { PincodeFields } from './pincode.jsx'
import { getAuth, setAuth } from './api.js'

const GOALS = [['', 'Not saying'], ['long_term', 'Long-term partner'], ['short_term', 'Something casual'], ['friends', 'New friends'], ['figuring_out', 'Still figuring it out']]

export default function ProfileEditor() {
  const app = appName()
  const [me, err, reload] = useLoad(() => get('/profiles/me'))
  const [cities] = useLoad(() => get('/cities'))
  const [acts] = useLoad(() => get(`/activities?app_name=${app}`), [app])
  const [form, setForm] = useState(null)
  const save = useAction()
  const photo = useAction()
  const [saved, setSaved] = useState(false)

  if (err) return <Err>{err}</Err>
  if (!me || !cities || !acts) return <Loading />
  const f = form || {
    display_name: me.display_name, bio: me.bio || '', city_id: me.city_id || '', job_title: me.job_title || '',
    height_cm: me.height_cm || '', languages: (me.languages || []).join(', '), activity_slugs: me.activity_slugs || [],
    relationship_goal: me.relationship_goal || '',
  }
  const set = (k, v) => { setSaved(false); setForm({ ...f, [k]: v }) }

  const submit = (e) => {
    e.preventDefault()
    save.run(async () => {
      const body = {
        display_name: f.display_name, bio: f.bio, job_title: f.job_title || null,
        city_id: f.city_id ? Number(f.city_id) : null, height_cm: f.height_cm ? Number(f.height_cm) : null,
        languages: f.languages.split(',').map((s) => s.trim()).filter(Boolean), activity_slugs: f.activity_slugs,
      }
      if (app === 'dating') body.relationship_goal = f.relationship_goal || null
      const city = cities.find((c) => c.city_id === body.city_id)
      if (city && !me.has_location) { body.lat = city.lat; body.lon = city.lon }
      const r = await put('/profiles/me', body); await reload(); setForm(null); setSaved(r.note || true)
    })
  }

  const useMyLocation = () => save.run(() => new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot share location'))
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try {
        await put('/profiles/me', { lat: +pos.coords.latitude.toFixed(3), lon: +pos.coords.longitude.toFixed(3) }); await reload()
        resolve()
      } catch (e) { reject(e) }
    }, () => reject(new Error('Location permission was not given')), { timeout: 10000 })
  }))

  return (
    <div className="stack">
      <div className="card">
        <h2>Photos</h2>
        <p className="muted small">The first photo is your cover. JPG, PNG or WebP under 6 MB.</p>
        <PhotoGrid photos={me.photos} busy={photo.busy}
          onAdd={(position, file) => photo.run(async () => { await upload('/profiles/me/photos', { position, file }); reload() })}
          onRemove={(position) => photo.run(async () => { await del(`/profiles/me/photos/${position}`); reload() })} />
        <Err>{photo.error}</Err>
      </div>

      <Verification verified={me.is_verified} />

      <form className="card stack" onSubmit={submit}>
        <h2>About you</h2>
        <label>Name<input value={f.display_name} maxLength={40} onChange={(e) => set('display_name', e.target.value)} /></label>
        <label>Bio<textarea rows={4} maxLength={500} value={f.bio} onChange={(e) => set('bio', e.target.value)} /></label>
        <p className="small muted">Phone numbers, emails and social handles are hidden until you both choose to share contacts.</p>
        <div className="row">
          <label style={{ flex: 1 }}>City
            <select value={f.city_id} onChange={(e) => set('city_id', e.target.value)}>
              <option value="">Choose</option>
              {cities.map((c) => <option key={c.city_id} value={c.city_id}>{c.name}</option>)}
            </select>
          </label>
          <button type="button" className="ghost" onClick={useMyLocation} disabled={save.busy}>Use my location</button>
        </div>
        <p className="small muted">{me.has_location ? 'Location set. Others see only a rough distance.' : 'No location yet. Pick a city or share your location to show up nearby.'}</p>
        <div className="row">
          <label style={{ flex: 1 }}>Work<input value={f.job_title} maxLength={60} onChange={(e) => set('job_title', e.target.value)} /></label>
          <label style={{ width: 120 }}>Height (cm)<input type="number" min={120} max={230} value={f.height_cm} onChange={(e) => set('height_cm', e.target.value)} /></label>
        </div>
        <label>Languages (comma separated)<input value={f.languages} onChange={(e) => set('languages', e.target.value)} placeholder="Hindi, English" /></label>
        {app === 'dating' && (
          <label>Looking for
            <select value={f.relationship_goal} onChange={(e) => set('relationship_goal', e.target.value)}>
              {GOALS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        )}
        <div>
          <b>{app === 'dating' ? 'Things you enjoy' : 'Activities you like'}</b>
          <Chips options={acts} value={f.activity_slugs} onChange={(v) => set('activity_slugs', v)} max={10} />
        </div>
        <div className="row">
          <button disabled={save.busy || !form}>Save profile</button>
          {saved && <span className="ok">Saved{typeof saved === 'string' ? `. ${saved}` : ''}</span>}
        </div>
        <Err>{save.error}</Err>
      </form>
      <AddressCard />
    </div>
  )
}

function PhotoGrid({ photos, onAdd, onRemove, busy }) {
  const input = useRef(null)
  const [pos, setPos] = useState(0)
  const byPos = Object.fromEntries((photos || []).map((p) => [p.position, p]))
  return (
    <>
      <div className="photo-grid">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="photo-slot" onClick={() => { if (!byPos[i] && !busy) { setPos(i); input.current.click() } }}>
            {byPos[i] ? (
              <>
                <img src={byPos[i].url} alt={`Photo ${i + 1}`} />
                <button className="x small danger" onClick={(e) => { e.stopPropagation(); onRemove(i) }} aria-label="Remove photo">✕</button>
              </>
            ) : <span className="muted">+ Add</span>}
          </div>
        ))}
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden
        onChange={(e) => { const file = e.target.files[0]; e.target.value = ''; if (file) onAdd(pos, file) }} />
    </>
  )
}

function Verification({ verified }) {
  const [state, err, reload] = useLoad(() => get('/verification/me'))
  const [challenge, setChallenge] = useState(null)
  const [camera, setCamera] = useState(false)
  const act = useAction()
  const input = useRef(null)
  if (verified) return <div className="card"><h2>Verified ✓</h2><p className="muted">Your selfie matched your photos.</p></div>
  const pending = state?.status === 'pending'
  const send = (file) => act.run(async () => { await upload('/verification/selfie', { challenge, file }); setCamera(false); setChallenge(null); reload() })
  return (
    <div className="card stack">
      <h2>Get verified</h2>
      <p className="muted">Take a live selfie doing a pose. A person on our team compares it with your photos. Verified profiles get more matches and bookings.</p>
      {pending && <p className="warn">Your selfie is waiting for review.</p>}
      {state?.status === 'rejected' && <p className="err">Your last selfie wasn't approved{state.reason ? `: ${state.reason}` : ''}. You can try again.</p>}
      {!pending && !challenge && <button className="ghost" onClick={() => act.run(async () => setChallenge((await get('/verification/challenge')).challenge))}>Start</button>}
      {!pending && challenge && (
        <>
          <p>Your pose: <b>{challenge}</b></p>
          <div className="row">
            <button onClick={() => setCamera(true)} disabled={act.busy}>📷 Open camera</button>
            <button className="ghost small" onClick={() => input.current.click()} disabled={act.busy}>No camera? Upload a selfie</button>
          </div>
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" capture="user" hidden onChange={(e) => {
            const file = e.target.files[0]; e.target.value = ''
            if (file) send(file)
          }} />
        </>
      )}
      {camera && <SelfieCamera pose={challenge} busy={act.busy} onClose={() => setCamera(false)} onSend={send}
        onNoCamera={() => { setCamera(false); input.current.click() }} />}
      <Err>{err || act.error}</Err>
    </div>
  )
}

// Live camera (laptop webcam or phone front camera): look, capture, check, send.
// When the computer has more than one camera (e.g. Windows "Phone as webcam"), the person picks which one.
const CAM_KEY = 'selfie-camera-v1'
function SelfieCamera({ pose, busy, onClose, onSend, onNoCamera }) {
  const video = useRef(null)
  const stream = useRef(null)
  const [shot, setShot] = useState(null)   // { url, file }
  const [problem, setProblem] = useState('')
  const [cams, setCams] = useState([])
  const [camId, setCamId] = useState(() => { try { return localStorage.getItem(CAM_KEY) || '' } catch { return '' } })
  const [starting, setStarting] = useState(true)
  useEffect(() => {
    let live = true
    if (!navigator.mediaDevices?.getUserMedia) { setProblem("This browser can't open the camera here."); return undefined }
    setProblem(''); setStarting(true)
    stream.current?.getTracks().forEach((t) => t.stop())
    const want = camId ? { deviceId: { exact: camId } } : { facingMode: 'user' }
    navigator.mediaDevices.getUserMedia({ video: { ...want, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false })
      .then(async (s) => {
        if (!live) { s.getTracks().forEach((t) => t.stop()); return }
        stream.current = s
        if (video.current) { video.current.srcObject = s; video.current.play().catch(() => {}) }
        setStarting(false)
        const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput')
        if (live) setCams(all)
        const used = s.getVideoTracks()[0]?.getSettings?.().deviceId
        if (live && used && !camId) setCamId(used)
      })
      .catch((e) => {
        if (!live) return
        setStarting(false)
        if (camId && (e?.name === 'OverconstrainedError' || e?.name === 'NotFoundError')) { setCamId(''); return }  // saved camera is gone: use the default
        setProblem(e?.name === 'NotAllowedError'
          ? 'Camera permission was blocked. Allow the camera for this site (the camera icon in the address bar) and try again.'
          : e?.name === 'NotFoundError' ? 'No camera was found on this device.' : "The camera couldn't start. Close other apps using it, or pick another camera, and try again.")
        navigator.mediaDevices.enumerateDevices().then((d) => live && setCams(d.filter((x) => x.kind === 'videoinput'))).catch(() => {})
      })
    return () => { live = false; stream.current?.getTracks().forEach((t) => t.stop()) }
  }, [camId])
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url) }, [shot])
  const pick = (id) => { try { localStorage.setItem(CAM_KEY, id) } catch { /* private mode */ } setShot(null); setCamId(id) }
  const capture = () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d').drawImage(v, 0, 0)
    c.toBlob((blob) => {
      if (!blob) return
      const file = new File([blob], 'selfie.jpg', { type: 'image/jpeg' })
      setShot({ url: URL.createObjectURL(blob), file })
    }, 'image/jpeg', 0.9)
  }
  return (
    <div className="selfie-backdrop" role="dialog" aria-label="Take a selfie">
      <div className="selfie-box">
        <div className="spread"><b>Pose: {pose}</b><button className="ghost small" onClick={onClose} aria-label="Close">✕</button></div>
        {cams.length > 1 && (
          <label className="small">Camera
            <select value={camId} onChange={(e) => pick(e.target.value)}>
              {cams.map((c, i) => <option key={c.deviceId || i} value={c.deviceId}>{c.label || `Camera ${i + 1}`}</option>)}
            </select>
          </label>
        )}
        {problem ? (
          <div className="stack">
            <p className="warn">{problem}</p>
            <button onClick={onNoCamera}>Upload a selfie instead</button>
          </div>
        ) : (
          <>
            <div className="selfie-view">
              {shot ? <img src={shot.url} alt="Your selfie" /> : <video ref={video} playsInline muted autoPlay />}
              {!shot && <div className="selfie-oval" aria-hidden="true" />}
              {starting && !shot && <div className="selfie-wait">Starting the camera…</div>}
            </div>
            <p className="muted small" style={{ margin: 0 }}>Face in the oval, good light, no sunglasses. Do the pose, then capture.{cams.length > 1 && ' Wrong camera? Pick another one above.'}</p>
            <div className="row" style={{ justifyContent: 'center' }}>
              {shot
                ? <><button className="ghost" onClick={() => setShot(null)} disabled={busy}>Retake</button><button onClick={() => onSend(shot.file)} disabled={busy}>{busy ? 'Sending…' : 'Send for review'}</button></>
                : <button onClick={capture} disabled={starting}>📸 Capture</button>}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// Private address: type the pincode and the state and district fill themselves in.
function AddressCard() {
  const { user } = useAuth()
  const [f, setF] = useState(null)
  const [saved, setSaved] = useState(false)
  const act = useAction()
  const v = f || { pincode: user?.pincode || '', state: user?.state || '', district: user?.district || '', address_line: user?.address_line || '' }
  return (
    <form className="card stack" onSubmit={(e) => {
      e.preventDefault()
      act.run(async () => {
        const u = await put('/auth/me/address', { pincode: v.pincode, address_line: v.address_line })
        const a = getAuth(); if (a) setAuth({ ...a, user: { ...a.user, ...u } })
        setF(null); setSaved(true)
      })
    }}>
      <h2>Address</h2>
      <p className="muted small">Private. Used for receipts and never shown on your profile.</p>
      <PincodeFields value={v} required onChange={(x) => { setSaved(false); setF((cur) => ({ ...(cur || v), ...x })) }} />
      <label>House, street, area (optional)<input maxLength={200} value={v.address_line} onChange={(e) => { setSaved(false); setF({ ...v, address_line: e.target.value }) }} /></label>
      <div className="row"><button disabled={act.busy || !f || !v.state}>Save address</button>{saved && <span className="ok">Saved</span>}</div>
      <Err>{act.error}</Err>
    </form>
  )
}
