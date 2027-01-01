// native/test/server.mjs behind a small gate that can spoil the answer to /auth/refresh.
// /__gate?do=ok|lose|busy sets it; /__gate alone tells how many renewals were answered.
import { createServer, request } from 'node:http'
import { connect } from 'node:net'
let mode = 'ok', asked = 0, log = []
createServer((req, res) => {
  if (req.url.startsWith('/__gate')) {
    const m = new URL(req.url, 'http://x').searchParams.get('do'); if (m) { mode = m; asked = 0; log = [] }
    return res.end(JSON.stringify({ mode, asked, log }))
  }
  const renew = req.url.startsWith('/auth/refresh')
  if (renew && mode === 'busy') { asked++; res.statusCode = 503; return res.end('{"detail":"busy"}') }
  const up = request({ host: '127.0.0.1', port: 8091, path: req.url, method: req.method, headers: req.headers }, (r) => {
    if (req.url.startsWith('/auth/')) log.push(`${req.url} ${r.statusCode}`)
    if (renew && mode === 'lose') { asked++; r.resume(); req.socket.destroy(); return }
    res.writeHead(r.statusCode, r.headers); r.pipe(res)
    if (renew) res.on('finish', () => { asked++ })
  })
  up.on('error', () => { res.statusCode = 502; res.end('{}') })
  req.pipe(up)
}).on('upgrade', (req, sock) => {
  const up = connect(8091, '127.0.0.1', () => { up.write(`GET ${req.url} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`); up.pipe(sock); sock.pipe(up) })
  up.on('error', () => sock.destroy()); sock.on('error', () => up.destroy())
}).listen(8090, '0.0.0.0')
