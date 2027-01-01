// A form that says what is wrong. The browser's own check is a small bubble that is easy to miss (and isn't in Hindi), and
// a grey button says nothing at all. Here the button always works: what is missing or wrong is written in red under each
// field, the page moves to the first one, and the text goes away as soon as it is right.
// Fields inside an element with data-errors show their message at the end of that element.
//   <CheckedForm onSubmit={save} check={() => [!photo && ['[data-check=photo]', 'Add a photo.']]}>
// `required`, `pattern`, `min`, type="email"… on the fields count by themselves. `check` adds what they can't say: a list of
// [selector inside the form, message]; false entries are left out. data-msg on a field replaces our message for it.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { phoneOk } from './format.js'

function wrong(el) {
  const v = el.validity
  const own = el.dataset.msg
  if (!v || !el.willValidate) return null
  if (el.type === 'tel' && 'mobile' in el.dataset && el.value.trim() && !phoneOk(el.value)) return "Enter a 10-digit mobile number, or a number with its country code (like +1…) if it's outside India"
  if (v.valid && !(el.required && el.type !== 'checkbox' && el.type !== 'radio' && !el.value.trim())) return null
  if (own) return own
  if (v.badInput) return 'Enter a number.'
  if (v.rangeUnderflow || v.rangeOverflow) return el.min && el.max ? `Enter a number between ${el.min} and ${el.max}.` : 'This number is too low or too high.'
  if (v.stepMismatch) return 'Enter a whole number.'
  if (el.type === 'email') return 'Enter a full email address, like name@example.com.'
  if (el.type === 'tel') return 'Enter your mobile number.'
  if (v.tooShort) return `Write at least ${el.minLength} characters.`
  if (el.tagName === 'SELECT') return 'Please choose one.'
  if (v.patternMismatch) return el.title || 'Please check this.'
  return 'Please fill this in.'
}

export function CheckedForm({ check, onSubmit, summary = true, children, ...props }) {
  const form = useRef(null)
  const [bad, setBad] = useState([])   // [{ el, box, text }]
  const find = () => {
    const out = [...form.current.elements].map((el) => ({ el, box: el.closest('[data-errors]') || el.closest('label') || el.parentElement, text: wrong(el) })).filter((x) => x.text)
    for (const [where, text] of (check?.() || []).filter(Boolean)) {
      const el = form.current.querySelector(where)
      if (el && !out.some((x) => x.el === el)) out.push({ el, box: el.matches('input, select, textarea') ? el.closest('label') || el.parentElement : el, text })
    }
    return out.sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
  }
  const again = () => setBad((old) => {   // only what was marked before: nobody is told about a field they haven't reached
    if (!old.length || !form.current) return old
    const now = find()
    const next = old.map((o) => now.find((n) => n.el === o.el)).filter(Boolean)
    return next.length === old.length && next.every((n, i) => n.text === old[i].text) ? old : next
  })
  useEffect(again)   // after every change of the page around it
  useEffect(() => {
    bad.forEach(({ el }) => el.setAttribute('aria-invalid', 'true'))
    return () => bad.forEach(({ el }) => el.removeAttribute('aria-invalid'))
  }, [bad])
  const submit = (e) => {
    e.preventDefault()
    const now = find()
    setBad(now)
    if (!now.length) { onSubmit(e); return }
    const { el } = now[0]
    const closed = el.closest('details:not([open])')
    if (closed) closed.open = true
    requestAnimationFrame(() => {
      el.focus?.({ preventScroll: true })
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    })
  }
  return (
    <form {...props} ref={form} noValidate onSubmit={submit} onInput={() => setTimeout(again)}>
      {children}
      {summary && bad.length > 0 && <p className="err" role="alert">Please correct what is marked in red above.</p>}
      {bad.map(({ box, text }, i) => createPortal(<span className="field-err" role={i ? undefined : 'alert'} onClick={(e) => e.preventDefault()}>{text}</span>, box, `e${i}`))}
    </form>
  )
}
