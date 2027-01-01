// "Browse Helpers": every approved helper, best rated first. No price here: it shows once a service is chosen.
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { Image, View } from 'react-native'
import { get, hiring, picture, useAction, useLoad } from '../lib/api.js'
import { C } from '../lib/theme.js'
import { Btn, Card, Err, Field, Icon, Row, Screen, Select, T } from '../ui/index.jsx'
import NotOpen from '../ui/NotOpen.jsx'
import { Checks } from '../ui/Visit.jsx'

export default function Helpers() {
  const cat = useLoad('/service-catalogue')
  const [service, setService] = useState('')
  const [city, setCity] = useState('')
  const [q, setQ] = useState('')
  const [found, setFound] = useState(null)
  const act = useAction()
  const load = (page) => get(`/helpers/browse?service=${service}&city=${encodeURIComponent(city)}&q=${encodeURIComponent(q.trim())}&page=${page}`)
  useEffect(() => {   // a moment after the typing stops
    let here = true
    const t = setTimeout(() => act.run(async () => { const r = await load(1); if (here) setFound({ ...r, page: 1 }) }), q ? 350 : 0)
    return () => { here = false; clearTimeout(t) }
  }, [service, city, q])   // eslint-disable-line react-hooks/exhaustive-deps
  if (hiring()) return <Screen><NotOpen /></Screen>
  const more = () => act.run(async () => { const r = await load(found.page + 1); setFound((f) => ({ ...r, page: f.page + 1, helpers: [...f.helpers, ...r.helpers.filter((h) => !f.helpers.some((x) => x.helper_id === h.helper_id))] })) })
  return (
    <Screen>
      <Field placeholder="Search by name or place" value={q} onChangeText={setQ} />
      <Row style={{ alignItems: 'flex-end' }}>
        <Select label="Service" style={{ flex: 1 }} value={service} options={[['', 'All services'], ...(cat.data?.services || []).filter((s) => !s.for_business).map((s) => [s.slug, s.name])]} onChange={setService} />
        <Select label="Place" style={{ flex: 1 }} value={city} options={[['', 'All places'], ...(found?.cities || []).map((c) => [c, c])]} onChange={setCity} />
      </Row>
      <Err>{act.error}</Err>
      {found?.helpers.map((h) => (
        <Card key={h.helper_id}>
          <Row style={{ alignItems: 'flex-start' }}>
            {h.photo ? <Image source={{ uri: picture(h.photo) }} style={{ width: 76, height: 76, borderRadius: 18, backgroundColor: C.pale }} accessibilityLabel={h.name} /> : <View style={{ width: 76, height: 76, borderRadius: 18, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center' }}><T raw bold color={C.brand} style={{ fontSize: 30, lineHeight: 38 }}>{h.name[0]}</T></View>}
            <View style={{ flex: 1, gap: 3 }}><T raw bold style={{ fontSize: 18 }}>{h.name}</T><T small>{h.rating ? `★ ${h.rating} (${h.ratings})` : 'New helper'}</T>{!!h.city && <Row style={{ gap: 4 }}><Icon name="map-marker-outline" size={16} color={C.muted} /><T raw small muted>{h.city}</T></Row>}</View>
          </Row>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 }}>{h.services.slice(0, 4).map((s) => <T key={s.slug} small>{s.name}</T>)}{h.services.length > 4 && <T small muted>{`+${h.services.length - 4} more`}</T>}</View>
          {!!h.about && <T raw small muted>{h.about}</T>}
          <Checks list={h.checks} />
          <Btn small onPress={() => router.push(h.services.length === 1 || service ? `/book/${service || h.services[0].slug}?helper=${h.helper_id}` : `/book?helper=${h.helper_id}`)}>Book now</Btn>
        </Card>))}
      {found?.more && <Btn kind="ghost" busy={act.busy} onPress={more}>Show more helpers</Btn>}
      {found && !found.helpers.length && <Card style={{ alignItems: 'center', paddingVertical: 28 }}><Icon name="account-search-outline" size={44} color={C.muted} /><T center muted>{service || city || q ? 'No helper matches this yet' : 'Our first helpers are joining now'}</T><Btn small onPress={() => router.push('/book')}>Book a helper</Btn></Card>}
    </Screen>
  )
}
