import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createServer } from 'node:net'
import { once } from 'node:events'

export async function gateway(home, port, cmd) {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const tlsPort = probe.address().port
  await new Promise((r) => probe.close(r))
  const cert = process.env.NODE_EXTRA_CA_CERTS
  const config = readFileSync(join(dirname(cmd), 'patrol-nginx.conf'), 'utf8')
    .replaceAll('patrol.example.com', '127.0.0.1')
    .replace('listen 443 ssl', 'listen 127.0.0.1:' + tlsPort + ' ssl')
    .replace('127.0.0.1:47830', '127.0.0.1:' + port)
    .replace('/etc/nginx/ssl/patrol.fullchain.pem', cert)
    .replace('/etc/nginx/ssl/patrol.key', join(dirname(cert), 'key.pem'))
  mkdirSync(join(home, 'logs'))
  writeFileSync(
    join(home, 'test.conf'),
    'pid logs/test.pid; error_log logs/error.log; events {} http { access_log off;\n' + config + '\n}',
  )
  const run = (...args) =>
    execFileSync(process.env.PATROL_SMOKE_NGINX, ['-p', home + '/', '-c', 'test.conf', ...args], {
      stdio: 'inherit',
    })
  run('-t')
  run()
  const url = 'https://127.0.0.1:' + tlsPort
  return {
    url,
    stop: () => run('-s', 'quit'),
    async check() {
      assert.equal((await fetch(url + '/healthz')).status, 200)
      assert.equal((await fetch(url + '/v1/stage')).status, 404)
      assert.equal((await fetch('http://127.0.0.1:' + port + '/healthz')).status, 409)
      const headers = { origin: 'https://wrong.invalid', 'content-type': 'application/json' }
      const req = { method: 'POST', headers, body: '{}' }
      assert.equal((await fetch(url + '/mcp', req)).status, 403)
      assert.equal((await (await fetch(url + '/identity/login', req)).json()).error, 'forbidden')
      console.log('PASS · Nginx TLS、拒绝直连、管理接口隔离、拒绝错误 Origin')
    },
  }
}
