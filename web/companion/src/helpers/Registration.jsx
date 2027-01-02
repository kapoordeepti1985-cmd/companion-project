// A new helper's registration: services, ID and PAN, details for the police check, then a selfie. All are required. Only then does it say that the
// details went to our team. Someone who stops halfway comes back to the open step. What is missing is decided by the server
// (registration_missing in services/booking_service/tasks.py); the phone app uses the same list.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { get } from '@shared/api.js'
import { Verification } from '@shared/Profile.jsx'
import { Err, useAction } from '@shared/ui.jsx'
import GuidedCamera from '../camera/GuidedCamera.jsx'
import { KycCards } from './Kyc.jsx'
import { PoliceCard } from './Police.jsx'
import { THANKS } from './Thanks.jsx'
import './kyc.css'

const TITLES = { services: 'Your services', papers: 'Your ID and PAN', police: 'Police check details', selfie: 'Your selfie' }

// form(done): the services form; it calls done() once it is saved.
export function Registration({ missing, kycOn, policeOn, reload, form }) {
  const steps = ['services', ...(kycOn ? ['papers'] : []), ...(policeOn ? ['police'] : []), 'selfie']
  const [change, setChange] = useState(false)   // went back to the services
  const nav = useNavigate()
  const act = useAction()
  const top = useRef(null)
  const now = change ? 'services' : missing[0]
  const first = useRef(now)
  useEffect(() => { if (first.current !== now) { first.current = now; top.current?.scrollIntoView() } }, [now])
  const next = () => act.run(async () => {
    setChange(false)
    const m = await get('/helpers/me')
    if (m.registration_missing?.length) reload(); else nav(THANKS)
  })
  return (
    <div className="stack" style={{ maxWidth: 760 }} ref={top}>
      <h1 style={{ margin: 0 }}>{now === 'services' ? 'Which services do you want to provide?' : 'Finish your registration'}</h1>
      <p style={{ margin: 0 }}>Every step is required. We can check and approve you once all of them are done.</p>
      <ol className="reg-steps">
        {steps.map((s, n) => {
          const done = !missing.includes(s)
          return (
            <li key={s} className={s === now ? 'on' : done ? 'done' : ''} aria-current={s === now ? 'step' : undefined}>
              <span aria-hidden="true">{done ? '✓' : n + 1}</span><b>{TITLES[s]}</b>
              {s === 'services' && done && !change && <button type="button" className="ghost small" onClick={() => setChange(true)}>Change</button>}
            </li>
          )
        })}
      </ol>
      {now === 'services' && form(next)}
      {now === 'papers' && <KycCards onSent={next} />}
      {now === 'police' && <PoliceCard onSent={next} />}
      {now === 'selfie' && <Verification title="Take a selfie" text="Take a live selfie doing a pose. We compare it with your ID. Customers never see it." onSent={next} Camera={GuidedCamera} />}
      <Err>{act.error}</Err>
    </div>
  )
}
