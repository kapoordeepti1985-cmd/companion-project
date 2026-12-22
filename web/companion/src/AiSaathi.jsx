// AI Saathi: AI characters people can chat with for free. Always labelled as AI, never bookable.
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { del, get, post, put } from '@shared/api.js'
import { useAuth } from '@shared/auth.jsx'
import { PageHead, useMeta } from '@shared/site/Layout.jsx'
import { Err, Loading, Modal, useAction, useLoad } from '@shared/ui.jsx'
import { DEMO_PROFILES } from '@shared/site/demo-profiles.js'
import { useMyCity } from '@shared/site/location.js'
import { img } from '@shared/site/pages.jsx'
import './ai.css'

const STYLE_LABEL = { caring: 'Caring', cheerful: 'Cheerful', calm: 'Calm', funny: 'Funny', thoughtful: 'Thoughtful' }
const DEMO_PHOTO_BY_UID = new Map(DEMO_PROFILES.filter((d) => d.uid && d.photo).map((d) => [d.uid, d.photo]))

export function AiAvatar({ p, size = 56 }) {
  const hue = [...(p.name || 'A')].reduce((a, c) => a + c.charCodeAt(0), 0) * 37 % 360
  const photoId = p.photo || DEMO_PHOTO_BY_UID.get(p.source_profile_id) || DEMO_PHOTO_BY_UID.get(p.persona_id)
  return (
    <span className="ai-avatar" style={{ width: size, height: size, fontSize: size * 0.42, background: `linear-gradient(135deg, hsl(${hue} 70% 62%), hsl(${(hue + 50) % 360} 65% 52%))` }} aria-hidden="true">
      {photoId ? <img src={img(photoId, Math.max(96, size * 2))} alt={p.name || 'AI'} /> : (p.name || '?')[0]}
    </span>
  )
}

export const AiBadge = () => <span className="ai-badge" title="This is an AI character, not a real person">AI</span>

// ---------------- public list ----------------

export function AiList({ site }) {
  useMeta(`AI Saathi — ${site.brand}`, 'Chat any time with friendly AI companions. Free, private, always labelled as AI.')
  const { user } = useAuth()
  const nav = useNavigate()
  const [data, err] = useLoad(() => get('/ai/personas'))
  const open = (p) => nav(user ? `/saathi-chat/${p.persona_id}` : `/signin?role=seeker&next=${encodeURIComponent(`/saathi-chat/${p.persona_id}`)}`)
  return (
    <>
      <PageHead eyebrow="AI Saathi · Free" title="Baat karne ka mann hai? AI Saathi se chat kijiye"
        lead="Ye AI characters hain, asli log nahi. Kabhi bhi, free mein, Hinglish, Hindi ya English mein dosti bhari baatein. Asli insaan se milna ho to hamare companions dekhiye." />
      <section className="lp-sec"><div className="lp-wrap">
        <div className="ai-notice" role="note"><b>🤖 AI, not people.</b> Every character on this page is an AI. They can't meet you, call you or be booked. For real company, <Link to="/discover">browse companions</Link>.</div>
        <Err>{err}</Err>
        {!data ? <Loading /> : !data.enabled ? <p className="muted">AI Saathi is resting right now. Please check back soon.</p> : (
          <div className="ai-grid">
            {data.personas.map((p) => (
              <article className="ai-card" key={p.persona_id}>
                <div className="ai-card-top"><AiAvatar p={p} size={64} />
                  <div><h3>{p.name} <AiBadge /></h3><p className="muted small">{p.age} · {p.city} · {STYLE_LABEL[p.style] || p.style}</p></div>
                </div>
                <p className="ai-bio">{p.bio}</p>
                {p.interests && <p className="small muted">Likes: {p.interests}</p>}
                <p className="small muted">Speaks: {p.languages}</p>
                <button className="lp-btn" onClick={() => open(p)}>💬 Chat with {p.name} (AI)</button>
              </article>
            ))}
          </div>
        )}
      </div></section>
    </>
  )
}

// ---------------- shared split-pane sidebar (matches /chats layout) ----------------

const INTEREST_TOKENS = (s) => new Set(String(s || '').toLowerCase().split(/[,/&|]+/).map((x) => x.trim()).filter(Boolean))
const GENDER_OF_PREF = { women: 'woman', men: 'man' }

function AiSidebar({ activeId, currentPersona, refreshKey }) {
  const { user } = useAuth()
  const loc = useMyCity()
  const [chats, , reloadChats] = useLoad(() => get('/ai/chats'), [refreshKey])
  const [realChats, , reloadReal] = useLoad(() => get('/conversations').catch(() => []), [refreshKey])
  const [personasData] = useLoad(() => get('/ai/personas'))
  const [clicksData] = useLoad(() => get('/site/profile-clicks?app=companion').catch(() => ({})))
  useEffect(() => { reloadChats(); reloadReal() }, [activeId]) // eslint-disable-line react-hooks/exhaustive-deps

  const activeChats = chats || []
  const pastItems = [
    ...activeChats.map((c) => ({
      kind: 'ai',
      key: `a-${c.persona_id}`,
      to: `/saathi-chat/${c.persona_id}`,
      persona: c.persona,
      name: c.persona?.name || 'AI',
      preview: c.preview || 'Say hello',
      online: false,
      unread: 0,
      active: c.persona_id === activeId,
      ts: Date.parse(c.last_message_at || '') || 0,
    })),
    ...(realChats || []).map((c) => ({
      kind: 'real',
      key: `r-${c.conversation_id}`,
      to: `/chats/${c.conversation_id}`,
      name: c.other_name,
      preview: c.closed ? 'Chat closed' : c.preview || 'Say hello',
      online: c.online,
      unread: c.unread_count,
      active: false,
      ts: Date.parse(c.last_message_at || '') || 0,
    })),
  ].sort((a, b) => b.ts - a.ts)

  const seen = new Set(activeChats.map((c) => c.persona_id))
  const seenUsers = new Set((realChats || []).map((c) => c.other_user_id).filter(Boolean))
  const wantGender = GENDER_OF_PREF[user?.prefers]
  const targetCity = currentPersona?.city || loc.city || ''
  const targetStyle = currentPersona?.style || ''
  const targetInterests = INTEREST_TOKENS(currentPersona?.interests)
  const viewCount = (p) => Number((clicksData || {})[p.source_profile_id || p.persona_id] || 0)
  const sharedInterests = (p) => {
    if (!targetInterests.size) return 0
    let n = 0
    for (const tok of INTEREST_TOKENS(p.interests)) if (targetInterests.has(tok)) n++
    return n
  }

  const relatedPersonas = (personasData?.personas || [])
    .filter((p) => !seen.has(p.persona_id) && p.persona_id !== activeId)
    .filter((p) => !p.source_profile_id || (p.source_profile_id !== user?.user_id && !seenUsers.has(p.source_profile_id)))
    .filter((p) => !wantGender || !p.gender || p.gender === wantGender)
    .sort((a, b) => {
      const ca = targetCity && a.city === targetCity ? 1 : 0
      const cb = targetCity && b.city === targetCity ? 1 : 0
      if (cb !== ca) return cb - ca
      const sa = (targetStyle && a.style === targetStyle ? 1 : 0) + sharedInterests(a)
      const sb = (targetStyle && b.style === targetStyle ? 1 : 0) + sharedInterests(b)
      if (sb !== sa) return sb - sa
      return viewCount(b) - viewCount(a)
    })
    .slice(0, 6)

  const currentInList = !activeId || seen.has(activeId) || relatedPersonas.some((p) => p.persona_id === activeId)

  return (
    <div className="chat-list card ai-chat-list">
      <div className="spread" style={{ marginBottom: '.4rem' }}>
        <h2 style={{ margin: 0 }}>Chats</h2>
      </div>
      {!currentInList && currentPersona && (
        <Link to={`/saathi-chat/${activeId}`} className="active">
          <AiAvatar p={currentPersona} size={40} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="spread"><b>{currentPersona.name}</b></div>
            <div className="muted small" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Say hello
            </div>
          </div>
        </Link>
      )}
      {pastItems.map((c) => (
        <Link key={c.key} to={c.to} className={c.active ? 'active' : ''}>
          {c.kind === 'ai' ? <AiAvatar p={c.persona} size={40} /> : <AiAvatar p={{ name: c.name }} size={40} />}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="spread"><b>{c.name}</b>{c.online && <span className="dot" title="Online" />}</div>
            <div className="muted small" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {c.preview}
            </div>
          </div>
          {c.unread > 0 && <span className="badge">{c.unread}</span>}
        </Link>
      ))}
      {relatedPersonas.length > 0 && (
        <div className="muted small" style={{ margin: '.6rem .4rem .2rem', fontWeight: 600 }}>Related profiles</div>
      )}
      {relatedPersonas.map((p) => (
        <Link key={p.persona_id} to={`/saathi-chat/${p.persona_id}`} className={p.persona_id === activeId ? 'active' : ''}>
          <AiAvatar p={p} size={40} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="spread"><b>{p.name}</b></div>
            <div className="muted small" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {p.city ? `📍 ${p.city}` : (STYLE_LABEL[p.style] || p.style)}
            </div>
          </div>
        </Link>
      ))}
      {pastItems.length === 0 && relatedPersonas.length === 0 && !currentPersona && (
        <p className="muted small">Pick a profile from Discover to start chatting.</p>
      )}
    </div>
  )
}

// ---------------- chat ----------------

export function AiChat() {
  const { id } = useParams()
  const [data, err, reload] = useLoad(() => get(`/ai/chats/${id}/messages`), [id])
  const [status, , reloadStatus] = useLoad(() => get('/ai/status'))
  const [msgs, setMsgs] = useState([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [safetyNotice, setSafetyNotice] = useState('')
  const [listTick, setListTick] = useState(0)
  const end = useRef(null)

  useEffect(() => { if (data) setMsgs(data.messages); else setMsgs([]) }, [data, id])
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs, sending])

  const p = data?.persona
  const send = async (e) => {
    e.preventDefault()
    const t = text.trim()
    if (!t || sending) return
    setSending(true); setError(''); setSafetyNotice('')
    const temp = { message_id: `tmp-${Date.now()}`, role: 'user', body: t, pending: true }
    setMsgs((m) => [...m, temp]); setText('')
    try {
      const r = await post(`/ai/chats/${id}/messages`, { text: t })
      setMsgs((m) => [...m.filter((x) => x !== temp), ...r.messages])
      setSafetyNotice(r.safety_notice || '')
      reloadStatus()
      setListTick((n) => n + 1)
    } catch (ex) {
      setMsgs((m) => m.filter((x) => x !== temp)); setText(t); setError(ex.message)
    } finally { setSending(false) }
  }
  const clear = async () => {
    if (!p || !window.confirm(`Delete your whole chat with ${p.name}?`)) return
    await del(`/ai/chats/${id}`); setMsgs([]); setSafetyNotice(''); reload(); setListTick((n) => n + 1)
  }
  const left = status ? Math.max(0, status.daily_messages - status.used_today) : null

  return (
    <div className="chat has-room">
      <AiSidebar activeId={id} currentPersona={p} refreshKey={listTick} />
      {err ? (
        <div className="card room"><Err>{err}</Err></div>
      ) : !data ? (
        <div className="card room"><Loading /></div>
      ) : (
        <div className="card room">
          <div className="spread" style={{ borderBottom: '1px solid var(--line)', paddingBottom: '.5rem' }}>
            <div className="row">
              <Link to="/ai-chats" className="ghost small" aria-label="Back to chats">←</Link>
              <AiAvatar p={p} size={40} />
              <div>
                <h3 style={{ margin: 0 }}>{p.name}</h3>
                <div className="muted small">{sending ? <span className="ai-typing-head">typing…</span> : <>{p.city || 'AI Saathi'}</>}</div>
              </div>
            </div>
            <div className="row">
              {msgs.length > 0 && <button className="ghost small" onClick={clear}>Clear chat</button>}
            </div>
          </div>
          <div className="ai-disclose" role="note">
            <div>🤖 Aap AI se baat kar rahe hain. {p.source_profile_id ? `This is an AI simulation inspired by ${p.name}’s profile, not ${p.name}.` : `${p.name} ek AI character hai, asli insaan nahi.`}</div>
          </div>
          {safetyNotice && <div className="ai-disclose" role="alert"><strong>Safety warning:</strong> {safetyNotice}</div>}
          <div className="msgs" aria-live="polite">
            {msgs.map((m) => (
              <div key={m.message_id} className={`msg${m.role === 'user' ? ' me' : ''}${m.pending ? ' pending' : ''}`}>
                {m.body}
              </div>
            ))}
            {sending && (
              <div className="ai-typing-wrap" aria-label={`${p.name} is typing`}>
                <div className="msg typing"><span /><span /><span /></div>
                <div className="muted small ai-typing-note">{p.name} typing…</div>
              </div>
            )}
            <div ref={end} />
          </div>
          {error && <Err>{error}</Err>}
          {status && !status.enabled ? (
            <p className="muted">AI Saathi is resting right now. Please try later.</p>
          ) : (
            <form className="composer" onSubmit={send}>
              <input value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder={`Message ${p.name}…`} aria-label="Message" disabled={left === 0} />
              <button disabled={sending || !text.trim() || left === 0}>Send</button>
            </form>
          )}
          {left !== null && <p className="muted small ai-left">{left === 0 ? 'Aaj ke free messages khatam. Kal phir baat karte hain!' : `${left} free messages left today`}</p>}
        </div>
      )}
    </div>
  )
}

// signed-in list of the user's AI chats (matches /chats layout)
export function AiHome() {
  return (
    <div className="chat">
      <AiSidebar />
      <div className="card muted">Pick a chat.</div>
    </div>
  )
}

// ---------------- admin ----------------

const EMPTY = { name: '', age: 25, gender: 'female', city: '', languages: 'Hinglish, English', style: 'caring', interests: '', bio: '', greeting: '', active: true, sort_order: 0 }

export function AdminAi() {
  const [st, err, reloadSt] = useLoad(() => get('/admin/ai/settings'))
  const [list, err2, reload] = useLoad(() => get('/admin/ai/personas'))
  const [edit, setEdit] = useState(null)
  const [form, setForm] = useState(null)
  const [test, setTest] = useState(null)
  const act = useAction()
  useEffect(() => { if (st) setForm({ enabled: st.enabled, daily_messages: st.daily_messages, hide_ai_chat: !!st.hide_ai_chat, hide_ai_profiles: !!st.hide_ai_profiles }) }, [st])
  if (err || err2) return <Err>{err || err2}</Err>
  if (!st || !list || !form) return <Loading />
  const m = st.model
  const saveSettings = (e) => {
    e.preventDefault()
    act.run(async () => {
      await put('/admin/ai/settings', {
        enabled: form.enabled,
        daily_messages: Number(form.daily_messages),
        hide_ai_chat: !!form.hide_ai_chat,
        hide_ai_profiles: !!form.hide_ai_profiles,
      })
      reloadSt()
    })
  }
  const runTest = () => act.run(async () => { setTest(null); setTest(await post('/admin/ai/test')) })
  const save = (e) => {
    e.preventDefault()
    act.run(async () => {
      const { persona_id, created_at, updated_at, ...body } = edit // eslint-disable-line no-unused-vars
      body.age = Number(body.age); body.sort_order = Number(body.sort_order) || 0
      if (persona_id) await put(`/admin/ai/personas/${persona_id}`, body); else await post('/admin/ai/personas', body)
      setEdit(null); reload()
    })
  }
  const set = (k, v) => setEdit({ ...edit, [k]: v })
  return (
    <div>
      <p className="muted small">AI characters chat with signed-in users for free. They are always shown as AI, can't be booked, and the AI is told never to pretend to be human. Replies that break the rules are replaced automatically.</p>
      <div className="card">
        <h3>Settings</h3>
        <form className="stack" onSubmit={saveSettings}>
          <label style={{ fontWeight: 400 }}><input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} /> AI Saathi is on</label>
          <label style={{ fontWeight: 400 }}><input type="checkbox" checked={form.hide_ai_chat} onChange={(e) => setForm({ ...form, hide_ai_chat: e.target.checked })} /> Hide AI chat</label>
          <label style={{ fontWeight: 400 }}><input type="checkbox" checked={form.hide_ai_profiles} onChange={(e) => setForm({ ...form, hide_ai_profiles: e.target.checked })} /> Hide AI profiles (also hides the sample profiles on the website)</label>
          <label>Free messages per user per day<input type="number" min={0} max={10000} value={form.daily_messages} onChange={(e) => setForm({ ...form, daily_messages: e.target.value })} style={{ maxWidth: 140 }} /></label>
          <button disabled={act.busy} style={{ alignSelf: 'flex-start' }}>Save settings</button>
        </form>
        <p className="small" style={{ marginTop: '1rem' }}>AI model (set in .env): <b>{m.provider}</b>{m.model && <> · {m.model}</>}{m.base_url && <> · <span className="muted">{m.base_url}</span></>} · key {m.key_set ? 'set' : 'not set'}{!m.available && <span className="warn"> · off</span>}</p>
        <button className="ghost small" disabled={act.busy} onClick={runTest}>Test the AI model</button>
        {test && (test.ok
          ? <p className="small ok">Reply in {test.seconds}s: “{test.reply}”{test.replaced_by_safety_rule && ' (replaced by a safety rule)'}</p>
          : <p className="small warn">{test.error}</p>)}
      </div>
      <h3>AI characters</h3>
      <div style={{ overflowX: 'auto' }}>
        <table className="admin-table">
          <thead><tr><th>Name</th><th>Age</th><th>City</th><th>Style</th><th>Shown</th><th /></tr></thead>
          <tbody>{list.map((p) => (
            <tr key={p.persona_id}>
              <td><b>{p.name}</b> <AiBadge /> <span className="muted small">{p.gender}</span></td><td>{p.age}</td><td>{p.city}</td><td>{p.style}</td>
              <td>{p.active ? 'Yes' : <span className="muted">Hidden</span>}</td>
              <td><div className="row" style={{ flexWrap: 'nowrap', gap: '.3rem' }}>
                <button className="small ghost" onClick={() => setEdit({ ...EMPTY, ...p })}>Edit</button>
                <button className="small ghost" disabled={act.busy} onClick={() => window.confirm(`Delete ${p.name}? Every user's chat with ${p.name} is deleted too.`) && act.run(async () => { await del(`/admin/ai/personas/${p.persona_id}`); reload() })}>Delete</button>
              </div></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <button style={{ marginTop: '1rem' }} onClick={() => setEdit({ ...EMPTY, sort_order: list.length })}>+ New AI character</button>
      <Err>{act.error}</Err>
      {edit && (
        <Modal title={edit.persona_id ? `Edit ${edit.name}` : 'New AI character'} onClose={() => setEdit(null)}>
          <form className="stack" onSubmit={save}>
            <div className="row">
              <label>Name<input required minLength={2} maxLength={40} pattern="[A-Za-z][A-Za-z .'\-]*" value={edit.name} onChange={(e) => set('name', e.target.value)} /></label>
              <label>Age<input type="number" required min={21} max={70} value={edit.age} onChange={(e) => set('age', e.target.value)} style={{ width: 90 }} /></label>
            </div>
            <div className="row">
              <label>Gender<select value={edit.gender} onChange={(e) => set('gender', e.target.value)}><option value="female">Female</option><option value="male">Male</option></select></label>
              <label>Personality<select value={edit.style} onChange={(e) => set('style', e.target.value)}>{Object.entries(STYLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label>City<input maxLength={60} value={edit.city} onChange={(e) => set('city', e.target.value)} /></label>
            </div>
            <label>Languages<input maxLength={80} value={edit.languages} onChange={(e) => set('languages', e.target.value)} /></label>
            <label>Interests<input maxLength={200} value={edit.interests} onChange={(e) => set('interests', e.target.value)} placeholder="music, cricket, cooking" /></label>
            <label>About (the AI uses this to stay in character)<textarea rows={3} maxLength={400} value={edit.bio} onChange={(e) => set('bio', e.target.value)} /></label>
            <label>First message in a new chat<input maxLength={200} value={edit.greeting} onChange={(e) => set('greeting', e.target.value)} placeholder="Hi! Main …, ek AI Saathi. Aaj kaisa din raha?" /></label>
            <div className="row">
              <label style={{ fontWeight: 400 }}><input type="checkbox" checked={!!edit.active} onChange={(e) => set('active', e.target.checked)} /> Show on the website</label>
              <label>Order<input type="number" min={0} value={edit.sort_order} onChange={(e) => set('sort_order', e.target.value)} style={{ width: 80 }} /></label>
            </div>
            <Err>{act.error}</Err>
            <button disabled={act.busy}>Save</button>
          </form>
        </Modal>
      )}
    </div>
  )
}
