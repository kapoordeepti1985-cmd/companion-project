// "Get a quote" (business staff) and "Request a call-back" (parent care) forms.
// Both go to Admin → Support → Messages, with the phone number to call back.
import { useState } from 'react'
import { post } from '@shared/api.js'
import { CheckedForm } from '@shared/form.jsx'
import { Err, useAction } from '@shared/ui.jsx'

const QUOTE_FIELDS = [
  ['company', 'Company name', 'text', true],
  ['city', 'City and area', 'text', true],
  ['roles', 'Who do you need? (promoters, ushers, packers…)', 'text', true],
  ['people', 'How many people?', 'number', true],
  ['when', 'Dates and hours', 'text', true],
]
const CALLBACK_FIELDS = [
  ['parents_city', 'Where do your parents live?', 'text', true],
  ['you_live', 'Where do you live? (city or country)', 'text', false],
  ['best_time', 'Best time to call you (IST)', 'text', false],
]

export default function LeadForm({ kind, plans = [], plan = '', onPlan, title, submitLabel }) {
  const fields = kind === 'quote' ? QUOTE_FIELDS : CALLBACK_FIELDS
  const [f, setF] = useState({ name: '', email: '', phone: '', note: '', website: '' })
  const [sent, setSent] = useState(false)
  const act = useAction()
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = (e) => {
    e.preventDefault()
    const lines = [
      ...(kind === 'callback' && plan ? [`Plan: ${plan}`] : []),
      ...fields.filter(([k]) => f[k]).map(([k, label]) => `${label.replace(/\?.*$/, '').replace(/ \(.*\)$/, '')}: ${f[k]}`),
      ...(f.note ? ['', f.note] : []),
    ]
    act.run(async () => {
      await post('/site/contact', { app: 'companion', topic: kind, name: f.name, email: f.email, phone: f.phone, website: f.website,
        message: lines.join('\n').padEnd(10, ' ') })
      setSent(true)
    })
  }
  if (sent) {
    return (
      <div className="lp-feat lp-prose" id="lead-form">
        <h3 className="lp-h3">Thank you, {f.name.split(' ')[0]}.</h3>
        <p>{kind === 'quote'
          ? 'We will call you on ' + f.phone + ' with a price, usually within one working day.'
          : 'We will call you on ' + f.phone + ' as soon as we can.'}</p>
      </div>
    )
  }
  return (
    <CheckedForm className="lp-form lp-feat" id="lead-form" onSubmit={submit}>
      {title && <h3 className="lp-h3" style={{ marginTop: 0 }}>{title}</h3>}
      {kind === 'callback' && plans.length > 0 && (
        <label>What are you looking for?
          <select value={plan} onChange={(e) => onPlan?.(e.target.value)}>
            <option value="">Not sure yet</option>
            {plans.map((p) => <option key={p.name}>{p.name}</option>)}
          </select>
        </label>
      )}
      <label>Your name<input required maxLength={80} value={f.name} onChange={set('name')} /></label>
      <div className="hm-two">
        <label>Phone (with country code if outside India)<input required type="tel" maxLength={20} value={f.phone} onChange={set('phone')} placeholder="+91 98765 43210" /></label>
        <label>Email<input required type="email" maxLength={200} value={f.email} onChange={set('email')} /></label>
      </div>
      <div className="hm-two">
        {fields.map(([k, label, type, req]) => (
          <label key={k}>{label}<input required={req} type={type} min={type === 'number' ? 1 : undefined} max={type === 'number' ? 5000 : undefined} maxLength={120} value={f[k] || ''} onChange={set(k)} /></label>
        ))}
      </div>
      <label>{kind === 'quote' ? 'Anything else? (dress code, language, training)' : 'Tell us a little about your parents (optional)'}
        <textarea rows={3} maxLength={1500} value={f.note} onChange={set('note')} />
      </label>
      <input className="lp-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={set('website')} />
      <button className="lp-btn" disabled={act.busy}>{act.busy ? 'Sending…' : submitLabel || 'Send'}</button>
      <Err>{act.error}</Err>
    </CheckedForm>
  )
}
