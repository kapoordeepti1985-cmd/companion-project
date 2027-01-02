// The last step of a helper's registration. Later the same card is on "My photo and checks".
import { loadBoard } from '../lib/board.js'
import { useLoad } from '../lib/api.js'
import { goOn } from '../lib/registration.js'
import { Loading, Screen } from '../ui/index.jsx'
import Selfie from '../ui/Selfie.jsx'
import { StepOf } from '../ui/Steps.jsx'

export default function SelfieStep() {
  const { data, error, reload } = useLoad('/helpers/me')
  if (!data) return <Loading error={error} retry={reload} />
  return (
    <Screen>
      <StepOf step="selfie" missing={data.registration_missing} />
      <Selfie verified={data.selfie_verified} approved={data.profile?.status === 'approved'} onSent={async () => { loadBoard(); await goOn() }} />
    </Screen>
  )
}
