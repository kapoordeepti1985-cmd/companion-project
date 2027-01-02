import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { del, get, post } from '@shared/api.js'
import { SafetyButton } from '@shared/Safety.jsx'
import { Err, Loading, Modal, useLoad } from '@shared/ui.jsx'
import Person, { GOAL } from './Person.jsx'
import Start from './Start.jsx'

export default function Discover() {
  const [feed, err, reload, setFeed] = useLoad(() => get('/discovery/feed?limit=20'))
  const [match, setMatch] = useState(null)
  const [error, setError] = useState(null)
  const [noteFor, setNoteFor] = useState(null)
  const [passed, setPassed] = useState(null)   // the last one, to take the pass back
  const [open, setOpen] = useState(null)
  const nav = useNavigate()

  const needPlace = !!err?.startsWith('Set your city')
  if (needPlace || (feed && !feed.asked)) return <Start key={needPlace} needPlace={needPlace} onDone={reload} />
  if (err) return <Err>{err.includes('location') || err.includes('Profile') ? <>{err} <Link to="/profile">Finish your profile</Link></> : err}</Err>
  if (!feed) return <Loading what="Finding people near you" />
  const cards = feed.cards
  const top = cards[0]

  const swipe = async (direction, note) => {
    if (!top) return
    if (direction !== 'pass' && !feed.can_like) return setError('Finish your selfie check first, then you can like people.')
    setError(null)
    setFeed({ ...feed, cards: cards.slice(1) })
    try {
      const r = await post('/swipes', { target_id: top.user_id, direction, note: note || null })
      setPassed(direction === 'pass' ? top : null)
      if (r.matched) setMatch({ ...r, other: top })
      if (cards.length <= 3) reload()
      else if (direction === 'superlike') setFeed((f) => ({ ...f, superlikes_left: Math.max(0, f.superlikes_left - 1), cards: f.cards }))
    } catch (e) {
      setError(e.message)
      setFeed({ ...feed }) // put the card back
    }
  }

  const undo = async () => {
    setError(null)
    try {
      await del(`/swipes/${passed.user_id}`)
      setFeed((f) => ({ ...f, cards: [passed, ...f.cards.filter((c) => c.user_id !== passed.user_id)] })); setPassed(null)
    } catch (e) { setError(e.message) }
  }

  return (
    <div>
      {!feed.can_like && (
        <div className="card">
          <b>Finish your selfie check</b>
          <p className="muted small">You can look around now. To like people, and to be seen by others, add a photo and take a quick selfie. Our team checks both.</p>
          <Link to="/profile"><button className="small">Open my profile</button></Link>
        </div>
      )}
      {!top ? (
        <div className="card" style={{ textAlign: 'center' }}>
          <h2>No one new nearby right now</h2>
          <p className="muted">Try a wider distance or age range in <Link to="/settings">Settings</Link>, or check back later.</p>
          <div className="under-deck">
            <button className="ghost" onClick={reload}>Look again</button>
            {passed && <button className="ghost" onClick={undo}>Undo last pass</button>}
          </div>
        </div>
      ) : (
        <>
          <div className="deck">
            {cards.slice(0, 2).reverse().map((c) => (
              <SwipeCard key={c.user_id} card={c} active={c.user_id === top.user_id} onSwipe={swipe} onOpen={() => setOpen(c)} />
            ))}
          </div>
          <div className="deck-actions">
            <button className="ghost" title="Pass" aria-label="Pass" onClick={() => swipe('pass')}>✕</button>
            <button className="ghost" title="Super like with a note" aria-label="Super like"
              disabled={!feed.can_like || feed.superlikes_left < 1} onClick={() => setNoteFor(top)}>★</button>
            <button title="Like" aria-label="Like" disabled={!feed.can_like} onClick={() => swipe('like')}>♥</button>
          </div>
          <p className="muted small" style={{ textAlign: 'center' }}>
            {feed.likes_left} likes and {feed.superlikes_left} super like left today. Drag the card, or use the buttons.
          </p>
          <div className="under-deck">
            {passed && <button className="ghost small" onClick={undo}>Undo last pass</button>}
            <SafetyButton key={top.user_id} userId={top.user_id} name={top.display_name} onBlocked={reload} />
          </div>
        </>
      )}
      <Err>{error}</Err>
      {open && <Person userId={open.user_id} name={open.display_name} onClose={() => setOpen(null)} onBlocked={reload} />}
      {noteFor && <NoteModal card={noteFor} onClose={() => setNoteFor(null)} onSend={(n) => { setNoteFor(null); swipe('superlike', n) }} />}
      {match && (
        <Modal title="It's a match!" onClose={() => setMatch(null)}>
          <p>You and {match.other.display_name} like each other.</p>
          <div className="row">
            <button onClick={() => nav(`/chats/${match.conversation_id}`)}>Send a message</button>
            <button className="ghost" onClick={() => setMatch(null)}>Keep swiping</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function NoteModal({ card, onClose, onSend }) {
  const [note, setNote] = useState('')
  return (
    <Modal title={`Super like ${card.display_name}`} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); onSend(note) }}>
        <label>Add a note they'll see (optional)<textarea rows={3} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <button>Send super like</button>
      </form>
    </Modal>
  )
}

function SwipeCard({ card, active, onSwipe, onOpen }) {
  const [dx, setDx] = useState(0)
  const start = useRef(null)
  const down = (e) => { if (!active) return; start.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId) }
  const move = (e) => { if (start.current !== null) setDx(e.clientX - start.current) }
  const up = () => {
    if (start.current === null) return
    start.current = null
    if (dx > 110) onSwipe('like'); else if (dx < -110) onSwipe('pass')
    setDx(0)
  }
  const style = { transform: `translateX(${dx}px) rotate(${dx / 20}deg)`, transition: start.current === null ? 'transform .2s' : 'none' }
  return (
    <div className="swipe-card" style={style} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <img src={card.cover_photo} alt={card.display_name} />
      {dx > 40 && <span className="stamp" style={{ left: '1.5rem', borderColor: '#2ecc71' }}>LIKE</span>}
      {dx < -40 && <span className="stamp" style={{ right: '1.5rem', borderColor: '#e74c3c' }}>NOPE</span>}
      <div className="info">
        <h2 style={{ margin: 0 }}>{card.display_name}{card.age ? `, ${card.age}` : ''} {card.is_verified && <span title="Verified">✓</span>}</h2>
        <div className="small">{card.km !== undefined ? `${card.km} km away` : ''}{card.job_title ? ` · ${card.job_title}` : ''}</div>
        {card.liked_you && <div className="small"><b>Likes you</b></div>}
        {GOAL[card.relationship_goal] && <div className="small">{GOAL[card.relationship_goal]}{card.same_goal && ', like you'}</div>}
        {card.shared_activities?.length > 0 && <div className="small">You both like: {card.shared_activities.join(', ').replaceAll('_', ' ')}</div>}
        <button type="button" className="plain small" onPointerDown={(e) => e.stopPropagation()} onClick={onOpen}><u>See full profile</u></button>
      </div>
    </div>
  )
}
