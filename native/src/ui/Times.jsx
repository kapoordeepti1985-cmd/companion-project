// When a helper can work: any time, or certain days and hours, and the dates when they are not free (or work extra).
import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { indiaDay } from '../../../web/shared/format.js'
import { tr, useLang } from '../lib/i18n.js'
import { C } from '../lib/theme.js'
import { ALL_DAY, clock, dateText, DAYS, HALF_HOURS, hoursText, wholeDay } from '../lib/times.js'
import { MONTHS } from '../lib/birth.js'
import { Btn, Card, Chip, Err, Icon, Row, Sheet, T, Select, Tick } from './index.jsx'

const Hours = ({ x, onChange }) => (
  <Row style={{ alignItems: 'flex-start' }}>
    <Select style={{ flex: 1 }} label="From" value={x.start} onChange={(start) => onChange({ start })} options={HALF_HOURS.slice(0, 48).map((t) => [t, clock(t)])} />
    <Select style={{ flex: 1 }} label="Until" value={x.end} onChange={(end) => onChange({ end })} options={HALF_HOURS.slice(1).map((t) => [t, clock(t)])} />
  </Row>
)

export function Times({ value: v, onChange, error }) {
  const [adding, setAdding] = useState(null)   // 'off' or 'extra'
  const set = (patch) => onChange({ ...v, ...patch })
  const day = (i, patch) => set({ week: v.week.map((x, k) => (k === i ? { ...x, ...patch } : x)) })
  const first = v.week.find((x) => x.on) || v.week[0]
  const shown = v.dates.map((d, i) => [d, i]).filter(([d]) => !v.any || !d.available)
  const isOff = (d) => v.dates.some((x) => !x.available && wholeDay(x) && x.first <= d && d <= x.last)
  const add = (d) => set({ dates: [...v.dates, d].sort((a, b) => (a.first < b.first ? -1 : 1)) })
  return (
    <>
      <Card>
        <T small muted>We only ask you for jobs at these times. You can change them any day.</T>
        <Tick round on={v.any} onPress={() => set({ any: true })}>Any day, any time</Tick>
        <Tick round on={!v.any} onPress={() => set({ any: false })}>Only on some days or hours</Tick>
        {!v.any && <View style={{ gap: 14 }}>
          <Row style={{ flexWrap: 'wrap', gap: 8 }}>{DAYS.map((d, i) => <Chip key={d} on={v.week[i].on} onPress={() => day(i, { on: !v.week[i].on })}>{d}</Chip>)}</Row>
          {!v.differ && <Hours x={first} onChange={(p) => set({ week: v.week.map((x) => ({ ...x, ...p })) })} />}
          {v.differ && v.week.map((x, i) => x.on && <View key={DAYS[i]} style={{ gap: 4 }}><T bold color={C.brand}>{DAYS[i]}</T><Hours x={x} onChange={(p) => day(i, p)} /></View>)}
          <Tick on={v.differ} onPress={() => set(v.differ ? { differ: false, week: v.week.map((x) => ({ ...x, start: first.start, end: first.end })) } : { differ: true })}>Different hours on some days</Tick>
        </View>}
        <Err>{error}</Err>
      </Card>
      <Card>
        <T bold style={{ fontSize: 18 }}>When are you not free?</T>
        <T small muted>A holiday, an exam or a function at home: tell us the dates.</T>
        {shown.map(([d, i]) => (
          <Row key={i}><Icon name={d.available ? 'calendar-check' : 'calendar-remove'} color={d.available ? C.ok : C.bad} />
            <View style={{ flex: 1 }}><T>{dateText(d)}</T>{!wholeDay(d) && <T small muted>{hoursText(d)}</T>}</View>
            <Pressable hitSlop={12} accessibilityRole="button" accessibilityLabel={tr('Remove')} onPress={() => set({ dates: v.dates.filter((_, k) => k !== i) })}><Icon name="close-circle-outline" color={C.muted} size={26} /></Pressable></Row>
        ))}
        <Row style={{ flexWrap: 'wrap', gap: 8 }}>
          {!isOff(indiaDay(0)) && <Chip onPress={() => add({ first: indiaDay(0), last: indiaDay(0), ...ALL_DAY, available: false })}>+ Not free today</Chip>}
          {!isOff(indiaDay(1)) && <Chip onPress={() => add({ first: indiaDay(1), last: indiaDay(1), ...ALL_DAY, available: false })}>+ Not free tomorrow</Chip>}
          <Chip onPress={() => setAdding('off')}>+ Choose dates</Chip>
          {!v.any && <Chip onPress={() => setAdding('extra')}>+ Extra day I can work</Chip>}
        </Row>
      </Card>
      {adding && <AddDates extra={adding === 'extra'} start={first} onClose={() => setAdding(null)} onAdd={(d) => { add(d); setAdding(null) }} />}
    </>
  )
}

function AddDates({ extra, start, onClose, onAdd }) {
  const [v, setV] = useState({ first: '', last: '', whole: !extra, start: start.start, end: start.end })
  const [bad, setBad] = useState(null)
  const set = (p) => { setBad(null); setV({ ...v, ...p }) }
  const pick = (d) => set(v.first && !v.last && d > v.first ? { last: d } : { first: d, last: '' })   // first tap: the day; a later second tap: until then
  const done = () => {
    if (!v.first) return setBad('Choose a date.')
    if (!v.whole && v.end <= v.start) return setBad('Choose a time after the start time.')
    return onAdd({ first: v.first, last: v.last || v.first, available: extra, ...(v.whole ? ALL_DAY : { start: v.start, end: v.end }) })
  }
  return (
    <Sheet open onClose={onClose} title={extra ? 'Extra day I can work' : 'I am not free'}>
      <T small muted>Tap a day. For more days, tap the last day too.</T>
      <Month from={v.first} to={v.last || v.first} onPick={pick} />
      <Tick on={v.whole} onPress={() => set({ whole: !v.whole })}>The whole day</Tick>
      {!v.whole && <Hours x={v} onChange={set} />}
      <Err>{bad}</Err>
      <Btn onPress={done}>Add</Btn>
    </Sheet>
  )
}

const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
function Month({ from, to, onPick }) {
  useLang()
  const today = indiaDay(0), last = indiaDay(365)
  const [at, setAt] = useState([+today.slice(0, 4), +today.slice(5, 7) - 1])
  const [y, m] = at
  const move = (n) => setAt([new Date(Date.UTC(y, m + n, 1)).getUTCFullYear(), new Date(Date.UTC(y, m + n, 1)).getUTCMonth()])
  const blank = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7, days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  const cells = [...Array(blank).fill(null), ...Array.from({ length: days }, (_, i) => iso(y, m, i + 1))]
  while (cells.length % 7) cells.push(null)
  const arrow = (n, ok) => <Pressable hitSlop={10} disabled={!ok} accessibilityRole="button" accessibilityLabel={tr(n < 0 ? 'Month before' : 'Next month')} onPress={() => move(n)}><Icon name={n < 0 ? 'chevron-left' : 'chevron-right'} size={32} color={ok ? C.brand : C.line} /></Pressable>
  return (
    <View>
      <Row style={{ justifyContent: 'space-between' }}>{arrow(-1, iso(y, m, 1) > today)}<T bold raw>{tr(MONTHS[m])} {y}</T>{arrow(1, iso(y, m, days) < last)}</Row>
      <View style={s.week}>{DAYS.map((d) => <T key={d} small muted center style={s.cell}>{d}</T>)}</View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={s.week}>{cells.slice(w * 7, w * 7 + 7).map((d, i) => {
          const no = !d || d < today || d > last, on = d && from && d >= from && d <= to
          return <Pressable key={i} disabled={no} accessibilityRole="button" accessibilityLabel={d || undefined} accessibilityState={{ selected: !!on }} onPress={() => onPick(d)} style={[s.cell, s.day, on && { backgroundColor: C.brand }]}><T raw bold={on} color={on ? '#fff' : no ? '#b8c2d6' : undefined}>{d ? +d.slice(8) : ''}</T></Pressable>
        })}</View>
      ))}
    </View>
  )
}
const s = StyleSheet.create({ week: { flexDirection: 'row' }, cell: { flex: 1, textAlign: 'center' }, day: { height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 } })
