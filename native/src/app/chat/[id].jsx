// One chat with a customer. Phone numbers stay hidden until both choose to share them (the server hides them).
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { timeOnly } from '../../../../web/shared/format.js'
import { get, post, useAction, useLoad, useUser } from '../../lib/api.js'
import { tr } from '../../lib/i18n.js'
import { onLive, say } from '../../lib/live.js'
import { C } from '../../lib/theme.js'
import { day } from '../../lib/words.js'
import { Btn, Err, Field, Icon, Loading, Row, Select, Sheet, T, Tick } from '../../ui/index.jsx'

const PAGE = 50
export default function Chat() {
  const { id } = useLocalSearchParams()
  const user = useUser(), edge = useSafeAreaInsets()
  const { data: conv, error, reload } = useLoad(`/conversations/${id}`)
  const [msgs, setMsgs] = useState([])   // the newest first, as the list shows them from the bottom
  const [more, setMore] = useState(false)
  const [text, setText] = useState('')
  const [typing, setTyping] = useState(false)
  const [note, setNote] = useState(null)
  const [safety, setSafety] = useState(false)
  const said = useRef(0), act = useAction()
  const add = useCallback((list) => setMsgs((x) => [...new Map([...x, ...list].map((m) => [m.message_id, m])).values()].sort((a, b) => new Date(b.sent_at) - new Date(a.sent_at))), [])
  const latest = useCallback(() => get(`/conversations/${id}/messages?limit=${PAGE}`).then((p) => { add(p); return p }), [id, add])

  useEffect(() => {
    const read = () => post(`/conversations/${id}/read`).catch(() => {})
    latest().then((p) => setMore(p.length === PAGE), () => {}); read()
    let t
    const off = onLive((ev) => {
      if (ev.conversation_id !== id) return
      if (ev.type === 'message') { add([ev.message]); setTyping(false); if (ev.message.sender_id !== user?.user_id) read() }
      if (ev.type === 'typing') { setTyping(true); clearTimeout(t); t = setTimeout(() => setTyping(false), 3000) }
    })
    const every = setInterval(() => latest().catch(() => {}), 15000)   // in case the live connection drops
    return () => { off(); clearInterval(every); clearTimeout(t) }
  }, [id, latest, add, user?.user_id])
  useEffect(() => { if (conv?.moved_to) router.replace(`/chat/${conv.moved_to}`) }, [conv?.moved_to])

  if (!conv || conv.moved_to) return <Loading error={error} retry={reload} />
  const older = () => act.run(async () => { const p = await get(`/conversations/${id}/messages?limit=${PAGE}&before=${msgs[msgs.length - 1].message_id}`); add(p); setMore(p.length === PAGE) })
  const send = () => {
    const body = text.trim()
    if (body) act.run(async () => { const m = await post(`/conversations/${id}/messages`, { body }); setText(''); add([m]); setNote(m.contacts_hidden ? 'Contact details are hidden until you both choose to share them.' : null) })
  }
  const share = () => act.run(async () => { await post(`/conversations/${id}/share-contact`, { share: !conv.contact_shared_by_me }); await reload() })
  const type = (x) => { setText(x); if (Date.now() - said.current > 2500) { said.current = Date.now(); say({ type: 'typing', conversation_id: id }) } }
  return (
    <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'web' ? undefined : 'padding'} keyboardVerticalOffset={edge.top + 56}>
      <Stack.Screen options={{ title: conv.other_name || '', headerRight: () => conv.other_user_id ? <Pressable hitSlop={12} accessibilityRole="button" accessibilityLabel={tr('Report or block')} onPress={() => setSafety(true)}><Icon name="shield-alert-outline" /></Pressable> : null }} />
      <FlatList inverted data={msgs} keyExtractor={(m) => m.message_id} contentContainerStyle={s.list} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={typing ? <T small muted>{`${conv.other_name} is typing…`}</T> : null}
        ListFooterComponent={more ? <Btn small kind="ghost" busy={act.busy} onPress={older}>Older messages</Btn> : !msgs.length ? <T center muted>No messages yet. Say hello.</T> : null}
        renderItem={({ item: m, index: i }) => {
          const mine = m.sender_id === user?.user_id, first = !msgs[i + 1] || day(msgs[i + 1].sent_at) !== day(m.sent_at)
          return <View>{first && <T small muted center style={{ marginVertical: 8 }}>{day(m.sent_at)}</T>}
            <View style={[s.msg, mine ? s.me : s.them]}><T raw selectable color={mine ? '#fff' : C.text}>{m.body}</T><T raw color={mine ? '#dbe7ff' : C.muted} style={s.time}>{timeOnly(m.sent_at)}</T></View></View>
        }} />
      <View style={[s.foot, { paddingBottom: edge.bottom + 10 }]}>
        {!!note && <T small color={C.warn}>{note}</T>}
        <Err>{act.error}</Err>
        {conv.closed ? <T muted center>This chat is closed.</T> : <>
          <Row><T small muted style={{ flex: 1 }}>{conv.contacts_visible ? 'Contacts are shared in this chat.' : 'Phone numbers stay hidden until you both share contacts.'}</T>
            <Pressable accessibilityRole="button" hitSlop={10} disabled={act.busy} onPress={share}><T small bold color={C.brand}>{conv.contact_shared_by_me ? 'Stop sharing' : 'Share my contact'}</T></Pressable></Row>
          <Row><TextInput style={s.input} multiline maxLength={2000} value={text} onChangeText={type} placeholder={tr('Type a message')} accessibilityLabel={tr('Type a message')} placeholderTextColor="#94a0b8" />
            <Pressable accessibilityRole="button" accessibilityLabel={tr('Send')} disabled={act.busy || !text.trim()} onPress={send} style={[s.send, !text.trim() && { opacity: 0.45 }]}><Icon name="send" color="#fff" /></Pressable></Row>
        </>}
      </View>
      {conv.other_user_id && <Safety open={safety} onClose={() => setSafety(false)} conv={conv} id={id} />}
    </KeyboardAvoidingView>
  )
}

const REASONS = [['harassment', 'Harassment or threats'], ['asked_for_money', 'Asked me for money'], ['sexual_request', 'Asked for sexual services'], ['fake_profile', 'Fake profile or scam'], ['underage', 'Looks under 18'], ['other', 'Something else']]
function Safety({ open, onClose, conv, id }) {
  const [reason, setReason] = useState('harassment')
  const [details, setDetails] = useState('')
  const [block, setBlock] = useState(true)
  const act = useAction()
  const go = (report) => act.run(async () => {
    if (report) await post('/safety/reports', { reported_id: conv.other_user_id, reason, details: details || null, context_type: 'chat', context_id: id })
    if (block || !report) await post('/safety/blocks', { blocked_id: conv.other_user_id })
    onClose()
    if (block || !report) router.back()
  })
  return (
    <Sheet open={open} onClose={onClose} title="Report or block">
      <T small bold color={C.bad}>If you are in danger, call 112.</T>
      <Select label="What happened?" value={reason} options={REASONS} onChange={setReason} />
      <Field label="Details (optional)" multiline maxLength={1000} value={details} onChangeText={setDetails} />
      <Tick on={block} onPress={() => setBlock(!block)}>Block this person too</Tick>
      <Err>{act.error}</Err>
      <Row><Btn small kind="ghost" style={{ flex: 1 }} disabled={act.busy} onPress={() => go(false)}>Just block</Btn><Btn small kind="bad" style={{ flex: 1 }} busy={act.busy} onPress={() => go(true)}>Send report</Btn></Row>
    </Sheet>
  )
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg }, list: { padding: 14, gap: 6 },
  msg: { maxWidth: '82%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 }, me: { alignSelf: 'flex-end', backgroundColor: C.brand, borderBottomRightRadius: 5 },
  them: { alignSelf: 'flex-start', backgroundColor: '#fff', borderWidth: 1, borderColor: C.line, borderBottomLeftRadius: 5 }, time: { fontSize: 11, lineHeight: 15, alignSelf: 'flex-end' },
  foot: { backgroundColor: '#fff', borderTopWidth: 1, borderColor: C.line, paddingHorizontal: 14, paddingTop: 10, gap: 8 },
  input: { flex: 1, minHeight: 48, maxHeight: 130, borderRadius: 24, borderWidth: 1.5, borderColor: '#c5d0e4', paddingHorizontal: 16, paddingVertical: 11, fontSize: 16, color: C.text },
  send: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' },
})
