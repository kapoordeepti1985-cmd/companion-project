import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { get, post } from '@shared/api.js'
import { Err, Loading, Modal, useLoad } from '@shared/ui.jsx'

const GOAL = { long_term: 'Looking for a long-term partner', short_term: 'Looking for something casual', friends: 'Looking for new friends', figuring_out: 'Still figuring it out' }

export default function Discover() {
  const [feed, err, reload, setFeed] = useLoad(() => get('/discovery/feed?limit=20'))
  const [match, setMatch] = useState(null)
  const [error, setError] = useState(null)
  const [noteFor, setNoteFor] = useState(null)
  const nav = useNavigate()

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
      if (r.matched) setMatch({ ...r, other: top })
      if (cards.length <= 3) reload()
      else if (direction === 'superlike') setFeed((f) => ({ ...f, superlikes_left: Math.max(0, f.superlikes_left - 1), cards: f.cards }))
    } catch (e) {
      setError(e.message)
      setFeed({ ...feed }) // put the card back
    }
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
          <button className="ghost" onClick={reload}>Look again</button>
        </div>
      ) : (
        <>
          <div className="deck">
            {cards.slice(0, 2).reverse().map((c) => (
              <SwipeCard key={c.user_id} card={c} active={c.user_id === top.user_id} onSwipe={swipe} />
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
        </>
      )}
      <Err>{error}</Err>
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

function SwipeCard({ card, active, onSwipe }) {
  const [dx, setDx] = useState(0)
  const start = useRef(null)
  const [more, setMore] = useState(false)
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
      <div className="info" onPointerDown={(e) => e.stopPropagation()} onClick={() => setMore((m) => !m)}>
        <h2 style={{ margin: 0 }}>{card.display_name}{card.age ? `, ${card.age}` : ''} {card.is_verified && <span title="Verified">✓</span>}</h2>
        <div className="small">{card.km !== undefined ? `${card.km} km away` : ''}{card.job_title ? ` · ${card.job_title}` : ''}</div>
        {card.liked_you && <div className="small"><b>Likes you</b></div>}
        {GOAL[card.relationship_goal] && <div className="small">{GOAL[card.relationship_goal]}{card.same_goal && ', like you'}</div>}
        {more && (
          <div className="small" style={{ marginTop: '.5rem' }}>
            {card.bio && <p style={{ margin: '0 0 .4rem' }}>{card.bio}</p>}
            {card.shared_activities?.length > 0 && <p style={{ margin: 0 }}>You both like: {card.shared_activities.join(', ').replaceAll('_', ' ')}</p>}
          </div>
        )}
        {!more && <div className="small" style={{ opacity: .8 }}>Tap for more</div>}
      </div>
    </div>
  )
}
