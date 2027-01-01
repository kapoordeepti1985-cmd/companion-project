// A new request fills the screen and the phone rings and shakes for half a minute, like a ride on a driver's phone. For a
// closed app: lib/alerts.js.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import { Modal, StyleSheet, Vibration, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { clearAlert, quiet, ring } from '../lib/alerts.js'
import { useBoard, waitingIn } from '../lib/board.js'
import { C, SERVICE_ICONS } from '../lib/theme.js'
import { rupees, when } from '../lib/words.js'
import { Btn, Err, H1, Icon, T } from './index.jsx'
import { Facts, useAnswer } from './Request.jsx'

const KEY = 'requests-seen'   // shown already or put off: it doesn't come up by itself again
const night = () => { const h = new Date(Date.now() + 5.5 * 3600e3).getUTCHours(); return h < 8 || h >= 22 }

export default function RequestAlert() {
  const b = useBoard()
  const [seen, setSeen] = useState(null)
  useEffect(() => { AsyncStorage.getItem(KEY).then((x) => setSeen(JSON.parse(x) || []), () => setSeen([])) }, [])
  const job = seen && waitingIn(b).find((t) => !seen.includes(t.task_id))
  if (!job) return null
  const done = () => setSeen((x) => { const n = [job.task_id, ...x].slice(0, 100); AsyncStorage.setItem(KEY, JSON.stringify(n)).catch(() => {}); return n })
  return <Full key={job.task_id} t={job} onDone={done} />
}

function Full({ t, onDone }) {
  const edge = useSafeAreaInsets()
  const a = useAnswer(t, onDone)
  const [, tick] = useState(0)
  useEffect(() => {
    clearAlert(t.task_id)
    if (!night()) { ring(); Vibration.vibrate([0, 350, 150, 350, 150, 600, 900], true) }
    const hush = () => { quiet(); Vibration.cancel() }
    const stop = setTimeout(hush, 30000)
    const clock = setInterval(() => tick((n) => n + 1), 1000)
    return () => { clearTimeout(stop); clearInterval(clock); hush() }
  }, [])
  const left = Math.max(0, Math.round((new Date(t.respond_by) - Date.now()) / 1000))
  return (
    <Modal visible animationType="slide" onRequestClose={onDone} statusBarTranslucent navigationBarTranslucent>
      <StatusBar style="light" />
      <View style={[s.page, { paddingTop: edge.top + 24, paddingBottom: edge.bottom + 20 }]}>
        <View style={s.bell}><Icon name="bell-ring" size={40} color="#fff" /></View>
        <T bold center color="#cfe0ff" style={{ fontSize: 18 }}>{t.for_me ? 'A customer picked you' : 'New request near you'}</T>
        <View style={s.box}>
          <Icon name={SERVICE_ICONS[t.service_slug] || 'briefcase-outline'} size={44} />
          <H1 center>{t.service_name}</H1>
          <T bold center color={C.ok} style={{ fontSize: 30, lineHeight: 40 }}>{`You earn ${rupees(t.my_share_paise)}`}</T>
          <View style={{ alignSelf: 'stretch', gap: 6 }}><Facts t={t} /></View>
          {!!t.details && <T raw muted numberOfLines={4}>{t.details}</T>}
          <T bold center color={C.warn}>{left < 3600 ? `Time left: ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `Answer by ${when(t.respond_by)}`}</T>
        </View>
        <View style={{ flex: 1 }} />
        <Err>{a.error}</Err>
        <Btn kind="go" busy={a.busy} onPress={a.accept} style={{ minHeight: 66 }}>Accept</Btn>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Btn kind="ghost" style={{ flex: 1 }} disabled={a.busy} onPress={a.decline}>I'm not free</Btn>
          <Btn kind="ghost" style={{ flex: 1 }} disabled={a.busy} onPress={onDone}>Decide later</Btn>
        </View>
      </View>
    </Modal>
  )
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.navy, paddingHorizontal: 20, gap: 14 },
  bell: { alignSelf: 'center', width: 84, height: 84, borderRadius: 42, backgroundColor: C.go, alignItems: 'center', justifyContent: 'center' },
  box: { backgroundColor: '#fff', borderRadius: 24, padding: 22, gap: 12, alignItems: 'center' },
})
