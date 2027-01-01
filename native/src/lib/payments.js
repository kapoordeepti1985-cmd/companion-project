// Every payment of a customer, newest first, counted as on the website (web/companion/src/helpers/Account.jsx).
import { helperNames, LIVE } from './words.js'

const SAYS = { paid: 'Paid', refunded: 'Returned', failed: 'Failed', pending: 'On its way', created: 'On its way' }
export function paymentsOf(tasks, items) {
  const out = [], add = (x) => { out[out.length] = x }
  for (const t of tasks) {
    const row = { key: t.task_id, to: `/booking/${t.task_id}`, title: t.service_name, amount: t.amount_paise }, who = helperNames(t), live = LIVE.includes(t.status)
    if (t.pay_mode === 'direct') {
      if (t.status === 'completed') add({ ...row, at: t.completed_at || t.updated_at, how: who && `Paid directly to ${who}`, status: 'Completed', tone: 'ok', spent: t.amount_paise })
      else if (t.status === 'done') add({ ...row, at: t.done_at || t.updated_at, how: who && `Pay ${who} by UPI or cash`, status: 'To pay', tone: 'sun', spent: 0 })
      continue
    }
    add({ ...row, at: t.created_at, how: 'Paid online when booking', status: live ? 'Held until the job is done' : 'Paid', tone: live ? 'sun' : 'ok', spent: t.amount_paise })
    if (t.refund_paise > 0) add({ ...row, key: `${t.task_id}-back`, amount: t.refund_paise, back: true, at: t.settled_at || t.updated_at, how: 'To your wallet', status: t.settled_at ? 'Returned' : 'On its way', tone: t.settled_at ? 'ok' : 'sun', spent: -t.refund_paise })
  }
  items.forEach((i, n) => {
    const wallet = i.kind === 'recharge', back = i.kind === 'refund'
    add({ key: `h${n}`, title: wallet ? 'Money added to your wallet' : i.title, amount: i.amount_paise, back: back || wallet, at: i.at, how: '', ref: i.reference, status: SAYS[i.status] || i.status, tone: i.status === 'failed' ? 'bad' : 'ok',
      spent: wallet ? 0 : back ? (i.status === 'refunded' ? -i.amount_paise : 0) : i.status === 'paid' ? i.amount_paise : 0 })
  })
  return out.sort((a, b) => new Date(b.at) - new Date(a.at))
}
