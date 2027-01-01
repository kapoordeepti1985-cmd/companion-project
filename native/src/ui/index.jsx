// The building blocks of every screen: real phone parts, in the website's colours. Texts are translated here (T), so a screen
// is written in English only. What people typed themselves (names, addresses) gets `raw`.
import { MaterialCommunityIcons } from '@expo/vector-icons'
import * as Haptics from 'expo-haptics'
import { Children, useState } from 'react'
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { tr, useLang } from '../lib/i18n.js'
import { C } from '../lib/theme.js'

const tap = () => { if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {}) }

// ---------------- text ----------------
// "From ", "₹149", " an hour" next to each other are one text to translate
const words = (children) => {
  const out = []
  Children.toArray(children).forEach((c) => {
    if (typeof c === 'string' || typeof c === 'number') { if (typeof out[out.length - 1] === 'string') out[out.length - 1] += c; else out.push(String(c)) } else out.push(c)
  })
  return out.map((c) => (typeof c === 'string' ? tr(c) : c))
}
export function T({ children, raw, style, muted, small, bold, color, center, ...rest }) {
  useLang()
  return <Text {...rest} style={[s.text, muted && { color: C.muted }, small && s.small, bold && s.bold, color && { color }, center && { textAlign: 'center' }, style]}>{raw ? children : words(children)}</Text>
}
export const H1 = (p) => <T accessibilityRole="header" {...p} style={[s.h1, p.style]} />
export const H2 = (p) => <T accessibilityRole="header" {...p} style={[s.h2, p.style]} />
export const Icon = ({ name, size = 22, color = C.brand }) => <MaterialCommunityIcons name={name} size={size} color={color} />

// ---------------- a page ----------------
export function Screen({ children, reload, top, offline, footer }) {
  const edge = useSafeAreaInsets()
  const [busy, setBusy] = useState(false)
  const pull = async () => { setBusy(true); await reload(); setBusy(false) }
  return (
    <KeyboardAvoidingView style={[s.page, top && { paddingTop: edge.top }]} behavior={Platform.OS === 'web' ? undefined : 'padding'} keyboardVerticalOffset={top ? 0 : edge.top + 56}>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS === 'ios' ? 'on-drag' : undefined} contentContainerStyle={[s.scroll, top && { paddingTop: 16 }, !footer && { paddingBottom: edge.bottom + 28 }]}
        refreshControl={reload ? <RefreshControl refreshing={busy} onRefresh={pull} colors={[C.brand]} tintColor={C.brand} /> : undefined}>
        {offline && <View style={s.offline}><Icon name="wifi-off" size={18} color={C.warn} /><T small color={C.warn} style={s.fill}>No internet connection. This is what was saved last.</T></View>}
        {children}
      </ScrollView>
      {footer && <View style={[s.footer, { paddingBottom: edge.bottom + 12 }]}>{footer}</View>}
    </KeyboardAvoidingView>
  )
}
export const Card = ({ style, tone, ...p }) => <View {...p} style={[s.card, tone === 'sun' && { borderColor: C.sun, backgroundColor: C.sunPale, borderWidth: 2 }, tone === 'pale' && { backgroundColor: C.pale, borderColor: C.pale }, tone === 'ok' && { backgroundColor: C.okPale, borderColor: C.okPale }, style]} />
export const Row = ({ style, ...p }) => <View {...p} style={[s.row, style]} />
export const Between = ({ style, ...p }) => <View {...p} style={[s.row, { justifyContent: 'space-between' }, style]} />
export const Err = ({ children }) => (children ? <View style={s.err} accessibilityLiveRegion="polite"><Icon name="alert-circle-outline" size={20} color={C.bad} /><T color={C.bad} style={s.fill}>{children}</T></View> : null)
export function Loading({ error, retry }) {
  return (
    <View style={s.middle}>
      {error ? <><Icon name="cloud-alert-outline" size={44} color={C.muted} /><T center muted>{error}</T><Btn kind="ghost" onPress={retry}>Try again</Btn></> : <ActivityIndicator size="large" color={C.brand} />}
    </View>
  )
}

// ---------------- buttons ----------------
export function Btn({ children, onPress, busy, disabled, kind = 'main', icon, small, style }) {
  const [bg, ink, line] = { main: [C.brand, '#fff', C.brand], go: [C.go, '#fff', C.go], ghost: ['#fff', C.brand, '#b9cdec'], bad: ['#fff', C.bad, '#efc2c2'], sos: [C.bad, '#fff', C.bad] }[kind]
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!(busy || disabled), busy: !!busy }} disabled={!!(busy || disabled)} android_ripple={{ color: '#ffffff44' }}
      onPress={() => { tap(); onPress?.() }} style={({ pressed }) => [s.btn, small && s.btnSmall, { backgroundColor: bg, borderColor: line, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }, style]}>
      {busy ? <ActivityIndicator color={ink} /> : icon && <Icon name={icon} size={small ? 18 : 21} color={ink} />}
      <T bold color={ink} center style={{ fontSize: small ? 15 : 17, flexShrink: 1 }}>{children}</T>
    </Pressable>
  )
}
export function LinkRow({ icon, title, sub, onPress, last, danger }) {
  return (
    <Pressable accessibilityRole="button" onPress={() => { tap(); onPress() }} android_ripple={{ color: C.pale }} style={[s.link, !last && s.under]}>
      <Icon name={icon} color={danger ? C.bad : C.brand} />
      <View style={s.fill}><T bold color={danger ? C.bad : undefined}>{title}</T>{!!sub && <T small muted>{sub}</T>}</View>
      <Icon name="chevron-right" color={C.muted} />
    </Pressable>
  )
}
export const Chip = ({ on, onPress, children }) => (
  <Pressable accessibilityRole="button" accessibilityState={{ selected: !!on }} onPress={() => { tap(); onPress() }} style={[s.chip, on && { backgroundColor: C.brand, borderColor: C.brand }]}><T bold color={on ? '#fff' : C.brand} style={{ fontSize: 15 }}>{children}</T></Pressable>
)
export function Tick({ on, onPress, children, round }) {
  return (
    <Pressable accessibilityRole={round ? 'radio' : 'checkbox'} accessibilityState={{ checked: !!on }} onPress={() => { tap(); onPress() }} style={s.tick}>
      <Icon name={round ? (on ? 'radiobox-marked' : 'radiobox-blank') : on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={27} color={on ? C.brand : C.muted} />
      <View style={s.fill}>{typeof children === 'string' ? <T bold>{children}</T> : children}</View>
    </Pressable>
  )
}
export function Pill({ children, tone }) {
  const [bg, ink] = { ok: [C.okPale, C.ok], bad: [C.badPale, C.bad], grey: ['#eceff5', C.muted], sun: [C.sunPale, C.warn] }[tone] || [C.pale, C.brand]
  return <View style={[s.pill, { backgroundColor: bg }]}><T small bold color={ink}>{children}</T></View>
}

// ---------------- fields ----------------
export function Field({ label, hint, error, style, inputStyle, note, ...p }) {
  const [on, setOn] = useState(false)
  useLang()
  return (
    <View style={[s.field, style]}>
      {!!label && <T bold small>{label}</T>}
      <TextInput placeholderTextColor="#94a0b8" accessibilityLabel={tr(label || p.placeholder || '')} {...p} placeholder={tr(p.placeholder)} onFocus={() => setOn(true)} onBlur={() => setOn(false)}
        style={[s.input, p.multiline && { minHeight: 92, textAlignVertical: 'top' }, on && { borderColor: C.brand }, error && { borderColor: C.bad }, inputStyle]} />
      {note}
      {!!error && <T small color={C.bad}>{error}</T>}
      {!!hint && <T small muted>{hint}</T>}
    </View>
  )
}
export const CodeField = ({ length, ...p }) => <Field keyboardType="number-pad" maxLength={length} placeholder={'0'.repeat(length)} autoComplete={length === 6 ? 'one-time-code' : 'off'} {...p} onChangeText={(t) => p.onChangeText(t.replace(/\D/g, ''))} inputStyle={s.code} />

// Chosen from a list that comes up from the bottom. options: [[value, text], ...]
export function Select({ label, value, options, onChange, error, style, placeholder = 'Choose' }) {
  const [open, setOpen] = useState(false)
  const now = options.find(([v]) => v === value)
  return (
    <View style={[s.field, style]}>
      {!!label && <T bold small>{label}</T>}
      <Pressable accessibilityRole="button" accessibilityLabel={`${tr(label || '')} ${now ? tr(now[1]) : ''}`} onPress={() => setOpen(true)} style={[s.input, s.select, error && { borderColor: C.bad }]}>
        <T color={now ? C.text : '#94a0b8'} numberOfLines={1} style={s.fill}>{now ? now[1] : placeholder}</T><Icon name="chevron-down" color={C.muted} />
      </Pressable>
      {!!error && <T small color={C.bad}>{error}</T>}
      <Sheet open={open} onClose={() => setOpen(false)} title={label || placeholder}>
        <FlatList data={options} keyExtractor={([v]) => String(v)} style={{ maxHeight: 420 }} initialNumToRender={60} initialScrollIndex={options.length > 12 ? Math.max(0, options.findIndex(([v]) => v === value) - 2) : undefined}
          getItemLayout={(_, i) => ({ length: 52, offset: 52 * i, index: i })}
          renderItem={({ item: [v, text] }) => (
            <Pressable accessibilityRole="button" onPress={() => { tap(); setOpen(false); onChange(v) }} style={[s.option, v === value && { backgroundColor: C.pale }]}>
              <T bold={v === value} color={v === value ? C.brand : undefined}>{text}</T>{v === value && <Icon name="check" />}
            </Pressable>)} />
      </Sheet>
    </View>
  )
}
export function Sheet({ open, onClose, title, children }) {
  const edge = useSafeAreaInsets()
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={s.dim} onPress={onClose} accessibilityLabel={tr('Close')} />
      <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={s.sheetAt} pointerEvents="box-none">
        <View style={[s.sheet, { paddingBottom: edge.bottom + 16 }]}><Between><H2 style={s.fill}>{title}</H2><Pressable hitSlop={12} accessibilityRole="button" accessibilityLabel={tr('Close')} onPress={onClose}><Icon name="close" color={C.muted} /></Pressable></Between>{children}</View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

export function Stars({ n, onChange, size = 20 }) {
  return <Row style={{ gap: onChange ? 8 : 1 }} accessibilityLabel={`${n} / 5`}>{[1, 2, 3, 4, 5].map((k) => {
    const star = <Icon name={k <= n ? 'star' : 'star-outline'} size={size} color={k <= n ? C.sun : '#b8c2d6'} />
    return onChange ? <Pressable key={k} accessibilityRole="button" accessibilityLabel={`${k} ${tr('stars')}`} onPress={() => { tap(); onChange(k) }}>{star}</Pressable> : <View key={k}>{star}</View>
  })}</Row>
}

// "Are you sure?" in the phone's own box
export function ask(text, yes, onYes) {
  if (Platform.OS === 'web') { if (window.confirm(tr(text))) onYes(); return }
  Alert.alert('', tr(text), [{ text: tr('Back'), style: 'cancel' }, { text: tr(yes), onPress: onYes, style: 'destructive' }])
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg }, fill: { flex: 1, minWidth: 0 }, scroll: { padding: 16, gap: 14, width: '100%', maxWidth: 640, alignSelf: 'center' },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 30, backgroundColor: C.bg },
  text: { fontSize: 16, lineHeight: 23, color: C.text }, small: { fontSize: 14, lineHeight: 20 }, bold: { fontWeight: '700' },
  h1: { fontSize: 25, lineHeight: 34, fontWeight: '800', color: C.navy }, h2: { fontSize: 19, lineHeight: 27, fontWeight: '800', color: C.navy },
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  offline: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: C.sunPale, borderRadius: 12, padding: 12 },
  err: { flexDirection: 'row', gap: 8, backgroundColor: C.badPale, borderRadius: 12, padding: 12 },
  footer: { paddingHorizontal: 16, paddingTop: 12, gap: 10, backgroundColor: '#fff', borderTopWidth: 1, borderColor: C.line },
  btn: { minHeight: 52, borderRadius: 14, borderWidth: 1.5, paddingHorizontal: 18, paddingVertical: 10, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  btnSmall: { minHeight: 44, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 6 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, minHeight: 56 }, under: { borderBottomWidth: 1, borderColor: C.line },
  chip: { minHeight: 44, minWidth: 48, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1.5, borderColor: '#b9cdec', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  tick: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46 }, pill: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start' },
  field: { gap: 5 }, input: { minHeight: 52, borderRadius: 12, borderWidth: 1.5, borderColor: '#c5d0e4', backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 10, fontSize: 17, color: C.text },
  select: { flexDirection: 'row', alignItems: 'center' }, code: { fontSize: 26, letterSpacing: 10, fontWeight: '700', textAlign: 'center' },
  option: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, borderRadius: 10 },
  dim: { ...StyleSheet.absoluteFillObject, backgroundColor: '#0b155088' }, sheetAt: { flex: 1, justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 14, width: '100%', maxWidth: 640, alignSelf: 'center' },
})
