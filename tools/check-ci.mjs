import { once } from 'node:events'
import { createServer } from 'node:http'
import { selfTest } from './browser-test.mjs'
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { trial } from './local-trial.mjs'
const [ops, other] = ['运维', '工单'].map((product) => ({
  token: randomBytes(32).toString('hex'),
  projectNo: 'ALERT',
  projectVersion: 'R1',
  product,
  environment: 'test',
}))
await trial(
  async ({ home, base, cli, mcp, repos, call, restart }) => {
    const id = 'REQ-1',
      branch = 'main',
      url = new URL('/hooks/ci', mcp).href
    const gateway = 'git.example/demo/gateway'
    const map = [repos.front, repos.back, gateway].map((repository, i) => ({
      repository,
      branch,
      projectVersion: 'R1',
      alias: ['业务前端', '查询服务', '网关'][i],
      products: ['运维', '工单'],
    }))
    const path = join(home, 'routes.json')
    writeFileSync(path, JSON.stringify(map))
    cli('routes', 'ALERT', path)
    const send = async (data, token = ops.token, expected = 200) => {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify(data),
      })
      const out = await r.json()
      assert.equal(r.status, expected, JSON.stringify(out))
      return out.step
    }
    const event = (repo, commit, sequence = 1, status = 'success', stage = 'deploy') => ({
      repository: repo,
      branch,
      commit,
      sequence,
      status,
      stage,
    })
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((v) => v.repeat(40))
    const front = event(repos.front, a),
      back = event(repos.back, b),
      gw = event(gateway, c)
    await send(front, other.token + 'bad', 403)
    await send({ ...front, product: '工单' }, ops.token, 409)
    await send({ ...front, branch: 'wrong' }, ops.token, 409)
    await send({ ...front, commit: '0'.repeat(40) }, ops.token, 409)
    assert.equal(await send({ ...front, stage: 'build' }), 'recorded')
    assert.equal(await send({ ...front, stage: 'build' }), 'unchanged')
    const api = {
      method: 'GET',
      path: '/items',
      request: { page: 'integer' },
      response: { count: 'integer' },
    }
    const catalog = [
      { calls: [{ method: 'GET', path: '/edge/items' }] },
      { names: ['catalog'], provides: [api] },
      { routes: [{ prefix: '/edge', strip: 1, target: 'catalog' }] },
    ]
    for (const [i, repo] of map.entries()) {
      const role = i === 0 ? 'front' : 'back',
        addr = { repository: repo.repository, branch }
      const { capture } = await call(role, 'next', addr)
      const commit = [a, b, c][i]
      await call(role, 'capture', {
        ...addr,
        commit,
        baseRevision: String(capture.baseRevision),
        items: JSON.stringify([
          {
            level: 'code',
            topic: 'technical.repo' + i,
            path: 'src/items.js#query',
            text: '分页查询条件处理',
            value: 'items',
            applies: '列表查询',
          },
        ]),
      })
      await call(role, 'inventory', {
        ...addr,
        commit,
        metadata: JSON.stringify({ names: [], calls: [], provides: [], routes: [], ...catalog[i] }),
      })
    }
    const product = async () => (await call('product', 'delivery')).plans[0]
    const section = (await call('product', 'next')).document.sections.find((s) => s.id === id)
    await call('product', 'approve', { id, stamp: section.stamp })
    const { stamp } = await product()
    const preview = await call('product', 'plan', { id, stamp, spec: 'auto', apply: 'preview' })
    assert.equal(preview.verifyOnly?.length, 1, JSON.stringify(preview))
    await call('product', 'plan', { id, stamp, spec: 'auto', apply: preview.review })
    for (const kind of ['contract', 'front', 'back']) {
      const { role, key } = (await product()).jobs.find((t) => t.kind === kind)
      const addr = { repository: repos[role], branch }
      await call(role, 'next', addr)
      const { ticket, contractStamp } = await call(role, 'build_take', {
        ...addr,
        id,
        key,
        requestId: randomUUID(),
      })
      await call(role, 'build_update', {
        id,
        key,
        ticket,
        contractStamp,
        summary: '查询列表实现与分页契约',
        source: 'src/items.js#query',
        ...(kind === 'contract'
          ? { action: kind, commit: '-', interfaces: JSON.stringify([api]) }
          : { action: 'commit', commit: kind === 'front' ? a : b }),
      })
    }
    const browser = () => call('devtest', 'browser', { id })
    assert.equal((await browser()).step, 'waiting_deployment')
    assert.equal((await product()).deployment.rows.length, 3)
    assert.equal((await call('devtest', 'next', { focus: id })).guide.tool, 'patrol_watch')
    const report = async (build) =>
      call('devtest', 'build_test', {
        id,
        build,
        result: 'passed',
        summary: '真实浏览器查询通过',
        source: 'test/query.mjs',
      })
    await assert.rejects(report((await product()).build), /deployment_required/)
    await send(front)
    await send(gw)
    const tasks = (role) => call(role, 'tasks')
    const before = await tasks('front'),
      untouched = await tasks('back')
    await send(back, other.token)
    assert.equal((await tasks('front')).cursor, before.cursor)
    assert.equal((await browser()).step, 'waiting_deployment')
    await send(event(repos.back, b, 1, 'failed'))
    assert.equal((await browser()).step, 'deployment_failed')
    await send(event(repos.back, d, 2))
    assert.equal((await browser()).step, 'waiting_deployment')
    assert.equal(await send(back), 'ignored')
    await send({ ...back, sequence: 2 }, ops.token, 409)
    await restart()
    assert.equal((await browser()).step, 'waiting_deployment')
    const waiting = await tasks('devtest')
    const wait = call('devtest', 'watch', { cursor: waiting.cursor })
    const env = {
      PATH: process.env.PATH,
      RELAY_CI_URL: url,
      RELAY_CI_TOKEN: ops.token,
      CI_PROJECT_URL: 'https://' + repos.back,
      CI_COMMIT_BRANCH: branch,
      CI_COMMIT_SHA: b,
      CI_PIPELINE_ID: '3',
    }
    const command = () =>
      JSON.parse(
        execFileSync(process.execPath, [join(base, 'tools/ci-report.mjs'), 'deploy', 'success'], {
          env,
          encoding: 'utf8',
        }),
      )
    assert.equal(command().step, 'recorded')
    const notice = (await wait).development[0]
    assert.equal(notice.start.tool, 'patrol_browser')
    assert.equal((await call('devtest','today')).action.tool, 'patrol_browser')
    assert.equal((await call('front','today')).action.tool, 'patrol_integration')
    assert.equal((await tasks('front')).development[0].start.tool, 'patrol_integration')
    assert.equal((await tasks('back')).cursor, untouched.cursor)
    const ready = await browser()
    assert.equal(ready.step, 'run')
    assert.equal(ready.deployment.ready, true)
    assert.deepEqual(Object.values(ready.targets).sort(), [a, b, c])
    assert.equal(command().step, 'unchanged')
    const stable = await tasks('devtest')
    await send(event(repos.back, d, 4, 'success', 'build'))
    assert.equal((await tasks('devtest')).cursor, stable.cursor)
    const evidence = {
      stamp: ready.stamp,
      tool: 'playwright',
      business: 'passed',
      errors: 0,
      rows: [{ state: 'matched', count: 1, issues: [] }],
      deployed: ready.targets,
    }
    const submit = () => call('devtest', 'browser', { id, evidence: JSON.stringify(evidence) })
    await send(event(repos.back, b, 4, 'running'))
    await assert.rejects(submit(), /deployment_required|stale_browser/)
    await send(event(repos.back, b, 4))
    await assert.rejects(submit(), /stale_browser/)
    const now = await browser()
    evidence.stamp = now.stamp
    assert.equal((await submit()).step,'needs_evidence')
    evidence.assertions=[{caseId:now.selfTest.cases[0].caseId,ref:'query.spec#count',actual:'显示匹配记录 7 条',result:'passed'}]
    evidence.assertions[0].observed=2
    assert.deepEqual((await submit()).audit.failed,[now.selfTest.cases[0].caseId])
    evidence.assertions[0].observed=7
    assert.equal((await submit()).decision, 'passed')
    assert.equal((await product()).status, 'tested')
    const idle=await call('front','today')
    assert.equal(idle.status, 'idle')
    await send(event(gateway, d, 2))
    assert.equal((await browser()).step, 'waiting_deployment')
    assert.notEqual((await product()).status, 'tested')
    const drift=(await product()).deployment
    assert.equal(drift.recheck.changed.length,1)
    assert.equal(drift.recheck.unchanged.length,2)
    assert.equal(drift.recheck.changed[0].reason,'mismatch')
    const hold=await call('front','today',{since:idle.snapshot})
    assert.equal(hold.items[0].kind,'deployment_hold')
    assert.equal((await call('devtest','today')).items[0].kind,'deployment_hold')
    assert.equal((await tasks('back')).cursor,untouched.cursor)
    const paused=await tasks('front')
    assert.equal(paused.development[0].jobs.find(j=>j.kind==='front').pause.routes.length,1)
    await send(event(gateway,d,2))
    assert.equal((await tasks('front')).cursor,paused.cursor)
    await restart()
    assert.deepEqual((await product()).deployment.recheck,drift.recheck)
    await send(event(gateway,c,3,'failed'))
    assert.equal((await product()).deployment.step,'deployment_failed')
    await send(event(gateway,c,4))
    const restored=(await product()).deployment
    assert.equal(restored.recheck.changed[0].reason,'restored')
    assert.equal((await call('front','today',{since:hold.snapshot})).action.tool,'patrol_integration')
    await send(event(gateway,c,5))
    assert.equal((await product()).deployment.recheck.changed[0].reason,'redeployed')
    assert.equal((await product()).status,'selftest')
    await assert.rejects(submit(),/stale_browser/)
    await send(event(gateway,d,6))
    console.log('PASS · 错版暂停、精确通知、重复事件、重启、回滚恢复及同提交重部署')
    if (process.argv.includes('--browser')) {
      const server = createServer((req, res) => {
        if (req.url === '/') {
          res.setHeader('content-type', 'text/html')
          return res.end(
            `<link rel="icon" href="data:,"><button onclick="fetch('/edge/items?page=1').then(r=>r.json()).then(v=>document.title=v.count)">Query</button>`,
          )
        }
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ count: 7 }))
      })
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const origin = 'http://127.0.0.1:' + server.address().port
      try {
        let started = 0,
          waitCount = 0
        const test = await selfTest({
          id,
          origin,
          openSession: async () => {
            assert.equal(waitCount, 2, 'session opened before deployment')
          },
          call: async (op, args) => {
            if (op === 'watch') {
              waitCount++
              assert.equal(started, 0)
              assert(waitCount <= 2)
              if (waitCount === 1) await send(event(gateway, c, 7, 'failed'))
              else await send(event(gateway, c, 8))
            }
            return call('devtest', op, args)
          },
          drive: async (page) => {
            started++
            await page.goto(origin)
            await page.getByRole('button').click()
            await page.waitForFunction(() => document.title === '7')
            const title=await page.title()
            return [{caseId:now.selfTest.cases[0].caseId,ref:'query.spec#count',observed:Number(title),actual:'显示匹配记录 '+title+' 条',result:title==='7'?'passed':'failed'}]
          },
        })
        assert.equal(test.decision, 'passed', test.step)
        assert.equal(started, 1)
        assert.equal((await product()).test.deployment.rows.length, 3)
        console.log('PASS · 等 CI 版本就绪后自动拉起 Chrome、断言和回填，无外部部署读取器')
      } finally {
        server.close()
      }
    }
    const products = (await call('product', 'baseline')).products
    const group = products.find((r) => r.product === '运维')
    assert.equal(group.rows.find((r) => r.repository === repos.front).ci.candidate, a)
    assert.equal(group.rows.find((r) => r.repository === repos.back).ci.candidate, b)
    assert.equal(
      products.find((r) => r.product === '工单').rows.find((r) => r.repository === repos.front).ci.candidate,
      null,
    )
    console.log('PASS · CI 身份、映射、乱序、跨产品隔离、三仓部署、精确唤醒、重启、过期证据与回滚')
  },
  {
    ciHooks: [ops, other],
    requirement: {
      product: '运维',
      title: '概览页面新增分类筛选',
      goal: '前端页面支持分类选择，后端接口按分类查询',
      boundary: '前端与后端调整 GET /edge/items，经过网关',
      acceptance: '查询后显示 7 条',
    },
  },
)

// Two consumers share a gateway but target different services.
const { ciHooks, combination } = await import('../pilot/live/ci.mjs')
const { hash } = await import('../pilot/live/common.mjs')
const { tmpdir } = await import('node:os')
const { mkdtempSync, rmSync } = await import('node:fs')
const home = mkdtempSync(join(tmpdir(), 'relay-ci-'))
try {
  const path = join(home, 'h.json')
  writeFileSync(path, JSON.stringify([ops, ops]))
  assert.throws(() => ciHooks(path), /invalid_ci_config/)
  writeFileSync(path, JSON.stringify([ops]))
  ciHooks(path)
  const scope = { projectNo: 'ALERT', projectVersion: 'R1' }
  const slot = hash([hash([scope, ops.product]), ops.environment])
  const all = ['ui', 'other', 'gateway', 'api', 'media'].map((key, i) => ({
    key,
    repository: 'example/' + key,
    commit: String(i + 1).repeat(40),
  }))
  const pool = Object.fromEntries(
    all.map((r) => [
      r.key,
      { live: { commit: r.commit }, deploy: { status: 'success', sequence: 1, commit: r.commit } },
    ]),
  )
  const s = { scope, ci: { [slot]: pool } }
  const p = {
    product: ops.product,
    verifyOnly: ['gateway'],
    basis: [{ route: 'gateway', commit: all[2].commit }],
    links: [
      { from: 'ui', via: 'gateway', to: 'api' },
      { from: 'other', via: 'gateway', to: 'media' },
    ],
  }
  const jobs = all
    .filter((r) => r.key !== 'gateway')
    .map(({ key, commit }, i) => ({
      key,
      route: key,
      kind: i < 2 ? 'front' : 'back',
      result: { commit },
      after: [],
    }))
  const view = (i) => combination(s, p, jobs, all, jobs[i])
  const initial = view(0)
  assert.equal(initial.ready, true)
  assert.equal(initial.rows.length, 3)
  pool.media.deploy = { status: 'failed', sequence: 2, commit: all[4].commit }
  assert.equal(view().ready, false)
  assert.equal(view(1).ready, false)
  assert.equal(view(0).stamp, initial.stamp)
  pool.gateway.deploy.status = 'running'
  assert.equal(view(0).ready, false)
  console.log('PASS · 独立调用链隔离、共享网关和重复绑定保护')
} finally {
  rmSync(home, { force: true, recursive: true })
}
