// Which microservice answers which path. Used by both Vite dev servers.
// deploy/nginx.conf has the same map for production.
const host = process.env.API_HOST || '127.0.0.1'
const svc = (port, extra = {}) => ({ target: `http://${host}:${port}`, changeOrigin: true, xfwd: true, ...extra })   // xfwd: the services see the address (Admin → Websites)

export const proxy = {
  '^/auth/': svc(8001),
  '^/(activities|cities|profiles|media|verification|safety)(/|$|\\?)': svc(8002),
  '^/admin/users': svc(8001),
  '^/admin/deletion-requests': svc(8001),
  '^/client-errors': svc(8008),
  '^/admin/(verifications|photos)': svc(8002),
  '^/admin/(reports|contact|site-settings|audit|profile-clicks|site-visits|growth|features|sites|errors)': svc(8008),
  '^/service-status': svc(8008),
  '^/site/': svc(8002),
  '^/(discovery|swipes|likes|matches)(/|$|\\?)': svc(8003),
  '^/(conversations|notifications|config|chat)(/|$|\\?)': svc(8004),
  '^/ws': svc(8004, { ws: true }),
  '^/(companions|services|bookings|favorites|tasks|helpers|service-catalogue|service-area)(/|$|\\?)': svc(8005),
  '^/admin/(companions|service-approvals|disputes|bookings|tasks|task-settings|helpers|service-catalogue|service-area)': svc(8005),
  '^/payments/': svc(8006),
  '^/admin/(payments|payouts|refunds|plans|payment-settings|membership-orders|members|wallets)': svc(8006),
  '^/membership-plans': svc(8006),
  '^/memberships/': svc(8006),
  '^/wallet/': svc(8006),
  '^/ai/': svc(8007),
  '^/admin/ai/': svc(8007),
}
