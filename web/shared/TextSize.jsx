// "A+" button: larger text on the whole website, remembered on this device.
import { useState } from 'react'

const KEY = 'large-text'
const read = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }
const apply = (on) => { document.documentElement.style.fontSize = on ? '125%' : '' }
if (typeof document !== 'undefined') apply(read())

export default function TextSize() {
  const [on, setOn] = useState(read)
  const flip = () => { const next = !on; setOn(next); apply(next); try { localStorage.setItem(KEY, next ? '1' : '0') } catch { /* private mode */ } }
  return <button type="button" className="ghost small text-size" aria-pressed={on} aria-label={on ? 'Normal text size' : 'Larger text'} title={on ? 'Normal text size' : 'Larger text'} onClick={flip}>{on ? 'A−' : 'A+'}</button>
}
