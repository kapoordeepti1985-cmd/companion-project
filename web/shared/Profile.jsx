import { useEffect, useRef, useState } from 'react'
import { appName, del, get, getAuth, put, setAuth, upload } from './api.js'
import { brandSettings } from './brand.js'
import { CheckedForm } from './form.jsx'
import { Avatar, Chips, Err, Loading, useAction, useLoad } from './ui.jsx'
import { PasswordCard, useAuth } from './auth.jsx'
import DeleteAccount from './DeleteAccount.jsx'
import { PincodeFields } from './pincode.jsx'

const GOALS = [['', 'Not saying'], ['long_term', 'Long-term partner'], ['short_term', 'Something casual'], ['friends', 'New friends'], ['figuring_out', 'Still figuring it out']]
const GOAL_LABEL = Object.fromEntries(GOALS)
const GENDERS = [['man', 'Man'], ['woman', 'Woman'], ['non-binary', 'Non-binary'], ['other', 'Other']]
const GENDER_LABEL = Object.fromEntries(GENDERS)
const PREFERS = [['women', 'Women'], ['men', 'Men'], ['anyone', 'Anyone']]
const PREFER_LABEL = Object.fromEntries(PREFERS)
// Admin → Features: without the old companion pages an account is a helper's or a customer's
const helpersOnly = () => appName() === 'companion' && brandSettings().features?.companion_listing === false
const ROLE_LABEL = { seeker: 'Book companions', companion: 'Companion', member: 'Member' }

// Camera: an own camera screen for photos of a face (Saathi's is companion/src/camera/GuidedCamera.jsx)
export default function ProfileEditor({ Camera }) {
  const app = appName()
  const { user } = useAuth()
  const [me, err, reload] = useLoad(() => get('/profiles/me'))
  const [cities] = useLoad(() => get('/cities'))
  const [acts] = useLoad(() => get(`/activities?app_name=${app}`), [app])
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState(null)
  const save = useAction()
  const photo = useAction()
  const [saved, setSaved] = useState(false)
  const fileInput = useRef(null)
  const [snap, setSnap] = useState(false)

  if (err) return <Err>{err}</Err>
  if (!me || !cities || !acts) return <Loading />

  const cityName = me.city || cities.find((c) => c.city_id === me.city_id)?.name || ''
  const actNameBySlug = Object.fromEntries(acts.map((a) => [a.slug, a.name]))
  const sortedPhotos = [...(me.photos || [])].sort((a, b) => a.position - b.position)
  const coverUrl = me.cover_photo || sortedPhotos[0]?.url || null
  const languages = me.languages || []
  const activitySlugs = me.activity_slugs || []

  const nextFreeSlot = (() => {
    const used = new Set(sortedPhotos.map((p) => p.position))
    for (let i = 0; i < 6; i++) if (!used.has(i)) return i
    return null
  })()

  const initialForm = {
    display_name: me.display_name || '',
    gender: me.gender || '',
    prefers: user?.prefers || '',
    bio: me.bio || '',
    city_id: me.city_id || '',
    job_title: me.job_title || '',
    height_cm: me.height_cm || '',
    languages: languages.join(', '),
    activity_slugs: activitySlugs,
    relationship_goal: me.relationship_goal || '',
  }
  const f = form || initialForm
  const set = (k, v) => { setSaved(false); setForm({ ...f, [k]: v }) }

  const openEdit = () => { setForm(initialForm); setSaved(false); setEditing(true) }
  const cancelEdit = () => { setForm(null); setEditing(false) }

  const triggerUpload = () => {
    if (nextFreeSlot === null || photo.busy) return
    if (Camera) setSnap(true); else fileInput.current?.click()
  }
  const addPhoto = (file) => photo.run(async () => { await upload('/profiles/me/photos', { position: nextFreeSlot, file }); setSnap(false); reload() })

  const submit = (e) => {
    e.preventDefault()
    save.run(async () => {
      const body = {
        display_name: f.display_name, bio: f.bio, job_title: f.job_title || null,
        city_id: f.city_id ? Number(f.city_id) : null, height_cm: f.height_cm ? Number(f.height_cm) : null,
        languages: f.languages.split(',').map((s) => s.trim()).filter(Boolean), activity_slugs: f.activity_slugs,
      }
      if (f.gender) body.gender = f.gender
      if (app === 'dating') body.relationship_goal = f.relationship_goal || null
      const city = cities.find((c) => c.city_id === body.city_id)
      if (city && !me.has_location) { body.lat = city.lat; body.lon = city.lon }
      const r = await put('/profiles/me', body)
      if (app === 'companion' && f.prefers && f.prefers !== (user?.prefers || '')) {
        const u = await put('/auth/me/prefers', { prefers: f.prefers })
        const a = getAuth()
        if (a) setAuth({ ...a, user: { ...a.user, ...u } })
      }
      await reload()
      setForm(null)
      setEditing(false)
      setSaved(r.note || true)
    })
  }

  const useMyLocation = () => save.run(() => new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot share location'))
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try {
        await put('/profiles/me', { lat: +pos.coords.latitude.toFixed(3), lon: +pos.coords.longitude.toFixed(3) })
        await reload()
        resolve()
      } catch (e) { reject(e) }
    }, () => reject(new Error('Location permission was not given')), { timeout: 10000 })
  }))

  const subtitle = [cityName, me.job_title, me.height_cm ? `${me.height_cm} cm` : ''].filter(Boolean).join(' · ')

  return (
    <div className="pf-wrap">
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" hidden
        onChange={(e) => {
          const file = e.target.files[0]; e.target.value = ''
          if (file && nextFreeSlot !== null) addPhoto(file)
        }} />
      {snap && <Camera shape="face" title="Your photo" busy={photo.busy} error={photo.error} onPhoto={addPhoto} onClose={() => setSnap(false)} />}

      {/* Hero banner card */}
      <div className="pf-hero">
        <div className="pf-cover" />
        <div className="pf-hero-body">
          <div className="pf-id">
            <div className="pf-avatar-ring">
              <Avatar src={coverUrl} name={me.display_name} size={96} />
            </div>
            <div className="pf-meta">
              <h1 className="pf-name">
                {me.display_name}{me.age ? `, ${me.age}` : ''}
                {me.is_verified && <span className="pf-verified">✓ Verified</span>}
              </h1>
              <p className="pf-sub">{subtitle || 'Complete your profile to help others know you'}</p>
              {saved && <p className="ok small" style={{ margin: '.25rem 0 0' }}>Saved{typeof saved === 'string' ? `. ${saved}` : '.'}</p>}
            </div>
          </div>
          <div className="pf-actions">
            {nextFreeSlot !== null && (
              <button type="button" className="ghost small" disabled={photo.busy} onClick={triggerUpload}>
                {photo.busy ? 'Uploading…' : '+ Add photo'}
              </button>
            )}
            {!editing ? (
              <button type="button" onClick={openEdit}>Edit profile</button>
            ) : (
              <button type="button" className="ghost" onClick={cancelEdit}>Cancel</button>
            )}
          </div>
        </div>
      </div>

      {/* Main 2-column content */}
      <div className="pf-grid">
        <div className="stack">
          {/* Photos card: NO empty boxes */}
          <div className="pf-card">
            <div className="pf-section-head">
              <h2>Photos {sortedPhotos.length > 0 && <span className="muted small" style={{ fontWeight: 500 }}>({sortedPhotos.length})</span>}</h2>
              {sortedPhotos.length > 0 && nextFreeSlot !== null && (
                <button type="button" className="ghost small" disabled={photo.busy} onClick={triggerUpload}>
                  {photo.busy ? 'Uploading…' : '+ Add photo'}
                </button>
              )}
            </div>
            {sortedPhotos.length === 0 ? (
              <div className="pf-empty">
                <p>No image added yet.</p>
                <button type="button" className="small" disabled={photo.busy} onClick={triggerUpload}>
                  {photo.busy ? 'Uploading…' : '+ Add photo'}
                </button>
                <span className="small muted">JPG, PNG or WebP under 6 MB</span>
              </div>
            ) : (
              <div className="pf-gallery">
                {sortedPhotos.map((p, idx) => (
                  <div key={p.position} className="pf-thumb">
                    <img src={p.url} alt={`Photo ${idx + 1}`} />
                    {p.status === 'pending' ? <span className="pf-cover-badge">Being checked</span>
                      : p.status === 'rejected' ? <span className="pf-cover-badge" style={{ background: 'var(--bad)' }}>Not approved</span>
                      : idx === 0 && <span className="pf-cover-badge">Cover</span>}
                    <button type="button" className="pf-del" disabled={photo.busy} aria-label="Remove photo"
                      onClick={() => photo.run(async () => { await del(`/profiles/me/photos/${p.position}`); reload() })}>✕</button>
                  </div>
                ))}
              </div>
            )}
            {app === 'dating' && <p className="small muted" style={{ marginBottom: 0 }}>Our team checks every photo before other people can see it.</p>}
            <Err>{photo.error}</Err>
          </div>

          {/* About / Edit Form */}
          {!editing ? (
            <div className="pf-card">
              <div className="pf-section-head">
                <h2>About me</h2>
                <button type="button" className="ghost small" onClick={openEdit}>Edit</button>
              </div>
              <p className="pf-bio">{me.bio || <span className="muted">No bio added yet.</span>}</p>
              <hr className="pf-divider" />
              <div className="pf-facts">
                <div>
                  <span className="pf-fact-label">I am</span>
                  <span className="pf-fact-val">{GENDER_LABEL[me.gender] || <span className="muted">Not set</span>}</span>
                </div>
                <div>
                  <span className="pf-fact-label">Age</span>
                  <span className="pf-fact-val">{me.age ? `${me.age}${me.birth_year ? ` (born ${me.birth_year})` : ''}` : <span className="muted">Not set</span>}</span>
                </div>
                <div>
                  <span className="pf-fact-label">Account type</span>
                  <span className="pf-fact-val">{(helpersOnly() && { seeker: 'Customer', companion: 'Helper' }[user?.role]) || ROLE_LABEL[user?.role] || user?.role || <span className="muted">Member</span>}</span>
                </div>
                {app === 'companion' && !helpersOnly() && (
                  <div>
                    <span className="pf-fact-label">Interested in</span>
                    <span className="pf-fact-val">{PREFER_LABEL[user?.prefers] || <span className="muted">Not set</span>}</span>
                  </div>
                )}
                <div>
                  <span className="pf-fact-label">City</span>
                  <span className="pf-fact-val">{cityName || <span className="muted">Not set</span>}</span>
                </div>
                <div>
                  <span className="pf-fact-label">Work</span>
                  <span className="pf-fact-val">{me.job_title || <span className="muted">Not set</span>}</span>
                </div>
                <div>
                  <span className="pf-fact-label">Height</span>
                  <span className="pf-fact-val">{me.height_cm ? `${me.height_cm} cm` : <span className="muted">Not set</span>}</span>
                </div>
                {app === 'dating' && (
                  <div>
                    <span className="pf-fact-label">Looking for</span>
                    <span className="pf-fact-val">{GOAL_LABEL[me.relationship_goal] || <span className="muted">Not saying</span>}</span>
                  </div>
                )}
              </div>
              <hr className="pf-divider" />
              <div>
                <span className="pf-fact-label">Languages</span>
                {languages.length > 0 ? (
                  <div className="pf-pills">{languages.map((l) => <span key={l} className="pf-pill neutral">{l}</span>)}</div>
                ) : <span className="muted small">None added yet.</span>}
              </div>
              {!helpersOnly() && <div style={{ marginTop: '.9rem' }}>
                <span className="pf-fact-label">{app === 'dating' ? 'Things you enjoy' : 'Activities you like'}</span>
                {activitySlugs.length > 0 ? (
                  <div className="pf-pills">
                    {activitySlugs.map((slug) => <span key={slug} className="pf-pill">{actNameBySlug[slug] || slug.replaceAll('_', ' ')}</span>)}
                  </div>
                ) : <span className="muted small">None selected yet.</span>}
              </div>}
            </div>
          ) : (
            <CheckedForm className="pf-card stack" onSubmit={submit}>
              <div className="pf-section-head" style={{ marginBottom: 0 }}>
                <h2>Edit profile</h2>
                <button type="button" className="ghost small" onClick={cancelEdit}>Cancel</button>
              </div>
              <div className="pf-edit-grid">
                <label>Name<input required value={f.display_name} maxLength={40} onChange={(e) => set('display_name', e.target.value)} /></label>
                <label>I am
                  <select value={f.gender} onChange={(e) => set('gender', e.target.value)}>
                    <option value="">Choose</option>
                    {GENDERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              </div>
              <label>Bio<textarea rows={4} maxLength={500} value={f.bio} onChange={(e) => set('bio', e.target.value)} placeholder="Write a short intro about yourself…" /></label>
              <div className="pf-edit-grid">
                <label>City
                  <select value={f.city_id} onChange={(e) => set('city_id', e.target.value)}>
                    <option value="">Choose</option>
                    {cities.map((c) => <option key={c.city_id} value={c.city_id}>{c.name}</option>)}
                  </select>
                </label>
                {app === 'companion' && !helpersOnly() && (
                  <label>Interested in
                    <select value={f.prefers} onChange={(e) => set('prefers', e.target.value)}>
                      <option value="">Choose</option>
                      {PREFERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                )}
                <label>Work<input value={f.job_title} maxLength={60} onChange={(e) => set('job_title', e.target.value)} placeholder="Your job or role" /></label>
                <label>Height (cm)<input type="number" min={120} max={230} value={f.height_cm} onChange={(e) => set('height_cm', e.target.value)} placeholder="e.g. 170" /></label>
                <label>Languages<input value={f.languages} onChange={(e) => set('languages', e.target.value)} placeholder="Hindi, English" /></label>
              </div>
              <div className="row">
                <button type="button" className="ghost small" onClick={useMyLocation} disabled={save.busy}>Use my location</button>
                <span className="small muted">{me.has_location ? 'Location is set.' : 'No location set yet.'}</span>
              </div>
              {app === 'dating' && (
                <label>Looking for
                  <select value={f.relationship_goal} onChange={(e) => set('relationship_goal', e.target.value)}>
                    {GOALS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              )}
              {!helpersOnly() && <div>
                <b className="small">{app === 'dating' ? 'Things you enjoy' : 'Activities you like'}</b>
                <Chips options={acts} value={f.activity_slugs} onChange={(v) => set('activity_slugs', v)} max={app === 'dating' ? 3 : 10} />
              </div>}
              <div className="row" style={{ marginTop: '.4rem' }}>
                <button disabled={save.busy}>{save.busy ? 'Saving…' : 'Save changes'}</button>
                <button type="button" className="ghost" onClick={cancelEdit}>Cancel</button>
              </div>
              <Err>{save.error}</Err>
            </CheckedForm>
          )}
        </div>

        {/* Side column */}
        <div className="stack">
          <ProfileClicksCard />
          <Verification verified={me.is_verified} Camera={Camera} />
          <AddressCard />
          <PasswordCard />
          {app === 'companion' && <DeleteAccount />}
        </div>
      </div>
    </div>
  )
}

function ProfileClicksCard() {
  const [data] = useLoad(() => get('/profiles/me/clicks').catch(() => null))
  if (!data) return null
  const viewers = data.viewers || []
  return (
    <div className="pf-card">
      <div className="pf-section-head">
        <h2>Profile views</h2>
        <span className="pf-pill neutral">{data.total_clicks || 0} total</span>
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        {data.unique_viewers || 0} {data.unique_viewers === 1 ? 'person has' : 'people have'} viewed your profile.
      </p>
      {viewers.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>No views yet.</p>
      ) : (
        <div className="stack" style={{ gap: '.5rem' }}>
          {viewers.slice(0, 12).map((v, i) => (
            <div key={v.viewer_user_id || `guest-${i}`} className="spread" style={{ borderBottom: '1px solid var(--line)', paddingBottom: '.4rem' }}>
              <span><b>{v.viewer_name}</b></span>
              <span className="muted small">{v.clicks} {v.clicks === 1 ? 'click' : 'clicks'}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// title, text, onSent: on a helper's registration page (helpers/Registration.jsx)
export function Verification({ verified, title = 'Get verified', text, onSent, Camera }) {
  const [state, err, reload] = useLoad(() => get('/verification/me'))
  const [challenge, setChallenge] = useState(null)
  const [camera, setCamera] = useState(false)
  const act = useAction()
  const input = useRef(null)
  if (verified) return <div className="pf-card"><h2>Verified ✓</h2><p className="muted small" style={{ margin: '.35rem 0 0' }}>Your selfie matched your photos.</p></div>
  const pending = state?.status === 'pending'
  const send = (file) => act.run(async () => { await upload('/verification/selfie', { challenge, file }); setCamera(false); setChallenge(null); reload(); onSent?.() })
  return (
    <div className="pf-card stack">
      <h2>{title}</h2>
      <p className="muted small" style={{ margin: 0 }}>{text || (appName() === 'dating' ? 'Take a live selfie doing a pose. You need this before you can like people or be seen by others. Add a photo of yourself first.' : 'Take a live selfie doing a pose. Verified profiles get more trust and matches.')}</p>
      {pending && <p className="warn small" style={{ margin: 0 }}>Your selfie is waiting for review.</p>}
      {state?.status === 'rejected' && <p className="err small" style={{ margin: 0 }}>Your last selfie wasn't approved{state.reason ? `: ${state.reason}` : ''}. You can try again.</p>}
      {!pending && !challenge && <button className={onSent ? '' : 'ghost small'} style={{ alignSelf: 'flex-start' }} onClick={() => act.run(async () => setChallenge((await get('/verification/challenge')).challenge))}>Start verification</button>}
      {!pending && challenge && (
        <>
          <p className="small" style={{ margin: 0 }}>Your pose: <b>{challenge}</b></p>
          <div className="row">
            <button className="small" onClick={() => setCamera(true)} disabled={act.busy}>📷 Open camera</button>
            <button className="ghost small" onClick={() => input.current.click()} disabled={act.busy}>Upload selfie</button>
          </div>
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" capture="user" hidden onChange={(e) => {
            const file = e.target.files[0]; e.target.value = ''
            if (file) send(file)
          }} />
        </>
      )}
      {camera && Camera && <Camera shape="selfie" title="Take a selfie" pose={challenge} busy={act.busy} error={act.error} onPhoto={send} onClose={() => setCamera(false)} />}
      {camera && !Camera && <SelfieCamera pose={challenge} busy={act.busy} onClose={() => setCamera(false)} onSend={send}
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
  const [editing, setEditing] = useState(false)
  const [f, setF] = useState(null)
  const [saved, setSaved] = useState(false)
  const act = useAction()
  const base = { pincode: user?.pincode || '', state: user?.state || '', district: user?.district || '', address_line: user?.address_line || '' }
  const v = f || base
  const hasAddress = !!(user?.pincode || user?.address_line || user?.district || user?.state)
  const summary = [user?.address_line, user?.district, user?.state, user?.pincode].filter(Boolean).join(', ')

  if (!editing) {
    return (
      <div className="pf-card stack">
        <div className="pf-section-head" style={{ marginBottom: 0 }}>
          <h2>Address</h2>
          <button type="button" className="ghost small" onClick={() => { setF(base); setSaved(false); setEditing(true) }}>
            {hasAddress ? 'Edit' : 'Add'}
          </button>
        </div>
        <p className="muted small" style={{ margin: 0 }}>Private. Never shown on your profile.</p>
        <p className="small" style={{ margin: 0 }}>{hasAddress ? summary : <span className="muted">No address added yet.</span>}</p>
        {saved && <span className="ok small">Saved</span>}
      </div>
    )
  }

  return (
    <CheckedForm className="pf-card stack" check={() => [!v.state && ['[data-pin]', 'Enter a pincode we can find, so that we can fill in your state.']]} onSubmit={(e) => {
      e.preventDefault()
      act.run(async () => {
        const u = await put('/auth/me/address', { pincode: v.pincode, address_line: v.address_line })
        const a = getAuth(); if (a) setAuth({ ...a, user: { ...a.user, ...u } })
        setF(null); setEditing(false); setSaved(true)
      })
    }}>
      <div className="pf-section-head" style={{ marginBottom: 0 }}>
        <h2>Edit address</h2>
        <button type="button" className="ghost small" onClick={() => { setF(null); setEditing(false) }}>Cancel</button>
      </div>
      <p className="muted small" style={{ margin: 0 }}>Private. Used for receipts and never shown on your profile.</p>
      <PincodeFields value={v} required onChange={(x) => { setSaved(false); setF((cur) => ({ ...(cur || v), ...x })) }} />
      <label>House, street, area (optional)<input maxLength={200} value={v.address_line} onChange={(e) => { setSaved(false); setF({ ...v, address_line: e.target.value }) }} /></label>
      <div className="row">
        <button className="small" disabled={act.busy}>{act.busy ? 'Saving…' : 'Save address'}</button>
        <button type="button" className="ghost small" onClick={() => { setF(null); setEditing(false) }}>Cancel</button>
      </div>
      <Err>{act.error}</Err>
    </CheckedForm>
  )
}
