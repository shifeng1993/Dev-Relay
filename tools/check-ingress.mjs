import assert from 'node:assert/strict'
import { deployment, ingress } from '../pilot/live/ingress.mjs'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'

const bind = (args, prev) => deployment(new Map(Object.entries(args)), prev, ['10.1.1.1'])
const http = bind({})
assert.equal(http.url, 'http://10.1.1.1:47830')
const local = bind({ '--public-url': 'https://PATROL.test:443/' }, http)
assert.equal(local.url, 'http://127.0.0.1:47830')
assert.equal(local.publicUrl, 'https://patrol.test')
assert.deepEqual(bind({}, local), local)
assert.deepEqual(bind({ '--direct': true }, local), http)
for (const url of [
  'http://patrol.test',
  'https://host/a',
  'https://user@host',
  'https://host#x',
  'https://host:0',
  'https://host?x',
]) {
  assert.throws(() => bind({ '--public-url': url }), /invalid_public_url/)
}
assert.throws(() => bind({ '--public-url': 'https://ok.test', '--direct': true }), /invalid_deploy/)
assert.throws(() => bind({ '--gateway-ip': '8.8.8.8' }, local), /invalid_gateway_ip/)
const remote = bind({ '--public-url': 'https://portal.test:8443', '--gateway-ip': '10.1.1.2' }, http)
const edge = ingress(remote)
const check = (peer, host, proto) =>
  edge.accepts({
    socket: { remoteAddress: peer },
    headers: { host, 'x-forwarded-proto': proto, 'x-forwarded-for': '10.1.1.2' },
  })
assert(check('10.1.1.2', 'portal.test:8443', 'https'))
assert(!check('10.1.1.3', 'portal.test:8443', 'https'))
assert(!check('10.1.1.2', 'portal.test:8443', 'http'))
assert(!check('10.1.1.2', 'portal.test', 'https'))
console.log('PASS · 地址校验、同机回环、独立网关来源限制和非标准端口')
const {
  PATROL_SMOKE_DIRECTORY: path,
  PATROL_SMOKE_STAFF: staff,
  PATROL_SMOKE_PASSWORD: password,
} = process.env
if (!path) process.exit(0)
assert(staff && password && new URL(JSON.parse(readFileSync(path, 'utf8')).url).hostname === '127.0.0.1')
const probe = createServer()
probe.listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = probe.address().port
await new Promise((done) => probe.close(done))
const home = mkdtempSync(join(tmpdir(), 'ingress-'))
const env = { ...process.env, PATROL21_HOME: home }
delete env.PATROL_SMOKE_PASSWORD
const cmd = fileURLToPath(new URL('../run.mjs', import.meta.url))
const cli = (...args) =>
  JSON.parse(execFileSync(process.execPath, [cmd, ...args], { env, cwd: home, encoding: 'utf8' }))
const url = 'http://127.0.0.1:' + port
const stop = async () => {
  cli('down')
  await wait(600)
}
const post = (op, data, cookie = '') =>
  fetch(url + '/identity/' + op, {
    method: 'POST',
    headers: { origin: url, cookie, 'content-type': 'application/json' },
    body: JSON.stringify(data),
  })
try {
  cli('init', '127.0.0.1', String(port))
  const ready = cli(
    'deploy',
    '--directory',
    resolve(path),
    '--admin',
    staff,
    '--solo',
    staff,
    '--direct',
    '--ip',
    '127.0.0.1',
  )
  assert.equal(ready.mcp, url + '/mcp')
  const login = await post('login', { staff, password })
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const key = (await (await post('key_issue', {}, cookie)).json()).key
  assert(key?.length === 43)
  const verify = async () =>
    assert.equal(
      (
        await fetch(url + '/mcp', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', method: 'initialize', id: 1 }),
        })
      ).status,
      200,
    )
  await verify()
  await stop()
  assert.equal(cli('deploy', '--public-url', 'https://patrol.test').web, 'https://patrol.test/')
  await stop()
  assert.equal(cli('deploy').mcp, 'https://patrol.test/mcp')
  await stop()
  assert.equal(cli('deploy', '--direct', '--ip', '127.0.0.1').web, url + '/')
  await verify()
  assert.equal((await (await post('me', {}, cookie)).json()).error, 'login_required')
  console.log('PASS · HTTP → HTTPS → 重启 → HTTP，原个人 MCP Key 可用，旧浏览器登录失效')
} finally {
  try {
    await stop()
  } catch {}
  rmSync(home, { recursive: true, force: true })
}
