import { useEffect, useState } from 'react'
import { Keyboard } from 'react-native'
import { post } from '../lib/api.js'
import { C } from '../lib/theme.js'
import { Field, T } from './index.jsx'

// Six digits; the server says which district that is. onPlace gets {pincode, district, state}, or null while it isn't right.
// The sixth digit closes the keyboard, so that the area below the field can be seen.
export function Pincode({ value, onChange, onPlace, error, label = 'Pincode', hint }) {
  const [look, setLook] = useState({})
  useEffect(() => {
    if (!/^[1-9]\d{5}$/.test(value)) { setLook({ bad: value.length === 6 }); onPlace?.(null); return undefined }
    let live = true
    setLook({ busy: true })
    post('/site/pincode', { pincode: value }).then((place) => { if (live) { setLook(place ? { place } : { bad: true }); onPlace?.(place || null) } },
      (e) => { if (live) { setLook(e.offline ? { off: e.message } : { bad: true }); onPlace?.(null) } })
    return () => { live = false }
  }, [value])   // eslint-disable-line react-hooks/exhaustive-deps
  const { place } = look
  return <Field label={label} hint={hint} value={value} keyboardType="number-pad" maxLength={6} placeholder="6 digits" onChangeText={(t) => { const d = t.replace(/\D/g, ''); if (d.length === 6) Keyboard.dismiss(); onChange(d) }} error={look.off || (look.bad ? "We couldn't find this pincode. Check the 6 digits." : error)}
    note={look.busy ? <T small muted>Finding your area…</T> : place ? <T small bold color={C.ok} raw>{`📍 ${place.district}, ${place.state}`}</T> : null} />
}
