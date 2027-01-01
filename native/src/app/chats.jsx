import { router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect } from 'react'
import { Pressable, View } from 'react-native'
import { useLoad, useUser } from '../lib/api.js'
import { onLive } from '../lib/live.js'
import { C } from '../lib/theme.js'
import { ago } from '../lib/words.js'
import { Card, Icon, Loading, Row, Screen, T } from '../ui/index.jsx'

export default function Chats() {
  const helper = useUser()?.role === 'companion'
  const { data, error, offline, reload } = useLoad('/conversations')
  useFocusEffect(useCallback(() => { reload() }, [reload]))
  useEffect(() => onLive((ev) => { if (ev.type === 'message') reload() }), [reload])
  if (!data) return <Loading error={error} retry={reload} />
  return (
    <Screen reload={reload} offline={offline}>
      {!data.length && <Card style={{ alignItems: 'center', paddingVertical: 30 }}><Icon name="chat-outline" size={44} color={C.muted} /><T center muted>{helper ? 'No chats yet. Once you accept a job, you can write to the customer here.' : 'No chats yet. Once a helper accepts your booking, you can write to them here.'}</T></Card>}
      {data.map((c) => (
        <Pressable key={c.conversation_id} accessibilityRole="button" onPress={() => router.push(`/chat/${c.conversation_id}`)}>
          <Card style={{ paddingVertical: 12 }}><Row>
            <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center' }}><T raw bold color={C.brand} style={{ fontSize: 19 }}>{(c.other_name || '?')[0]}</T></View>
            <View style={{ flex: 1 }}><T raw bold>{c.other_name}</T>{c.closed ? <T small muted>Chat closed</T> : c.preview ? <T raw small muted numberOfLines={1}>{c.preview}</T> : <T small muted>Say hello</T>}</View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>{!!c.last_message_at && <T small muted>{ago(c.last_message_at)}</T>}
              {c.unread_count > 0 && <View style={{ backgroundColor: C.go, borderRadius: 11, minWidth: 22, paddingHorizontal: 6 }}><T raw small bold center color="#fff">{c.unread_count}</T></View>}</View>
          </Row></Card>
        </Pressable>))}
    </Screen>
  )
}
