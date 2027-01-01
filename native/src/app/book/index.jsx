// All services; or, from "Book now" on a helper, the ones this helper does.
import { useLocalSearchParams } from 'expo-router'
import { hiring, useLoad } from '../../lib/api.js'
import { H1, Loading, Screen, T } from '../../ui/index.jsx'
import NotOpen from '../../ui/NotOpen.jsx'
import Services from '../../ui/Services.jsx'

export default function Book() {
  const { helper } = useLocalSearchParams()
  const cat = useLoad('/service-catalogue'), card = useLoad(helper ? `/helpers/card/${helper}` : null)
  if (hiring()) return <Screen><NotOpen /></Screen>
  if (!cat.data || (helper && !card.data && !card.error)) return <Loading error={cat.error} retry={cat.reload} />
  const one = helper && card.data
  return (
    <Screen>
      <H1>{one ? `What can ${one.name} help you with?` : 'What do you need help with?'}</H1>
      {helper && !one && <T muted>This helper isn't available any more. Choose a service and we ask the helpers near you.</T>}
      <Services cat={cat.data} helper={one ? helper : null} only={one ? one.services.map((x) => x.slug) : null} />
    </Screen>
  )
}
