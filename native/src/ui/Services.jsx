// "What do you need help with?": search, or tap a kind of service and then the service. No prices here: the price shows when
// booking.
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { findServices } from '../lib/booking.js'
import { tr } from '../lib/i18n.js'
import { C, SERVICE_ICONS } from '../lib/theme.js'
import { Btn, Chip, Field, Icon, T } from './index.jsx'

export default function Services({ cat, helper, only }) {
  const list = only ? cat.services.filter((s) => only.includes(s.slug)) : cat.services
  const kinds = Object.entries(cat.categories).filter(([k]) => list.some((s) => s.category === k))
  const [kind, setKind] = useState(null)
  const [text, setText] = useState('')
  const now = kind || kinds[0]?.[0]
  const shown = text.trim() ? findServices({ ...cat, services: list }, text, tr) : only ? list : list.filter((s) => s.category === now)
  return (
    <View style={{ gap: 12 }}>
      {!only && <Field placeholder="Search: medicines, hospital, dog…" value={text} onChangeText={setText} returnKeyType="search" />}
      {!only && !text.trim() && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>{kinds.map(([k, name]) => <Chip key={k} on={k === now} onPress={() => setKind(k)}>{name}</Chip>)}</ScrollView>}
      {shown.map((x) => (
        <Pressable key={x.slug} accessibilityRole="button" android_ripple={{ color: C.pale }} style={s.row} onPress={() => router.push(`/book/${x.slug}${helper ? `?helper=${helper}` : ''}`)}>
          <View style={s.icon}><Icon name={SERVICE_ICONS[x.slug] || 'briefcase-outline'} size={28} /></View>
          <View style={{ flex: 1 }}><T bold>{x.name}</T>{!!x.description && <T small muted numberOfLines={2}>{x.description}</T>}</View>
          <Icon name="chevron-right" color={C.muted} />
        </Pressable>))}
      {!shown.length && <><T muted center>Nothing found. Try another word.</T><Btn small kind="ghost" onPress={() => setText('')}>See all services</Btn></>}
    </View>
  )
}
const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 12, overflow: 'hidden' },
  icon: { width: 52, height: 52, borderRadius: 16, backgroundColor: C.pale, alignItems: 'center', justifyContent: 'center' },
})
