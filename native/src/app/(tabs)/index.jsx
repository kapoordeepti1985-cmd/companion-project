// Home: waiting for approval, or the requests near the helper.
import { Redirect, router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Pressable } from 'react-native'
import { feature, useLoad } from '../../lib/api.js'
import { loadBoard, useBoard, waitingIn } from '../../lib/board.js'
import { tr } from '../../lib/i18n.js'
import { C } from '../../lib/theme.js'
import { Btn, Card, H1, H2, Icon, LinkRow, Loading, Row, Screen, T } from '../../ui/index.jsx'
import AlertsCard from '../../ui/AlertsCard.jsx'
import Request from '../../ui/Request.jsx'
import Steps from '../../ui/Steps.jsx'

const STOPPED = { rejected: 'Not approved. Write to us through the Contact page if you think this is a mistake.', paused: 'Paused by our team. Write to us through the Contact page.' }

export default function Home() {
  const b = useBoard()
  const kyc = useLoad('/helpers/me/kyc'), notes = useLoad('/notifications'), chats = useLoad('/conversations'), plans = useLoad(feature('visit_plans') ? '/tasks/plans' : null)
  useFocusEffect(useCallback(() => { kyc.reload(); notes.reload(); chats.reload(); plans.reload() }, [kyc.reload, notes.reload, chats.reload, plans.reload]))
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t) }, [])   // the minutes left
  const reload = () => Promise.all([loadBoard(), kyc.reload(), notes.reload(), chats.reload(), plans.reload()])
  if (!b.data) return <Loading error={b.error} retry={reload} />
  const { approved, status, jobs } = b.data
  if (!approved && !status) return <Redirect href="/services" />   // just registered: choose the services first
  const mine = waitingIn(b), others = jobs.filter((t) => !mine.includes(t) && !t.for_me && !t.asked_me)
  const open = status === 'pending' && b.data.registration_missing?.length > 0   // ID, PAN and selfie are part of the registration
  const papers = !open && kyc.data?.required && kyc.data.missing.length > 0
  const news = (notes.data || []).filter((n) => !n.read).length, unread = (chats.data || []).reduce((n, c) => n + (c.unread_count || 0), 0), weekly = (plans.data || []).filter((p) => p.status === 'asked').length
  const round = (icon, n, to, label) => <Pressable accessibilityRole="button" accessibilityLabel={tr(label)} hitSlop={6} onPress={() => router.push(to)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
    <Icon name={icon} size={27} />{n > 0 && <T raw bold center color="#fff" style={{ position: 'absolute', top: 1, right: 0, fontSize: 12, lineHeight: 19, minWidth: 19, borderRadius: 10, overflow: 'hidden', backgroundColor: C.go }}>{n > 99 ? '99+' : n}</T>}</Pressable>
  return (
    <Screen top reload={reload} offline={!!b.error}>
      <Row><H1 style={{ flex: 1 }}>{approved ? 'Requests' : 'Welcome, helper!'}</H1>{round('chat-outline', unread, '/chats', 'Chats')}{round('bell-outline', news, '/notices', 'Notifications')}</Row>
      {open ? <Steps missing={b.data.registration_missing} /> : !approved && (status === 'pending' ? (
        <Card tone="sun"><Row><Icon name="timer-sand" color={C.warn} size={26} /><T bold style={{ fontSize: 18 }}>Approval pending</T></Row>
          <T>Our team is checking your details and may call you. We'll tell you by email when you are approved.</T></Card>
      ) : <Card><T>{STOPPED[status]}</T><Btn small kind="ghost" icon="headset" onPress={() => router.push('/contact')}>Contact us</Btn></Card>)}
      {approved && mine.length > 0 && <Card tone="sun" style={{ gap: 12 }}>
        <H2>{mine.length === 1 ? '1 request is waiting for your approval' : `${mine.length} requests are waiting for your approval`}</H2>
        <T small>Accept to get the job. A request closes by itself when its time runs out.</T>
        {mine.map((t) => <Request key={t.task_id} t={t} />)}
      </Card>}
      <AlertsCard />
      {weekly > 0 && <Card tone="sun" style={{ paddingVertical: 2 }}><LinkRow icon="calendar-sync-outline" title="A customer wants you every week" sub="See and answer" onPress={() => router.push('/regular-visits')} last /></Card>}
      {approved && <>
        <H2>{mine.length ? 'More tasks near you' : 'Tasks near you'}</H2>
        {others.map((t) => <Request key={t.task_id} t={t} />)}
        {!others.length && <Card style={{ alignItems: 'center', paddingVertical: 26 }}><Icon name="bell-outline" size={40} color={C.muted} />
          <T center muted>{feature('helper_hiring') ? "You are approved. Customers can't book yet: we open booking area by area, and tell you by email when it opens in yours." : 'No requests right now. We ask you as soon as a customer near you needs a service you offer.'}</T></Card>}
      </>}
      {papers && <Card>
        <Row><Icon name="card-account-details-outline" /><T bold style={{ flex: 1 }}>{kyc.data.status === 'rejected' ? 'Your ID details need a correction' : 'Add your ID and PAN'}</T></Row>
        <T small muted>{approved ? 'You are approved. Please still add these, so that we can check who you are.' : 'We need these before we can approve you.'}</T>
        <Btn small kind="ghost" icon="camera-outline" onPress={() => router.push('/papers')}>Add them now</Btn>
      </Card>}
      <Card style={{ paddingVertical: 2 }}>
        <LinkRow icon="tag-outline" title="My services and prices" sub="What you do, your price and your areas" onPress={() => router.push('/services')} />
        <LinkRow icon="calendar-clock" title="My free times" sub="Days and hours when you can work" onPress={() => router.push('/free-times')} last />
      </Card>
    </Screen>
  )
}
