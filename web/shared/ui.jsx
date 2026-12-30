import { useCallback, useEffect, useState } from 'react'

// Load data on mount (and when deps change); returns [data, error, reload, setData].
export function useLoad(fn, deps = []) {
  const [data, setData] = useState(undefined)
  const [error, setError] = useState(null)
  const reload = useCallback(() => {
    setError(null)
    return Promise.resolve(fn()).then(setData).catch((e) => setError(e.message))
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { reload() }, [reload])
  return [data, error, reload, setData]
}

// The button that was just pressed (or that Enter in a field stands for), only while the page handles that press.
let pressed = null
if (typeof document !== 'undefined') {
  const hold = (b) => { if (b) { pressed = b; setTimeout(() => { if (pressed === b) pressed = null }) } }
  document.addEventListener('click', (e) => hold(e.target.closest?.('button')), true)
  document.addEventListener('submit', (e) => hold(e.submitter), true)
}
const SHOWN = 400   // ms: a fast answer still shows that the press was seen

// A loading circle in the button (ui.css) from now until the returned function is called.
function loading(button) {
  if (!button) return () => {}
  const mine = String(Math.random()), from = Date.now()
  button.dataset.loading = mine
  button.setAttribute('aria-busy', 'true')
  return () => setTimeout(() => {
    if (button.dataset.loading !== mine) return   // pressed again since
    delete button.dataset.loading
    button.removeAttribute('aria-busy')
  }, Math.max(0, SHOWN - (Date.now() - from)))
}

// Wrap an action: the button that started it shows a loading circle, and errors are shown.
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const run = useCallback(async (fn) => {
    const stop = loading(pressed)
    setBusy(true); setError(null)
    try { return await fn() } catch (e) { setError(e.message); return undefined } finally { setBusy(false); stop() }
  }, [])
  return { busy, error, run, setError }
}

export function Err({ children }) { return children ? <p className="err" role="alert">{children}</p> : null }
export function Loading({ what = 'Loading' }) { return <p className="muted">{what}…</p> }

export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h3>{title}</h3>{onClose && <button className="ghost" onClick={onClose} aria-label="Close">✕</button>}</div>
        {children}
      </div>
    </div>
  )
}

export function Avatar({ src, name, size = 48 }) {
  return src
    ? <img className="avatar" src={src} alt={name} style={{ width: size, height: size }} />
    : <div className="avatar ph" style={{ width: size, height: size }}>{(name || '?').slice(0, 1).toUpperCase()}</div>
}

export function Chips({ options, value, onChange, max }) {
  const set = new Set(value || [])
  return (
    <div className="chips">
      {options.map((o) => (
        <button type="button" key={o.slug} className={set.has(o.slug) ? 'chip on' : 'chip'}
          onClick={() => {
            const n = new Set(set)
            if (n.has(o.slug)) n.delete(o.slug); else if (!max || n.size < max) n.add(o.slug)
            onChange([...n])
          }}>{o.name}</button>
      ))}
    </div>
  )
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs">
      {tabs.map(([k, label]) => <button key={k} className={value === k ? 'tab on' : 'tab'} onClick={() => onChange(k)}>{label}</button>)}
    </div>
  )
}
