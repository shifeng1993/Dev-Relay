// Isolated tracked fixtures and real stdio/HTTP. No team checkout, credentials or remote requests.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  mkdtempSync,
  truncateSync,
  rmSync,
  linkSync,
  symlinkSync,
  readdirSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { scanServices, scanGit } from './service-scan.mjs'
import { discover, selectTarget, workspaceInputs } from './workspace.mjs'
import { allowShowcase, showcaseInputs } from './dev-work.mjs'

const agent = fileURLToPath(new URL('./patrol-agent.mjs', import.meta.url))
const repo = (t) => {
  const home = mkdtempSync(join(tmpdir(), '项目 514-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const root = join(home, 'code'),
    cacheDir = join(home, 'state')
  mkdirSync(root)
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  git('remote', 'add', 'origin', 'https://example.invalid/acme/project.git')
  const put = (name, content) => {
    const p = join(root, name)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, content)
  }
  const scan = (target) => {
    const stats = {}
    const data = scanGit(git, { cacheDir, stats, target })
    return { ...data, stats }
  }
  return { home, root, cacheDir, git, put, scan }
}
test('enterprise clients, nested options, TS/JS/Vue aliases and methods, no phantom GETs', () => {
  const src = `
 import dispatch from '@/utils/request'
 import {service as send} from './transport'
 import axios from 'axios'
 const base='/edge'
 const post='post'
 const clientA=axios.create({timeout:1})
 const sendAgain=send
 dispatch<number>({data:{type:'delete'},type:post,url:base+'/items?secret=q'})
 sendAgain({url:\`\${base}/list\`, method:'PUT'})
 service({url:'/edge/status',type:'POST'})
 request({type:'PATCH',url:'/edge/detail'})
 clientA.get('/edge/check')
 service({type: verb,url:'/dynamic'})
 service({method:'GET',type:'POST',url:'/conflict'})
 service({url:'/missing/'+id})
 service({url:'/spread',...config})
 const comment="service({url:'/string'})"
 // dispatch({url:'/disabled'})
 `
  const files = {
    'api.ts': src,
    'TestPage.vue':
      "<template>service({url:'/text'})</template><script setup>import run from './http';run({url:'/edge/vue',type:'DELETE'})</script>",
  }
  assert.deepEqual(
    scanServices(files)
      .calls.map((r) => r.method + ' ' + r.path)
      .sort(),
    [
      'DELETE /edge/vue',
      'GET /edge/check',
      'PATCH /edge/detail',
      'POST /edge/items',
      'POST /edge/status',
      'PUT /edge/list',
    ],
  )
})
test('index is independent of archives and link targets, no implicit execution permission', (t) => {
  const { root, put, git, scan } = repo(t)
  put('engine.jar', '')
  put('src/archive.zip', '')
  put('application.yml', 'spring.application.name: core')
  put('secret.ts', "service({url:'/hidden'})")
  linkSync(join(root, 'secret.ts'), join(root, 'copy.ts'))
  if (process.platform !== 'win32') symlinkSync('application.yml', join(root, 'sym.yml'))
  git('add', '.')
  for (const name of ['engine.jar', 'src/archive.zip']) truncateSync(join(root, name), 123 * 1024 ** 2)
  const x = scan()
  assert.deepEqual(x.names, ['core'])
  assert.deepEqual(x.calls, [])
  assert.equal(x.stats.skipped.binary, 2)
  assert.equal(x.stats.skipped.link, process.platform === 'win32' ? 2 : 3)
  assert.throws(() => workspaceInputs(git, true), /code_path|unsupported_git_entry/)
})
test('incremental index survives process restart, change, remove, rename, corrupt cache and branch switch', (t) => {
  const { root, cacheDir, put, git, scan } = repo(t)
  put('api.ts', "request.get('/one') // do_not_persist_source")
  put('other.ts', "axios.get('/two')")
  git('add', '.')
  git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture')
  const cli = () =>
    JSON.parse(
      execFileSync(process.execPath, [agent, 'inventory', '--stats'], {
        cwd: root,
        env: { ...process.env, PATROL_STATE_DIR: cacheDir },
        encoding: 'utf8',
      }),
    )
  assert.equal(cli().stats?.parsed, 2)
  assert.equal(cli().stats.reused, 2)
  put('api.ts', "request.get('/new') // do_not_persist_source")
  const b = cli()
  assert.equal(b.stats.parsed, 1)
  assert.equal(b.stats.reused, 1)
  assert.deepEqual(b.calls.map((x) => x.path).sort(), ['/new', '/two'])
  git('switch', '-q', '-c', 'next')
  git('mv', 'other.ts', 'other.txt')
  git('rm', '-qf', 'api.ts')
  assert.deepEqual(cli().calls, [])
  git('reset', '--hard', '-q')
  git('switch', '-q', 'main')
  assert.equal(cli().calls.length, 2)
  assert(!git('status', '--porcelain'))
  const files = readdirSync(cacheDir, { recursive: true }).filter((f) => f.endsWith('.json'))
  assert(files.length)
  for (const file of files) {
    const path = join(cacheDir, file)
    assert(!readFileSync(path, 'utf8').includes('do_not_persist_source'))
    writeFileSync(path, '{')
  }
  assert.equal(cli().stats.parsed, 2)
  assert.equal(scan().calls.length, 2)
})
test('large monorepo, scope selection, explicit show authorization and immutable input protection', (t) => {
  const { root, put, git, cacheDir, scan } = repo(t)
  for (const d of ['a', 'b']) {
    put(
      d + '/package.json',
      JSON.stringify({ dependencies: { vue: '3.5.0' }, scripts: { build: 'vite build' } }),
    )
    put(d + '/src/入口.ts', "axios.get('/" + d + "')")
  }
  put('shared/style.css', 'body{}')
  for (let i = 0; i < 25; i++) put('b/images/' + i + '.png', '')
  git('add', '.')
  for (let i = 0; i < 25; i++) truncateSync(join(root, 'b/images/' + i + '.png'), 30 * 1024 ** 2)
  git('-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture')
  const target = selectTarget((...args) => git('-C', 'a', ...args))
  assert.equal(discover(git).status, 'needs_choice')
  allowShowcase(cacheDir, git, target.id)
  const files = showcaseInputs(cacheDir, git).snapshot
  assert(files['a/src/入口.ts'] && files['shared/style.css'])
  assert(!Object.keys(files).some((k) => k.startsWith('b/')))
  assert.deepEqual(
    scan(target).calls.map((r) => r.path),
    ['/a'],
  )
  assert.equal(scan().calls.length, 2)
  put('a/src/入口.ts', 'changed')
  assert.throws(() => showcaseInputs(cacheDir, git), /dev_scope_changed/)
})
test(
  'MCP reconnects reads on reset, never replays a write or authorization denial',
  { timeout: 15000 },
  async (t) => {
    const count = {}
    const hub = createServer(async (req, res) => {
      let s = ''
      for await (const chunk of req) s += chunk
      const msg = JSON.parse(s)
      count[msg.id] = (count[msg.id] ?? 0) + 1
      if (msg.id === 3) {
        res.writeHead(401)
        res.end()
        return
      }
      if (count[msg.id] === 1) {
        req.socket.destroy()
        return
      }
      res.end(
        JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'ok' }] } }),
      )
    })
    hub.listen(0, '127.0.0.1')
    await once(hub, 'listening')
    const proc = spawn(process.execPath, [agent, 'stdio'], {
      env: {
        ...process.env,
        PATROL_MCP_URL: 'http://127.0.0.1:' + hub.address().port + '/mcp',
        PATROL_MCP_KEY: 'fixture',
      },
    })
    t.after(() => {
      proc.kill()
      hub.close()
      hub.closeAllConnections()
    })
    const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
    const call = async (id, name) => {
      proc.stdin.write(
        JSON.stringify({ jsonrpc: '2.0', method: 'tools/call', id, params: { name, arguments: {} } }) + '\n',
      )
      return JSON.parse((await lines.next()).value).result.content[0].text
    }
    assert.equal(await call(1, 'patrol_watch'), 'ok')
    assert.match(await call(2, 'patrol_compose'), /hub_write_uncertain/)
    assert.match(await call(3, 'patrol_delivery'), /hub_unauthorized/)
    assert.deepEqual(count, { 1: 2, 2: 1, 3: 1 })
  },
)
test(
  'same stdio agent recovers during a real listener restart and retries a temporary HTTP failure',
  { timeout: 15000 },
  async (t) => {
    let attempts = 0
    const hub = createServer(async (req, res) => {
      for await (const chunk of req) {
      }
      attempts++
      res.setHeader('connection', 'close')
      if (attempts === 2) {
        res.writeHead(503)
        res.end()
        return
      }
      res.end(JSON.stringify({ result: { content: [{ type: 'text', text: 'ok' }] } }))
    })
    hub.listen(0, '127.0.0.1')
    await once(hub, 'listening')
    const port = hub.address().port
    const proc = spawn(process.execPath, [agent, 'stdio'], {
      env: { ...process.env, PATROL_MCP_URL: 'http://127.0.0.1:' + port + '/mcp', PATROL_MCP_KEY: 'fixture' },
    })
    let timer
    t.after(() => {
      clearTimeout(timer)
      proc.kill()
      hub.close()
      hub.closeAllConnections()
    })
    const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
    const call = async (id) => {
      proc.stdin.write(
        JSON.stringify({
          jsonrpc: '2.0',
          method: 'tools/call',
          id,
          params: { name: 'patrol_delivery', arguments: {} },
        }) + '\n',
      )
      return JSON.parse((await lines.next()).value).result.content[0].text
    }
    assert.equal(await call(1), 'ok')
    await new Promise((done) => hub.close(done))
    timer = setTimeout(() => hub.listen(port, '127.0.0.1'), 175)
    assert.equal(await call(2), 'ok')
    assert.equal(attempts, 3)
  },
)
test('one large selected module can be sealed without materializing the entire checkout, detects changes at use', async (t) => {
  const { root, put, git } = repo(t)
  const { targetInputs } = await import('./workspace.mjs')
  put('package.json', JSON.stringify({ dependencies: { vue: '3.5.1' } }))
  put('src/main.js', 'original')
  for (let i = 0; i < 4; i++) put('public/' + i + '.zip', '')
  git('add', '.')
  for (let i = 0; i < 4; i++) truncateSync(join(root, 'public/' + i + '.zip'), 104 * 1024 ** 2)
  const result = targetInputs(git, selectTarget(git), true)
  assert.equal(result.meta.length, 6)
  assert.equal(result.snapshot['src/main.js'].toString(), 'original')
  put('src/main.js', 'changed after seal')
  assert.throws(() => result.snapshot['src/main.js'], /workspace_changed/)
})
test('915 wrapper endpoints survive the whole gateway lookup with the correct verb', async () => {
  const { connections } = await import('../pilot/live/baseline.mjs')
  const lines = Array.from(
    { length: 915 },
    (_, i) => "service({url:'/edge/items/" + i + "',type:'POST',data:{id:value}})",
  )
  const facts = scanServices({ 'src/calls.ts': lines.join('\n') })
  assert.equal(facts.calls.length, 915)
  const gateway = scanServices({
    'routes.json': JSON.stringify([{ path: '/edge/**', uri: 'lb://catalog', stripPrefix: 1 }]),
  })
  const backend = scanServices({
    'Item.java': '@RequestMapping("/items") class Item { @PostMapping("/8") Result get() {} }',
  })
  const found = connections([
    { key: 'ui', facts },
    { key: 'gw', facts: gateway },
    { key: 'back', repository: 'demo/catalog', facts: backend },
  ])
  assert.equal(found.links.length, 1)
  assert.equal(found.links[0].via, 'gw')
  assert.equal(found.links[0].method, 'POST')
})
test('named default export aliases and an imported client with explicit method, skip dynamic input', () => {
  const text = `
 import {default as invoke} from '@/utils/request'
 import invokeOther from '@/core/network'
 import submit from '@/ui/button'
 invoke({type:'put',url:'/known'})
 invokeOther({type:'POST',url:'/submit'})
 submit({url:'/not-a-query'})
 service({type:dynamicVerb,url:'/unknown'})
 service({url:'/ambiguous',...rest})
 `
  assert.deepEqual(
    scanServices({ 'demo.ts': text })
      .calls.map((x) => x.method + ' ' + x.path)
      .sort(),
    ['POST /submit', 'PUT /known'],
  )
})
test('corrupted cached structural records are discarded, not published as facts', (t) => {
  const { put, git, cacheDir, scan } = repo(t)
  put('api.ts', "request({url:'/real',type:'POST'})")
  git('add', '.')
  scan()
  const path = join(
    cacheDir,
    readdirSync(cacheDir).find((name) => name.endsWith('.json')),
  )
  const data = readFileSync(path, 'utf8')
  assert(data.includes('/real'))
  writeFileSync(path, data.replace('/real', '/wrong'))
  const next = scan()
  assert.deepEqual(next.calls, [{ method: 'POST', path: '/real' }])
  assert.equal(next.stats.parsed, 1)
})
test('default runner streams tracked archives byte for byte and rejects post-snapshot changes', async (t) => {
  const { root, home, put, git } = repo(t)
  const { writeInput } = await import('./workspace.mjs')
  put('dep.jar', '')
  git('add', '.')
  const body = Buffer.alloc(33 * 1024 * 1024, 4)
  body[body.length - 1] = 17
  writeFileSync(join(root, 'dep.jar'), body)
  const { snapshot } = workspaceInputs(git, true)
  const path = join(home, 'copy.jar')
  writeInput(snapshot, 'dep.jar', path)
  assert(readFileSync(path).equals(body))
  body[1] = 8
  writeFileSync(join(root, 'dep.jar'), body)
  assert.throws(() => writeInput(snapshot, 'dep.jar', join(home, 'bad.jar')), /workspace_changed/)
})
