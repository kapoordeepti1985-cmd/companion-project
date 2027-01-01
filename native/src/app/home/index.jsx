// The customer's home: what needs them now, the next booking, and all services.
import { router, useFocusEffect } from 'expo-router'
import { useCallback } from 'react'
import { Pressable } from 'react-native'
import { feature, hiring, useLoad } from '../../lib/api.js'
import { tr } from '../../lib/i18n.js'
import { C } from '../../lib/theme.js'
import { rupees } from '../../lib/words.js'
import Booking from '../../ui/Booking.jsx'
import { Btn, Card, H1, H2, Icon, Loading, Row, Screen, T } from '../../ui/index.jsx'
import NotOpen from '../../ui/NotOpen.jsx'
import Services from '../../ui/Services.jsx'

export default function Home() {
  const mine = useLoad('/tasks/mine'), me = useLoad('/profiles/me'), notes = useLoad('/notifications'), chats = useLoad('/conversations'), cat = useLoad(hiring() ? null : '/service-catalogue')
  const reload = useCallback(() => Promise.all([mine, notes, chats].map((x) => x.reload())), [mine.reload, notes.reload, chats.reload])
  useFocusEffect(useCallback(() => { reload() }, [reload]))
  if (!mine.data) return <Loading error={mine.error} retry={mine.reload} />
  const rows = mine.data, name = me.data?.display_name
  const code = rows.find((t) => t.status === 'done')
  const next = rows.filter((t) => ['open', 'assigned', 'in_progress'].includes(t.status)).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0]
  const rate = rows.find((t) => t.status === 'completed' && t.helpers.some((h) => h.my_rating == null))
  const round = (icon, n, to, label) => <Pressable accessibilityRole="button" accessibilityLabel={tr(label)} hitSlop={6} onPress={() => router.push(to)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
    <Icon name={icon} size={27} />{n > 0 && <T raw bold center color="#fff" style={{ position: 'absolute', top: 1, right: 0, fontSize: 12, lineHeight: 19, minWidth: 19, borderRadius: 10, overflow: 'hidden', backgroundColor: C.go }}>{n > 99 ? '99+' : n}</T>}</Pressable>
  return (
    <Screen top reload={() => Promise.all([reload(), cat.reload()])} offline={mine.offline}>
      <Row><H1 style={{ flex: 1 }}>{name ? `Welcome, ${name}!` : 'Welcome!'}</H1>{round('chat-outline', (chats.data || []).reduce((n, c) => n + (c.unread_count || 0), 0), '/chats', 'Chats')}{round('bell-outline', (notes.data || []).filter((n) => !n.read).length, '/notices', 'Notifications')}</Row>
      {code && <Pressable accessibilityRole="button" onPress={() => router.push(`/booking/${code.task_id}`)}><Card tone="sun"><T bold>{`Your helper finished: ${tr(code.service_name)}`}</T><T>{code.pay_mode === 'direct' ? `Pay them ${rupees(code.amount_paise)}, then give them your happy code` : 'Happy with the work? Give them your happy code'}</T></Card></Pressable>}
      {rate && <Pressable accessibilityRole="button" onPress={() => router.push(`/booking/${rate.task_id}`)}><Card><Row><Icon name="star-outline" color={C.sun} /><T bold style={{ flex: 1 }}>{`How was ${rate.helpers.find((h) => h.my_rating == null).name}?`}</T><Icon name="chevron-right" color={C.muted} /></Row></Card></Pressable>}
      {next && <><H2>Next booking</H2><Booking t={next} /></>}
      {hiring() ? <><NotOpen /><Card><T bold>Want to earn instead?</T><Btn small kind="ghost" icon="briefcase-outline" onPress={() => router.push('/start-working')}>Join as a helper</Btn></Card></> : <>
        <H2>What do you need help with?</H2>
        {cat.data ? <Services cat={cat.data} /> : <T muted center>{cat.error || 'One moment…'}</T>}
        {feature('helper_browse') && <Btn kind="ghost" icon="account-search-outline" onPress={() => router.push('/helpers')}>Browse Helpers</Btn>}
      </>}
    </Screen>
  )
}
