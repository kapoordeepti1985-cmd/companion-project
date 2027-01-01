// One booking, from "looking for a helper" to the rating. It keeps itself up to date.
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Image, Linking, View } from 'react-native'
import { phoneText } from '../../../../web/shared/format.js'
import { del, feature, picture, post, useAction, useLoad, useUser } from '../../lib/api.js'
import { EMPTY, setDraft } from '../../lib/booking.js'
import { onLive } from '../../lib/live.js'
import { C, SERVICE_ICONS } from '../../lib/theme.js'
import { bookingStatus, rupees, startsAt, when } from '../../lib/words.js'
import { ask, Btn, Card, Err, Field, H1, H2, Icon, Loading, Pill, Row, Screen, Sheet, Stars, T } from '../../ui/index.jsx'
import { RateHelper } from '../../ui/Rate.jsx'
import Sos from '../../ui/Sos.jsx'
import { Alerts, Checks, Wellbeing } from '../../ui/Visit.jsx'

const call = (n) => Linking.openURL(`tel:${n}`)
const STATE = { assigned: 'Coming', started: 'Working', finished: 'Finished', paid: 'Finished' }
export default function Booking() {
  const { id, new: fresh } = useLocalSearchParams()
  const user = useUser()
  const { data: t, error, offline, reload } = useLoad(`/tasks/${id}`)
  const act = useAction()
  const [sheet, setSheet] = useState(null)   // cancel, dispute
  const [text, setText] = useState('')
  const waiting = t?.status === 'open'
  useEffect(() => {
    const off = onLive((ev) => { if (ev.type === 'notify') reload() })
    const timer = waiting && setInterval(reload, 15000)
    return () => { off(); clearInterval(timer) }
  }, [waiting, reload])
  if (!t) return <Loading error={error} retry={reload} />
  const direct = t.pay_mode === 'direct', over = ['cancelled', 'expired'].includes(t.status), price = rupees(t.amount_paise), [status, tone] = bookingStatus(t)
  const began = new Date(t.starts_at).getTime(), missed = ['assigned', 'in_progress'].includes(t.status) && began + 15 * 60000 < Date.now()   // as NO_SHOW_MINUTES on the server
  const run = (f) => act.run(async () => { await f(); setSheet(null); setText(''); await reload() })
  const open = (x) => { act.setError(null); setText(''); setSheet(x) }
  const again = () => {
    const p = t.person_id && t.visit_for
    setDraft({ ...EMPTY, slug: t.service_slug, day: t.day, start: t.start_time?.slice(0, 5), hours: t.hours || 0, details: t.details || '', address: t.address || '', area: t.area || '', landmark: t.landmark || '', pincode: t.pincode, phone: phoneText(user.phone) || '',
      who: p ? t.person_id : 'me', person: p ? { ...EMPTY.person, ...Object.fromEntries(Object.entries(p).filter(([k, v]) => k in EMPTY.person && v)) } : EMPTY.person })
    router.push(`/book/${t.service_slug}`)
  }
  return (
    <Screen reload={reload} offline={offline}>
      {fresh && waiting && <Card tone="ok" style={{ alignItems: 'center' }}><Icon name="check-circle" size={54} color={C.ok} /><H1 style={{ textAlign: 'center' }}>Thank you for your booking!</H1><T center>Your request is sent. It is confirmed as soon as a helper accepts it. We also send the answer to your email.</T></Card>}
      {waiting && <Card tone="sun"><Row><Icon name="magnify" size={30} color={C.go} /><H2 style={{ flex: 1 }}>{t.chosen_name ? `Waiting for ${t.chosen_name} to accept` : 'Looking for a helper'}</H2></Row>
        <T>{t.chosen_name ? 'Only this helper was asked.' : t.asked_count > 1 ? `We asked ${t.asked_count} helpers near you. The first to accept comes to you.` : 'We asked a helper near you.'}</T>
        {!!t.respond_by && <T small muted>{`You get an answer by ${when(t.respond_by)} at the latest.`}</T>}<T small muted>{direct ? 'If nobody accepts, you pay nothing.' : 'If nobody accepts, the full amount comes back to your wallet.'}</T></Card>}
      {t.status === 'assigned' && t.helpers.length === 1 && <Card tone="ok"><Row><Icon name="check-circle" color={C.ok} size={30} /><H2>Confirmed</H2></Row><T>{`${t.helpers[0].name} accepted and comes on ${when(t.starts_at)}.`}</T></Card>}
      {over && (t.status === 'expired' || !t.helpers.length) && <Card tone="sun"><H2>{t.cancelled_by && t.cancelled_by === t.customer_id ? 'You cancelled this request' : t.chosen_name ? `${t.chosen_name} can't come` : t.status === 'expired' ? 'No helper accepted' : 'This booking was cancelled'}</H2>
        <T>{direct ? 'You pay nothing.' : 'The full amount is back in your wallet.'}</T>
        {!t.company_name && <Btn small onPress={again}>{t.chosen_name ? 'Ask other helpers' : 'Try another time'}</Btn>}{feature('helper_browse') && <Btn small kind="ghost" onPress={() => router.push('/helpers')}>Browse Helpers</Btn>}</Card>}

      <Card>
        <Row><Icon name={SERVICE_ICONS[t.service_slug] || 'briefcase-outline'} size={30} /><H1 style={{ flex: 1 }}>{t.service_name}</H1></Row>
        <Pill tone={tone}>{status}</Pill>
        <Row><Icon name="calendar-clock" color={C.muted} /><T style={{ flex: 1 }}>{startsAt(t)}</T></Row>
        <Row><Icon name="map-marker-outline" color={C.muted} /><T raw style={{ flex: 1 }}>{[t.address, t.area, t.landmark, t.city, t.pincode].filter(Boolean).join(', ')}</T></Row>
        {!!t.details && <T raw>{t.details}</T>}
        {!!t.visit_for && <T bold>{`Visiting ${t.visit_for.name}`}</T>}
        <Row><T style={{ flex: 1 }}>{over ? 'Price' : t.status === 'completed' ? (direct ? 'You paid the helper' : 'You paid') : direct ? 'Pay the helper when the service is complete' : 'Paid. We hold it until you give your happy code'}</T><T raw bold style={{ fontSize: 19 }}>{price}</T></Row>
        {t.refund_paise > 0 && <Row><T style={{ flex: 1 }}>Returned to your wallet</T><T raw bold>{rupees(t.refund_paise)}</T></Row>}
      </Card>
      <Alerts list={t.alerts} />

      {t.helpers.map((h) => (
        <Card key={h.helper_id} style={{ gap: 12 }}>
          <Row><T raw bold style={{ flex: 1, fontSize: 19 }}>{h.name}</T>{!!STATE[h.status] && <Pill tone={h.status === 'assigned' ? 'ok' : ''}>{STATE[h.status]}</Pill>}</Row>
          <T small muted>{h.rating != null ? `★ ${h.rating} · ${h.tasks_done} tasks done` : 'No ratings yet'}</T>
          {h.selfie_verified && <Row><Icon name="check-decagram" size={18} color={C.ok} /><T small color={C.ok}>Selfie verified</T></Row>}
          <Checks list={h.checks} />
          {!!h.phone && <Btn small kind="ghost" icon="phone" onPress={() => call(h.phone)}>{`Call ${h.name}`}</Btn>}
          {!!h.start_otp && <Code title="Start code" text={`Read it out when ${h.name} arrives.`} code={h.start_otp} />}
          {!!h.finish_otp && <Code title="Your happy code" text={direct ? `Happy with the work? Pay ${t.helpers.length === 1 ? price : 'their part'} to ${h.name}, then give them this code to complete the job.` : `Happy with the work? Give this code to ${h.name}, and the job is complete and they are paid.`} code={h.finish_otp} />}
          {h.code_ok && t.status !== 'completed' && <T bold color={C.ok}>Happy code accepted.</T>}
          {missed && h.status === 'assigned' && <Btn small kind="bad" disabled={act.busy} onPress={() => ask(`Did ${h.name} not come? They will be taken off this booking.`, "They didn't come", () => run(() => post(`/tasks/${id}/no-show`, { helper_id: h.helper_id })))}>{`${h.name} didn't come`}</Btn>}
          {!!h.finish_note && <View><T small bold>Report</T><T raw>{h.finish_note}</T></View>}
          <Wellbeing w={h.wellbeing} />
          {t.status === 'completed' && h.my_rating != null && <View><Row><T>You gave</T><Stars n={h.my_rating} /></Row>{!!h.my_review && <T raw small muted>“{h.my_review}”</T>}</View>}
        </Card>))}
      {t.status === 'completed' && t.helpers.filter((h) => h.my_rating == null).map((h) => <RateHelper key={h.helper_id} id={id} h={h} done={reload} />)}

      {t.photos?.length > 0 && <Card><T bold>Photos from the visit</T><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{t.photos.map((p) => <View key={p.photo_id} style={{ gap: 4 }}>
        <Image source={{ uri: picture(p.url) }} style={{ width: 142, height: 142, borderRadius: 12, backgroundColor: C.bg }} accessibilityLabel="Photo of the visit" />
        <Btn small kind="ghost" disabled={act.busy} onPress={() => ask('Delete this photo? It cannot be brought back.', 'Delete', () => run(() => del(`/tasks/${id}/photos/${p.photo_id}`)))}>Delete</Btn></View>)}</View></Card>}
      {t.status === 'done' && <Card tone="sun"><T bold>Not happy with the work?</T><T>Don't share the happy code. Report a problem and our team will call you.</T></Card>}
      {!sheet && <Err>{act.error}</Err>}
      {t.helpers.length > 0 && ['assigned', 'in_progress'].includes(t.status) && <Sos id={id} />}
      {t.helpers.length > 0 && <Btn kind="ghost" icon="chat-outline" onPress={() => router.push('/chats')}>Chat with your helper</Btn>}
      {['assigned', 'in_progress', 'done'].includes(t.status) && <Btn kind="ghost" icon="alert-circle-outline" onPress={() => open('dispute')}>Report a problem</Btn>}
      {['open', 'assigned'].includes(t.status) && <Btn kind="bad" onPress={() => open('cancel')}>Cancel booking</Btn>}

      <Sheet open={!!sheet} onClose={() => setSheet(null)} title={sheet === 'cancel' ? 'Cancel this booking?' : 'Report a problem'}>
        {sheet === 'cancel' ? <><T>{direct ? "You haven't paid anything, so there is nothing to refund. We'll tell the helper." : waiting || missed || began - Date.now() >= 24 * 3600e3 ? `The full ${price} comes back to your wallet.` : "It's less than 24 hours to the start and a helper has kept the time free, so half comes back to your wallet and the helper gets a share of the rest."}</T>
          <Field label="Reason (optional)" maxLength={300} value={text} onChangeText={setText} /></> : <><T>Our team will look into it and contact you and the helper.</T>
          <Field label="What went wrong?" multiline maxLength={300} value={text} onChangeText={setText} /><T small bold color={C.bad}>If you are in danger, call 112.</T></>}
        <Err>{act.error}</Err>
        {sheet === 'cancel' ? <Btn kind="bad" busy={act.busy} onPress={() => run(() => post(`/tasks/${id}/cancel`, { reason: text }))}>Cancel the booking</Btn>
          : <Btn busy={act.busy} disabled={!text.trim()} onPress={() => run(() => post(`/tasks/${id}/dispute`, { reason: text.trim() }))}>Send to support</Btn>}
      </Sheet>
    </Screen>
  )
}

const Code = ({ title, text, code }) => <Card tone="pale" style={{ alignItems: 'center' }}><T bold>{title}</T><T raw bold selectable color={C.navy} style={{ fontSize: 40, lineHeight: 50, letterSpacing: 12 }} accessibilityLabel={code.split('').join(' ')}>{code}</T><T small center>{text}</T></Card>
