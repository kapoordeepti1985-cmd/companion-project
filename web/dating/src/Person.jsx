import { get } from '@shared/api.js'
import { SafetyButton } from '@shared/Safety.jsx'
import { Err, Loading, Modal, useLoad } from '@shared/ui.jsx'

export const GOAL = { long_term: 'Looking for a long-term partner', short_term: 'Looking for something casual', friends: 'Looking for new friends', figuring_out: 'Still figuring it out' }
const words = (slugs) => (slugs || []).map((s) => s.replaceAll('_', ' ')).join(', ')

// Someone's whole profile: every approved photo, what they wrote, and Report or block.
export default function Person({ userId, name, onClose, onBlocked }) {
  const [p, err] = useLoad(() => get(`/profiles/${userId}`), [userId])
  return (
    <Modal title={name} onClose={onClose}>
      {err ? <Err>{err}</Err> : !p ? <Loading /> : (
        <div className="stack person">
          <div className="person-photos">
            {p.photos.map((x, i) => <img key={x.photo_id} src={x.url} alt={`${p.display_name}, photo ${i + 1}`} />)}
          </div>
          <div>
            <b>{p.display_name}{p.age ? `, ${p.age}` : ''}</b> {p.is_verified && <span className="ok small">✓ Selfie checked</span>}
            <div className="muted small">{[p.city, p.job_title, p.height_cm && `${p.height_cm} cm`].filter(Boolean).join(' · ')}</div>
          </div>
          {p.bio && <p translate="no" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{p.bio}</p>}
          {GOAL[p.relationship_goal] && <p style={{ margin: 0 }}>{GOAL[p.relationship_goal]}</p>}
          {p.activity_slugs.length > 0 && <p style={{ margin: 0 }}><b>Enjoys:</b> {words(p.activity_slugs)}</p>}
          {p.languages.length > 0 && <p style={{ margin: 0 }}><b>Speaks:</b> {p.languages.join(', ')}</p>}
          <div><SafetyButton userId={userId} name={p.display_name} onBlocked={() => { onClose(); onBlocked?.() }} /></div>
        </div>
      )}
    </Modal>
  )
}
