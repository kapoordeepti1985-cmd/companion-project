// The website's services behind one address, as on the live server, plus the app's web copy (dist/) for a quick look.
// node test/server.mjs [port]. For tries on a developer's computer and in GitHub's test only.
import { createServer, request } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { extname, join } from 'node:path'
import { proxy } from '../../web/proxy.js'

const port = Number(process.argv[2] || 8090)
const dist = join(new URL('.', import.meta.url).pathname, '../dist')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp' }
const routes = Object.entries(proxy).map(([k, v]) => [new RegExp(k), new URL(v.target)])

let busy = false   // /__busy/on: renewing a sign-in fails, as on a busy day; /__busy/off: it works again
const app = createServer((req, res) => {
  if (req.url.startsWith('/__busy/')) { busy = req.url.endsWith('/on'); return res.end() }
  if (busy && req.url === '/auth/refresh') { res.statusCode = 503; return res.end('{"detail":"busy"}') }
  const to = (req.headers['x-requested-with'] || /^\/(media|tasks\/[^/]+\/photos)\//.test(req.url)) && routes.find(([re]) => re.test(req.url))?.[1]
  if (to) {
    const up = request({ host: to.hostname, port: to.port, path: req.url, method: req.method, headers: { ...req.headers, host: to.host } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res) })
    up.on('error', () => { res.statusCode = 502; res.end('{"detail":"away"}') })
    return req.pipe(up)
  }
  const path = decodeURIComponent(req.url.split('?')[0]), file = join(dist, path)
  const f = extname(path) && existsSync(file) ? file : join(dist, 'index.html')
  res.setHeader('Content-Type', TYPES[extname(f)] || 'application/octet-stream')
  return res.end(existsSync(f) ? readFileSync(f) : '')
})
app.on('upgrade', (req, sock) => {   // the live connection
  const to = routes.find(([re]) => re.test(req.url))?.[1]
  if (!to) { sock.destroy(); return }
  const up = connect(to.port, to.hostname, () => { up.write(`GET ${req.url} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`); up.pipe(sock); sock.pipe(up) })
  up.on('error', () => sock.destroy()); sock.on('error', () => up.destroy())
})
app.listen(port, '0.0.0.0', () => console.log(`http://localhost:${port}`))
