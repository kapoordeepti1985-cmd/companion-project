// One request a helper can accept: on the home page, and (big) over the whole screen when it is new.
import { router } from 'expo-router'
import { View } from 'react-native'
import { post, useAction } from '../lib/api.js'
import { loadBoard } from '../lib/board.js'
import { C, SERVICE_ICONS } from '../lib/theme.js'
import { place, rupees, startsAt, timeLeft } from '../lib/words.js'
import { ask, Between, Btn, Card, Err, Icon, Pill, Row, T } from './index.jsx'

export function useAnswer(t, onDone) {
  const act = useAction()
  return {
    ...act,
    accept: () => act.run(async () => {
      try { await post(`/tasks/${t.task_id}/take`) } catch (e) { loadBoard(); throw e }   // someone was faster: it leaves the list
      onDone?.(); loadBoard(); router.push(`/job/${t.task_id}`)
    }),
    decline: () => {
      const no = () => act.run(async () => { await post(`/tasks/${t.task_id}/decline`); onDone?.(); loadBoard() })
      if (t.for_me) ask('Decline this request? The customer asked only you.', 'Decline', no); else no()
    },
  }
}

export function Facts({ t }) {
  return (
    <View style={{ gap: 6 }}>
      <Row><Icon name="calendar-clock" size={20} color={C.muted} /><T style={{ flex: 1 }}>{startsAt(t)}</T></Row>
      <Row><Icon name="map-marker-outline" size={20} color={C.muted} /><T raw style={{ flex: 1 }}>{place(t)}</T></Row>
    </View>
  )
}

export default function Request({ t }) {
  const a = useAnswer(t)
  const mine = t.for_me || t.asked_me
  return (
    <Card>
      {mine && t.respond_by && <Row style={{ flexWrap: 'wrap' }}><Pill tone="sun">{timeLeft(t.respond_by)}</Pill><T small>{t.for_me ? 'The customer picked you' : 'The first helper to accept gets it'}</T></Row>}
      <Between><Icon name={SERVICE_ICONS[t.service_slug] || 'briefcase-outline'} size={26} /><T bold style={{ flex: 1 }}>{t.service_name}</T></Between>
      <T bold color={C.ok} style={{ fontSize: 19 }}>{`You earn ${rupees(t.my_share_paise)}`}</T>
      <Facts t={t} />
      {!!t.details && <T raw muted>{t.details}</T>}
      {!!t.customer_score?.ratings && <T small muted>{`Helpers gave this customer ⭐ ${t.customer_score.rating} (${t.customer_score.ratings})`}</T>}
      <Err>{a.error}</Err>
      <Row><Btn style={{ flex: 1 }} busy={a.busy} onPress={a.accept}>Accept</Btn>
        {mine && <Btn kind="ghost" style={{ flex: 1 }} disabled={a.busy} onPress={a.decline}>{t.for_me ? 'Decline' : "I'm not free"}</Btn>}</Row>
    </Card>
  )
}
