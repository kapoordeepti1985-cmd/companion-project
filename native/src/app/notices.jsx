import { router } from 'expo-router'
import { useEffect } from 'react'
import { Pressable, View } from 'react-native'
import { post, useLoad, useUser } from '../lib/api.js'
import { noticeText, opens } from '../lib/notices.js'
import { C } from '../lib/theme.js'
import { ago } from '../lib/words.js'
import { Card, Icon, Loading, Row, Screen, T } from '../ui/index.jsx'

export default function Notices() {
  const helper = useUser()?.role === 'companion'
  const { data, error, offline, reload } = useLoad('/notifications')
  useEffect(() => { if (data?.some((n) => !n.read)) post('/notifications/read').catch(() => {}) }, [data])
  if (!data) return <Loading error={error} retry={reload} />
  return (
    <Screen reload={reload} offline={offline}>
      {!data.length && <Card style={{ alignItems: 'center', paddingVertical: 30 }}><Icon name="bell-outline" size={44} color={C.muted} /><T muted>Nothing new yet.</T></Card>}
      {data.map((n) => {
        const to = opens(n, helper)
        return <Pressable key={n.notification_id} accessibilityRole={to ? 'button' : undefined} disabled={!to} onPress={() => router.navigate(to)}>
          <Card style={[{ paddingVertical: 12 }, !n.read && { borderColor: C.brand }]}><Row><Icon name={n.read ? 'bell-outline' : 'bell-ring'} color={n.read ? C.muted : C.go} />
            <View style={{ flex: 1 }}><T bold={!n.read}>{noticeText(n)}</T><T small muted>{ago(n.created_at)}</T></View>{to && <Icon name="chevron-right" color={C.muted} />}</Row></Card></Pressable>
      })}
    </Screen>
  )
}
