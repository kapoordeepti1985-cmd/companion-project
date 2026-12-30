import { useEffect, useState } from 'react'

// Indian pincode input. When 6 digits are typed it looks up the state and district
// (from the server's copy of the India Post directory) and passes them to onFound.
export async function lookupPincode(pin) {
  const r = await fetch('/site/pincode', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' }, body: JSON.stringify({ pincode: pin }) })
  if (!r.ok) return null
  return r.json()
}

export function PincodeInput({ value, onChange, onFound, label = 'Pincode', name, required = false }) {
  const [state, setState] = useState({ status: 'idle', place: null })
  useEffect(() => {
    const pin = (value || '').trim()
    if (!/^[1-9]\d{5}$/.test(pin)) { setState({ status: pin.length >= 6 ? 'bad' : 'idle', place: null }); return }
    let live = true
    setState((s) => ({ ...s, status: 'looking' }))
    lookupPincode(pin).then((place) => {
      if (!live) return
      setState({ status: place ? 'ok' : 'bad', place })
      if (place) onFound?.(place)
    }).catch(() => live && setState({ status: 'idle', place: null }))
    return () => { live = false }
  }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label>{label}
      <input name={name} data-pin={state.status} data-msg="Enter the 6 digits of the pincode." inputMode="numeric" maxLength={6} pattern="[1-9][0-9]{5}" required={required} value={value || ''}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6 digits" />
      {state.status === 'looking' && <span className="small muted">Finding your area…</span>}
      {state.status === 'ok' && <span className="small ok">📍 {state.place.district}, {state.place.state}</span>}
      {state.status === 'bad' && <span className="small warn">We couldn't find this pincode. Check the 6 digits.</span>}
    </label>
  )
}

// Pincode plus State and District boxes that fill themselves in.
// onChange gets only the changed fields; merge them with a functional update.
export function PincodeFields({ value, onChange, required = false }) {
  const v = value || {}
  return (
    <div className="pin-grid">
      <PincodeInput value={v.pincode} required={required}
        onChange={(pincode) => onChange({ pincode, ...(pincode.length < 6 ? { state: '', district: '' } : {}) })}
        onFound={(p) => onChange({ pincode: p.pincode, state: p.state, district: p.district })} />
      <label>State<input value={v.state || ''} readOnly tabIndex={-1} placeholder="Auto-filled" /></label>
      <label>District / city<input value={v.district || ''} readOnly tabIndex={-1} placeholder="Auto-filled" /></label>
    </div>
  )
}
