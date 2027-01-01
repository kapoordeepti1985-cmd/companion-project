import { useState } from 'react'
import { birthWrong, MONTHS } from '../lib/birth.js'
import { C } from '../lib/theme.js'
import { Field, Row, Select, T } from './index.jsx'

const two = (n) => String(n).padStart(2, '0')
// Day, month and a typed year. onChange gets [YYYY-MM-DD or '', what is wrong or null].
export function Birth({ onChange, tried }) {
  const [v, setV] = useState({ d: '', m: '', y: '' })
  const set = (patch) => { const n = { ...v, ...patch }; setV(n); const bad = birthWrong(n); onChange([bad ? '' : `${n.y}-${n.m}-${n.d}`, bad]) }
  const bad = tried && birthWrong(v)
  return (
    <>
      <T bold small>Date of birth</T>
      <Row style={{ marginTop: -6, gap: 8 }}>
        <Select style={{ flex: 1 }} placeholder="Day" value={v.d} onChange={(d) => set({ d })} options={Array.from({ length: 31 }, (_, i) => [two(i + 1), String(i + 1)])} />
        <Select style={{ flex: 1.5 }} placeholder="Month" value={v.m} onChange={(m) => set({ m })} options={MONTHS.map((name, i) => [two(i + 1), name])} />
        <Field style={{ flex: 1.1 }} placeholder="Year" keyboardType="number-pad" maxLength={4} value={v.y} onChangeText={(y) => set({ y: y.replace(/\D/g, '') })} />
      </Row>
      {!!bad && <T small color={C.bad} style={{ marginTop: -6 }}>{bad}</T>}
    </>
  )
}
export const GENDERS = [['woman', 'Woman'], ['man', 'Man'], ['non-binary', 'Non-binary'], ['other', 'Other']]
