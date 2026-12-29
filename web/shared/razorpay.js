// Opens Razorpay Checkout. Resolves with Razorpay's payment ids and signature, or rejects if closed.
import { inApp } from './native.js'

let loading = null

function loadScript() {
  if (window.Razorpay) return Promise.resolve()
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = 'https://checkout.razorpay.com/v1/checkout.js'
      s.onload = resolve
      s.onerror = () => { loading = null; reject(new Error('Could not load Razorpay. Check your internet connection.')) }
      document.body.appendChild(s)
    })
  }
  return loading
}

export async function payWithRazorpay({ key, order_id, amount, currency = 'INR', name, description, prefill, color }) {
  await loadScript()
  return new Promise((resolve, reject) => {
    const rz = new window.Razorpay({
      key, order_id, amount, currency, name, description, prefill,
      ...(inApp() ? { webview_intent: true } : {}),   // in the app: UPI opens the person's own UPI app
      theme: { color: color || '#d63aa0' },
      handler: (res) => resolve(res),
      modal: { ondismiss: () => reject(new Error('Payment was cancelled')) },
    })
    rz.on('payment.failed', (r) => reject(new Error(r?.error?.description || 'Payment failed')))
    rz.open()
  })
}
