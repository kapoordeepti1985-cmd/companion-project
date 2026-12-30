import { tr } from './i18n/index.js'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { get, post } from './api.js'
import { brandSettings } from './brand.js'
import { useAuth } from './auth.jsx'
import { timeOnly, when } from './format.js'
import { SafetyButton } from './Safety.jsx'
import { useMyCity } from './site/location.js'
import * as ws from './ws.js'
import { Avatar, Err, Loading, useAction, useLoad } from './ui.jsx'

// Chat list on the left, the open conversation on the right.
// headerExtra(conv) lets each app add buttons (video call, booking link).
const GENDER_OF_PREF = { women: 'woman', men: 'man' }

export default function Chats({ headerExtra, emptyText, Paywall }) {
  const { id } = useParams()
  const { user } = useAuth()
  const loc = useMyCity()
  const [list, err, reload] = useLoad(() => get('/conversations'))
  const [aiList, , reloadAi] = useLoad(() => get('/ai/chats').catch(() => []))
  const [personasData] = useLoad(() => get('/ai/personas').catch(() => ({ personas: [] })))
  const [clicksData] = useLoad(() => get('/site/profile-clicks?app=companion').catch(() => ({})))
  useEffect(() => ws.subscribe((ev) => { if (ev.type === 'message' || ev.type === 'notify') { reload(); reloadAi() } }), [reload, reloadAi])
  if (err) return <Err>{err}</Err>
  if (!list) return <Loading />
  const items = [
    ...list.map((c) => ({
      kind: 'real',
      key: `r-${c.conversation_id}`,
      to: `/chats/${c.conversation_id}`,
      name: c.other_name,
      preview: c.closed ? tr('Chat closed') : c.preview || tr('Say hello'),
      online: c.online,
      unread: c.unread_count,
      active: c.conversation_id === id,
      ts: Date.parse(c.last_message_at || '') || 0,
    })),
    ...(aiList || []).map((c) => ({
      kind: 'ai',
      key: `a-${c.persona_id}`,
      to: `/saathi-chat/${c.persona_id}`,
      name: c.persona?.name || 'AI',
      preview: c.preview || tr('Say hello'),
      online: false,
      unread: 0,
      active: false,
      ts: Date.parse(c.last_message_at || '') || 0,
    })),
  ].sort((a, b) => b.ts - a.ts)

  const seenPersonas = new Set((aiList || []).map((c) => c.persona_id))
  const seenUsers = new Set(list.map((c) => c.other_user_id).filter(Boolean))
  const wantGender = GENDER_OF_PREF[user?.prefers]
  const viewCount = (p) => Number((clicksData || {})[p.source_profile_id || p.persona_id] || 0)
  // sample people belong to the old companion pages: a helper or a customer sees only their own chats
  const helpersOnly = brandSettings().features?.companion_listing === false
  const related = (helpersOnly ? [] : personasData?.personas || [])
    .filter((p) => !seenPersonas.has(p.persona_id))
    .filter((p) => !p.source_profile_id || (p.source_profile_id !== user?.user_id && !seenUsers.has(p.source_profile_id)))
    .filter((p) => !wantGender || !p.gender || p.gender === wantGender)
    .sort((a, b) => {
      const ca = loc.city && a.city === loc.city ? 1 : 0
      const cb = loc.city && b.city === loc.city ? 1 : 0
      if (cb !== ca) return cb - ca
      return viewCount(b) - viewCount(a)
    })
    .slice(0, 6)

  return (
    <div className={id ? 'chat has-room' : 'chat'}>
      <div className="chat-list card">
        <h2>Chats</h2>
        {items.length === 0 && related.length === 0 && <p className="muted">{emptyText || 'No chats yet.'}</p>}
        {items.map((c) => (
          <Link key={c.key} to={c.to} className={c.active ? 'active' : ''}>
            <Avatar name={c.name} size={40} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="spread"><b>{c.name}</b>{c.online && <span className="dot" title="Online" />}</div>
              <div className="muted small" translate="no" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {c.preview}
              </div>
            </div>
            {c.unread > 0 && <span className="badge">{c.unread}</span>}
          </Link>
        ))}
        {related.length > 0 && (
          <div className="muted small" style={{ margin: '.6rem .4rem .2rem', fontWeight: 600 }}>Related profiles</div>
        )}
        {related.map((p) => (
          <Link key={p.persona_id} to={`/saathi-chat/${p.persona_id}`}>
            <Avatar name={p.name} size={40} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="spread"><b>{p.name}</b></div>
              <div className="muted small" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {p.city ? `📍 ${p.city}` : 'Say hello'}
              </div>
            </div>
          </Link>
        ))}
      </div>
      {id ? <Room key={id} id={id} headerExtra={headerExtra} Paywall={Paywall} onChange={reload} /> : <div className="card muted">Pick a chat.</div>}
    </div>
  )
}

// Paywall (companion app): a bar above the box that starts/ends a paid chat and says when sending is locked.
function Room({ id, headerExtra, Paywall, onChange }) {
  const { user } = useAuth()
  const nav = useNavigate()
  const [conv, err, reloadConv] = useLoad(() => get(`/conversations/${id}`), [id])
  const [msgs, setMsgs] = useState([])
  const [more, setMore] = useState(false)
  const [text, setText] = useState('')
  const [typing, setTyping] = useState(false)
  const [notice, setNotice] = useState(null)
  const bottom = useRef(null)
  const lastTyping = useRef(0)
  const typingTimer = useRef(null)
  const act = useAction()
  const [lock, setLock] = useState(null)        // why this person can't send right now (paid chat not started)
  const [payTick, setPayTick] = useState(0)     // tells the paywall to look again after a refused message

  const addMsgs = (list, atEnd = true) => setMsgs((cur) => {
    const seen = new Set(cur.map((m) => m.message_id))
    const fresh = list.filter((m) => !seen.has(m.message_id))
    return atEnd ? [...cur, ...fresh] : [...fresh, ...cur]
  })

  useEffect(() => {
    get(`/conversations/${id}/messages?limit=50`).then((page) => {
      setMsgs(page.slice().reverse()); setMore(page.length === 50)
      setTimeout(() => bottom.current?.scrollIntoView(), 0)
    }).catch((e) => setNotice(e.message))
    post(`/conversations/${id}/read`).then(onChange).catch(() => {})
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => ws.subscribe((ev) => {
    if (ev.conversation_id !== id) return
    if (ev.type === 'message') {
      addMsgs([ev.message]); setTyping(false)
      setTimeout(() => bottom.current?.scrollIntoView({ behavior: 'smooth' }), 0)
      if (ev.message.sender_id !== user.user_id) post(`/conversations/${id}/read`).catch(() => {})
    } else if (ev.type === 'typing') {
      setTyping(true); clearTimeout(typingTimer.current)
      typingTimer.current = setTimeout(() => setTyping(false), 3000)
    }
  }), [id, user.user_id])

  const older = async () => {
    const before = msgs[0]?.message_id
    const page = await get(`/conversations/${id}/messages?limit=50&before=${before}`)
    addMsgs(page.slice().reverse(), false); setMore(page.length === 50)
  }

  const send = (e) => {
    e.preventDefault()
    const body = text.trim()
    if (!body) return
    act.run(async () => {
      let m
      try { m = await post(`/conversations/${id}/messages`, { body }) } catch (e) { if (e.status === 402) setPayTick((n) => n + 1); throw e }
      setText(''); addMsgs([m])
      setNotice(m.contacts_hidden ? 'Contact details are hidden until you both choose to share them.' : null)
      setTimeout(() => bottom.current?.scrollIntoView({ behavior: 'smooth' }), 0)
    })
  }
  const onType = (v) => {
    setText(v)
    if (Date.now() - lastTyping.current > 2500) { lastTyping.current = Date.now(); ws.send({ type: 'typing', conversation_id: id }) }
  }
  const shareContact = () => act.run(async () => {
    const r = await post(`/conversations/${id}/share-contact`, { share: !conv.contact_shared_by_me })
    await reloadConv()
    setNotice(r.contacts_visible ? 'You both chose to share contacts, so phone numbers now show.' : null)
  })

  useEffect(() => { if (conv?.moved_to) nav(`/chats/${conv.moved_to}`, { replace: true }) }, [conv?.moved_to]) // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div className="card"><Err>{err === 'Chat not found' ? 'This chat is no longer here. Pick a chat from the list.' : err}</Err></div>
  if (!conv || conv.moved_to) return <div className="card"><Loading /></div>
  const closed = conv.closed

  return (
    <div className="card room">
      <div className="spread" style={{ borderBottom: '1px solid var(--line)', paddingBottom: '.5rem' }}>
        <div className="row">
          <Link to="/chats" className="ghost small" aria-label="Back to chats">←</Link>
          <h3 style={{ margin: 0 }}>{conv.other_name}</h3>
        </div>
        <div className="row">
          {!closed && headerExtra?.(conv)}
          {!closed && (
            <button className="ghost small" onClick={shareContact} disabled={act.busy}
              title="Phone numbers show only when you both choose to share">
              {conv.contact_shared_by_me ? 'Stop sharing contact' : 'Share my contact'}
            </button>
          )}
          {conv.other_user_id && <SafetyButton userId={conv.other_user_id} name={conv.other_name} contextType="chat" contextId={id} onBlocked={() => { onChange(); nav('/chats') }} />}
        </div>
      </div>
      <div className="msgs">
        {more && <button className="ghost small" style={{ alignSelf: 'center' }} onClick={older}>Older messages</button>}
        {msgs.length === 0 && <p className="muted" style={{ textAlign: 'center' }}>No messages yet. Say hello.</p>}
        {msgs.map((m, i) => {
          const showDay = i === 0 || new Date(m.sent_at).toDateString() !== new Date(msgs[i - 1].sent_at).toDateString()
          return (
            <div key={m.message_id} style={{ display: 'contents' }}>
              {showDay && <p className="muted small" style={{ textAlign: 'center' }}>{when(m.sent_at, { timeStyle: undefined })}</p>}
              <div translate="no" className={m.sender_id === user.user_id ? 'msg me' : 'msg'}>
                {m.body}<span className="t">{timeOnly(m.sent_at)}</span>
              </div>
            </div>
          )
        })}
        {typing && <p className="muted small">{conv.other_name} is typing…</p>}
        <div ref={bottom} />
      </div>
      {notice && <p className="small warn">{notice}</p>}
      <p className="small muted">{conv.contacts_visible ? 'Contacts are shared in this chat.' : 'Phone numbers and handles stay hidden until you both share contacts.'}</p>
      {!closed && Paywall && <Paywall conv={conv} onLock={setLock} tick={payTick} />}
      {closed ? <p className="muted">This chat is closed.</p> : (
        <form className="composer" onSubmit={send}>
          <input value={text} maxLength={2000} placeholder={lock || 'Type a message'} disabled={!!lock} onChange={(e) => onType(e.target.value)} />
          <button disabled={act.busy || !text.trim() || !!lock}>Send</button>
        </form>
      )}
      <Err>{act.error}</Err>
    </div>
  )
}
