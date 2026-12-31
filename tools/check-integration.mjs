import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { checkHar, observe } from './network-check.mjs'
import { trial } from './local-trial.mjs'

const contract = {
  method: 'GET',
  path: '/items',
  request: { page: 'integer', filter: 'string?' },
  response: { count: 'integer', rows: 'array' },
}
const raw = { method: 'GET', url: 'https://example.invalid/items?page=1&filter=PRIVATE' }
const entry = (data, status = 200, request = raw) => ({
  request,
  response: { status, content: { text: JSON.stringify(data) } },
})
const ok = entry({ count: 1, rows: ['PRIVATE'] })
const wrong = entry({ count: 'PRIVATE' })
const har = (...entries) => ({ log: { entries } })

await trial(async (env) => {
  const { call, ids, repos, restart } = env
  const { control, admins } = await import('../pilot/live/control.mjs')
  const { accounts } = await import('../pilot/live/accounts.mjs')
  const { root } = await import('../pilot/live/common.mjs')
  admins(ids.product)
  const id = 'REQ-1'
  const read = (who) =>
    accounts(root, (db) =>
      control(
        db,
        { employeeNo: ids[who], projects: [{ projectNo: 'ALERT', versions: ['R1'], roles: [who] }] },
        { op: 'showcase', id, projectNo: 'ALERT', projectVersion: 'R1' },
      ),
    ).demos[0]
  const row = (await call('product', 'next')).document.sections.find((s) => s.id === id)
  await call('product', 'approve', { id, stamp: row.stamp })
  const plan = async () => (await call('product', 'delivery')).plans[0]
  const { stamp, candidates } = await plan()
  await call('product', 'schedule', { id, stamp, ...candidates })
  const job = async (kind) => (await plan()).jobs.find((j) => j.kind === kind)
  const key = (await job('front')).key
  const get = () => call('front', 'integration', { id, key })
  const take = async (kind) => {
    const { key, role } = await job(kind)
    const { ticket, contractStamp } = await call(role, 'build_take', {
      id,
      key,
      repository: repos[role],
      branch: 'main',
      requestId: randomUUID(),
    })
    return { id, key, ticket, contractStamp }
  }
  const capture = async (role, commit, metadata) => {
    const repository = repos[role],
      branch = 'main'
    const { capture } = await call(role, 'next', { repository, branch })
    const items = [
      {
        level: 'code',
        topic: 'technical.' + role,
        path: 'src/items.js#query',
        text: '列表查询条件处理',
        value: 'items',
        applies: '测试列表',
      },
    ]
    await call(role, 'capture', {
      baseRevision: String(capture.baseRevision),
      repository,
      branch,
      commit,
      items: JSON.stringify(items),
    })
    await call(role, 'inventory', { repository, branch, commit, metadata: JSON.stringify(metadata) })
  }
  assert.equal((await get()).rows[0].state, 'await_contract')
  assert.equal(read('ui').integration, undefined)
  await assert.rejects(call('front', 'integration', { id, key: (await job('back')).key }), /not_assigned/)
  const demo = await call('front', 'showcase', { id, key, action: 'preview' })
  await call('front', 'showcase', { id, key, action: 'record', stamp: demo.stamp })
  const contractClaim = await take('contract')
  await call('back', 'build_update', {
    ...contractClaim,
    action: 'contract',
    interfaces: JSON.stringify([contract]),
    commit: '-',
    summary: '分页列表接口契约',
    source: 'Items.md',
  })
  assert.equal((await get()).rows[0].state, 'await_code')
  const front = { names: [], provides: [], routes: [], calls: [{ method: 'GET', path: '/items' }] }
  const fixture = process.argv.includes('--browser') ? setup(env) : null
  await capture('front', fixture?.head() ?? 'a'.repeat(40), front)
  const claim = await take('back')
  const cursor = (await call('front', 'watch', { cursor: '-' })).cursor
  const commit = 'b'.repeat(40)
  const api = { names: ['catalog'], provides: [contract], routes: [], calls: [] }
  await capture('back', commit, api)
  await call('back', 'build_update', {
    ...claim,
    action: 'commit',
    commit,
    source: 'src/items.js#query',
    summary: '列表分页接口实现',
  })
  const notification = await call('front', 'watch', { cursor })
  assert.equal(notification.development[0].jobs[0].integration.upstream[0].commit, commit)
  const report = await get()
  assert.equal(report.rows[0].state, 'candidate', JSON.stringify(report))
  assert(report.changes.some((c) => c.field === 'request.page'))
  assert.equal(read('front').integration.stamp, report.stamp)
  await restart()
  assert.deepEqual(await get(), report)
  console.log('PASS · 发布契约、代码交付、仅通知依赖方、联调清单、权限和重启')
  const check = (...entries) => checkHar(report, har(...entries)).rows[0]
  assert.equal(check(ok).state, 'matched')
  const dynamic = {
    ...report,
    rows: [
      {
        ...report.rows[0],
        clientPath: '/items/{id}',
        method: 'POST',
        request: { name: 'string', count: 'number?' },
      },
    ],
  }
  const record = (data) =>
    checkHar(
      dynamic,
      har(
        entry({ count: 1, rows: [] }, 200, {
          method: 'POST',
          url: 'https://example.invalid/items/2',
          postData: { text: JSON.stringify(data) },
        }),
      ),
    ).rows[0]
  assert.equal(record({ name: 'PRIVATE' }).state, 'matched')
  assert.equal(record({ name: false }).issues[0].issue, 'type')
  assert.equal(record({}).issues[0].issue, 'missing')
  assert.equal(check(wrong, ok).state, 'mismatch')
  assert.deepEqual(
    check(wrong).issues.map((t) => t.field),
    ['response.count', 'response.rows'],
  )
  assert.equal(check(entry({}, 502)).state, 'http_error')
  assert.equal(check(entry(undefined)).state, 'incomplete')
  assert.equal(check().state, 'unseen')
  assert.equal(check(ok, entry({}, 200, { ...raw, url: 'https://other.invalid/items' })).state, 'ambiguous')
  assert(!JSON.stringify(check(wrong)).includes('PRIVATE'))
  assert.equal(
    checkHar({ ...report, rows: [...report.rows, ...report.rows] }, har(ok)).rows[0].state,
    'ambiguous',
  )
  assert.deepEqual(check(wrong, entry({}, 503)), { state: 'http_error', count: 2, issues: [] })
  assert.equal(check(wrong, entry(undefined)).state, 'incomplete')
  const { integration } = await import('../pilot/live/integration.mjs')
  const ui = { ...front, calls: [{ method: 'GET', path: '/proxy/items' }] }
  const gw = {
    names: [],
    provides: [],
    routes: [{ prefix: '/proxy', strip: 1, target: 'catalog' }],
    calls: [],
  }
  const reposForTest = [ui, gw, api].map((facts, i) => ({
    key: ['f', 'g', 'b'][i],
    repository: 'example/demo/' + i,
    commit,
    alias: 'app' + i,
    facts,
    digest: 'init',
  }))
  const consumer = { key: 'front', kind: 'front', route: 'f', after: [] }
  const link = { from: 'f', via: 'g', to: 'b', method: 'GET', path: '/proxy/items', contract }
  const reused = {
    id: 'only-front',
    links: [link],
    verifyOnly: ['b', 'g'],
    basis: reposForTest.map((r) => ({ route: r.key, commit, digest: r.digest })),
  }
  const existing = () => integration(reused, consumer, [consumer], reposForTest, { changes: [] }).rows[0]
  assert.equal(existing().state, 'candidate')
  assert.equal(existing().clientPath, '/proxy/items')
  reposForTest[1].commit = 'c'.repeat(40)
  assert.equal(existing().state, 'recheck')
  console.log('PASS · 复用接口、网关前缀、旧基线拦截、字段差异、歧义与脱敏')
  if (process.argv.includes('--browser')) await browserCheck(report)
  const conflicting = { ...api, provides: [{ ...contract, response: { count: 'string', rows: 'array' } }] }
  await call('back', 'inventory', {
    repository: repos.back,
    branch: 'main',
    commit,
    metadata: JSON.stringify(conflicting),
  })
  assert.equal((await get()).rows[0].state, 'conflict')
  assert.equal((await job('front')).status, 'ready')
  console.log('PASS · 静态冲突仅提示，不修改任务、不代替自测')
  if (process.argv.includes('--browser')) {
    await call('back', 'inventory', {
      repository: repos.back,
      branch: 'main',
      commit,
      metadata: JSON.stringify(api),
    })
    await browserTrial({ fixture, call, take, capture, job, plan, repos, front, id, restart })
  }
},{requirement:{acceptance:'查询后显示记录总数'}})

async function browserCheck(report) {
  const { chromium } = await import('../web/node_modules/playwright-core/index.mjs')
  const server = createServer((req, res) => {
    if (req.url === '/') {
      res.setHeader('content-type', 'text/html')
      return res.end(
        '<button onclick="fetch(\'/items?page=1\').then(r=>r.json()).then(v=>document.title=v.count)">Query</button>',
      )
    }
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ count: 1, rows: ['PRIVATE'] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  let browser
  try {
    browser = await chromium.launch({
      executablePath:
        process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    })
    const page = await browser.newPage()
    const stop = observe(page, report, origin)
    await page.goto(origin)
    await page.getByRole('button').click()
    await page.waitForFunction(() => document.title === '1')
    const check = await stop()
    assert.equal(check.rows[0].state, 'matched')
    assert(!JSON.stringify(check).includes('PRIVATE'))
    console.log('PASS · Chrome 实际页面请求、回环 HTTP 响应与自动字段核对')
  } finally {
    await browser?.close()
    server.close()
  }
}

async function browserTrial({ fixture, call, take, capture, job, plan, repos, front, id, restart }) {
  const publish = async (claim, commit) =>
    call('front', 'build_update', {
      ...claim,
      action: 'commit',
      commit,
      source: 'src/items.js#query',
      summary: '实现列表分页查询',
    })
  const dev = (op, args) => call('devtest', op, { id, ...args })
  const inspect = () => dev('browser')
  const submit = (e) => dev('browser', { evidence: JSON.stringify(e) })
  const a = fixture.head()
  await publish(await take('front'), a)
  assert.equal((await call('devtest', 'next', { focus: id })).guide.tool, 'patrol_browser')
  await assert.rejects(call('front', 'browser', { id }))
  const task = await inspect()
  assert.equal(task.rows.length, 1)
  assert.equal(task.rows[0].state, 'candidate')
  const { runBrowser, chooseTool, selfTest } = await import('./browser-test.mjs')
  assert.equal(
    chooseTool([
      'list_network_requests',
      'get_network_request',
      'take_snapshot',
      'click',
      'list_console_messages',
      'agent-browser',
    ]),
    'chrome-devtools-mcp',
  )
  assert.equal(chooseTool(['agent-browser', 'playwright']), 'agent-browser')
  assert.equal(chooseTool([]), null)
  const server = createServer((req, res) => {
    if (req.url === '/') {
      res.setHeader('content-type', 'text/html')
      res.end(
        `<link rel="icon" href="data:,"><button onclick="fetch('${fixture.query()}').then(r=>r.json()).then(v=>document.title=v.count)">Query</button>`,
      )
    } else {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ count: 1, rows: ['PRIVATE'] }))
    }
  })
  let first
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  const drive = async (page) => {
    await page.goto(url)
    await page.getByRole('button').click()
    await page.waitForFunction(() => document.title === '1')
    const title=await page.title()
    return [{caseId:task.selfTest.cases[0].caseId,ref:'query.spec#count',actual:'显示总数 '+title,result:title==='1'?'passed':'failed'}]
  }
  const deployed = () => ({ [task.rows[0].frontRoute]: fixture.head(), [task.rows[0].route]: 'b'.repeat(40) })
  const run = (extra = {}) => runBrowser({ id, call: dev, origin: url, deployed, drive, ...extra })
  try {
    await assert.rejects(run({ deployed: () => ({}) }), /stale_deployment/)
    assert.equal(
      (
        await run({
          drive: async (page) => {
            await page.goto(url)
            return false
          },
        })
      ).decision,
      'blocked',
    )
    assert.equal(
      (
        await run({
          drive: async (page) => {
            await drive(page)
            await page.evaluate(() => console.error('PRIVATE'))
            return true
          },
        })
      ).decision,
      'blocked',
    )
    assert.equal(
      (
        await run({
          drive: async (page) => {
            await drive(page)
            throw Error('PRIVATE')
          },
        })
      ).decision,
      'blocked',
    )
    let runs = 0
    const cycle = selfTest({
      id,
      origin: url,
      deployed,
      drive,
      call: async (op, args) => {
        if (op === 'watch') return call('devtest', op, args)
        if (args.evidence && ++runs === 1) {
          first = JSON.parse(args.evidence)
          assert(!args.evidence.includes('PRIVATE') && !args.evidence.includes(url))
          await assert.rejects(submit({ ...first, body: 'PRIVATE' }), /invalid_browser/)
          await assert.rejects(submit({ ...first, stamp: 'old' }), /stale_browser/)
          await assert.rejects(submit({ ...first, rows: [] }), /invalid_browser/)
          const blocked = await submit({ ...first, errors: 1 })
          assert.equal(blocked.decision, 'blocked')
          assert.equal((await job('front')).status, 'reported')
          const response = {
            state: 'mismatch',
            count: 1,
            issues: [{ field: 'response.count', issue: 'type' }],
          }
          assert.equal((await submit({ ...first, rows: [response] })).decision, 'blocked')
          const { browserResult } = await import('../pilot/live/browser.mjs')
          const result = browserResult(
            task,
            JSON.stringify({ ...first, rows: [{ ...response, apiConfirmed: true }] }),
          )
          const [check] = JSON.parse(result.args.at(-1))
          assert.equal(check.layer, 'api')
          assert.equal(check.route, task.rows[0].route)
        }
        return dev(op, args)
      },
      onRepair: async (outcome) => {
        assert.equal(outcome.decision, 'repair')
        assert.equal(outcome.job, (await job('front')).key)
        assert.equal((await submit(first)).step, 'unchanged')
        assert.equal((await job('back')).status, 'reported')
        await restart()
        const guide = (await call('front', 'next', { focus: id })).guide
        assert.equal(guide.step, 'repair')
        assert.match(guide.cases[0], /request.page.type/)
        const repair = fixture.session()
        try {
          const { contextId } = await repair.send('next', {
            focus: id,
            asRole: 'front',
            repository: repos.front,
            branch: 'main',
          })
          const claim = await repair.send('build_take', { ...guide.args, contextId })
          assert.equal(claim.lastFailure.browser.failures[0].field, 'request.page')
          const local = await repair.send('dev_test')
          assert.equal(local.step, 'browser_repair')
          const edit = { file: 'src/items.js', before: 'page=bad', after: 'page=1', revision: local.revision }
          await assert.rejects(repair.send('dev_fix', { ...edit, file: 'test/items.test.mjs' }), /dev_scope/)
          const repaired = await repair.send('dev_fix', edit)
          assert.equal(repaired.step, 'passed')
          assert.equal(repaired.passed, 1)
          await assert.rejects(repair.send('dev_fix', { ...edit, revision: repaired.revision }), /dev_stale/)
          const c = fixture.commit()
          await call('front', 'sync', {
            repository: repos.front,
            branch: 'main',
            before: a,
            commit: c,
            baseRevision: String((await call('front', 'next')).capture.baseRevision),
            changedTopics: '["technical.front"]',
          })
          await capture('front', c, front)
          await repair.send('build_update', {
            contextId,
            id,
            key: guide.args.key,
            ticket: claim.ticket,
            action: 'commit',
            commit: c,
            contractStamp: claim.contractStamp,
            source: 'src/items.js#query',
            summary: '修复查询参数并执行自测',
          })
        } finally {
          repair.stop()
        }
        assert.notEqual((await inspect()).stamp, task.stamp)
        await assert.rejects(submit(first), /stale_browser/)
      },
    })
    assert.equal((await cycle).decision, 'passed')
    assert.equal(runs, 2)
    assert.equal((await plan()).status, 'tested')
    console.log('PASS · 浏览器实测、部署校验、拒绝原文、阻塞、独立返修、重启接续、新版本全量复测')
  } finally {
    server.close()
  }
}

// Real local Git and stdio MCP. The test supplies the Agent's patch, never an external push.
function setup({ base, home, keys, repos, mcp }) {
  const cwd = join(home, 'frontend')
  mkdirSync(cwd)
  const agent = join(base, 'tools/patrol-agent.mjs')
  const env = {
    HOME: home,
    USERPROFILE: home,
    PATH: process.env.PATH,
    GIT_CONFIG_GLOBAL: join(home, 'none'),
    GIT_CONFIG_NOSYSTEM: '1',
    PATROL_STATE_DIR: join(home, 'state'),
  }
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
  const head = () => git('rev-parse', 'HEAD')
  const commit = () => {
    git('add', 'src', 'test')
    git('-c', 'user.name=Trial', '-c', 'user.email=trial@example.invalid', 'commit', '-qm', 'Query')
    return head()
  }
  git('init', '-q', '-b', 'main')
  git('remote', 'add', 'origin', 'https://' + repos.front + '.git')
  mkdirSync(join(cwd, 'src'))
  mkdirSync(join(cwd, 'test'))
  const source = join(cwd, 'src/items.js')
  writeFileSync(source, "export const query='/items?page=bad'\n")
  writeFileSync(
    join(cwd, 'test/items.test.mjs'),
    `import test from 'node:test'
 import assert from 'node:assert/strict'
 import {query} from '../src/items.js'
 test('query route',()=>assert.equal(query.split('?')[0],'/items'))`,
  )
  commit()
  execFileSync(process.execPath, [agent, 'allow-dev'], { cwd, env })
  function session() {
    const child = spawn(process.execPath, [agent, 'stdio'], {
      cwd,
      env: { ...env, PATROL_MCP_URL: mcp, PATROL_MCP_KEY: keys.front },
      stdio: ['pipe', 'pipe', 'inherit'],
    })
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    let serial = 0
    return {
      stop: () => child.stdin.end(),
      send: async (op, args = {}) => {
        child.stdin.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: ++serial,
            method: 'tools/call',
            params: { name: 'patrol_' + op, arguments: args },
          }) + '\n',
        )
        const { result, error } = JSON.parse((await lines.next()).value)
        if (error || result.isError) throw Error(error?.message ?? result.content[0].text)
        return JSON.parse(result.content[0].text)
      },
    }
  }
  return { head, commit, session, query: () => readFileSync(source, 'utf8').split("'")[1] }
}
