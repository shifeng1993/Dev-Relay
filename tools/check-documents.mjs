import assert from 'node:assert/strict'
import { join } from 'node:path'
import { trial } from './local-trial.mjs'
import { logDays, exportDocuments, technicalExport } from '../web/documentExport.js'

await trial(async ({ call, ids }) => {
  const { control, admins } = await import('../pilot/live/control.mjs')
  const { accounts, team } = await import('../pilot/live/accounts.mjs')
  const { root, hash } = await import('../pilot/live/common.mjs')
  const { transact } = await import('../pilot/live/core.mjs')
  const { shared, removalStamp } = await import('../pilot/live/book.mjs')
  const scope = { projectNo: 'ALERT', projectVersion: 'R1' }
  const docs = (version = 'R1', operation = { op: 'documents' }) =>
    accounts(root, (db) =>
      control(
        db,
        {
          employeeNo: ids.front,
          projects: [{ projectNo: 'ALERT', roles: ['front'], versions: [version] }],
        },
        { ...operation, ...scope },
      ),
    )
  assert.throws(() => docs('R2'), /no_access/)
  const overview = { op: 'read', includeRecentWork: true }
  assert.throws(() => docs('R2', overview), /no_access/)
  assert.equal(docs('R1', { op: 'read' }).recentWork, undefined)
  const id = 'REQ-1'
  const row = async () => (await call('product', 'next')).document.sections.find((r) => r.id === id)
  await call('product', 'approve', { id, stamp: (await row()).stamp })
  const { stamp, proposal } = (await call('product', 'delivery')).plans[0]
  await call('product', 'plan', { id, stamp, spec: 'auto', apply: proposal.review })
  const data = docs(),
    item = data.items[0]
  assert.equal(data.projectVersion, 'R1')
  assert.equal(item.id, id)
  assert.equal(item.state, '已确认')
  assert.match(JSON.stringify(item.chapters.log), /制定开发计划/)
  assert.match(JSON.stringify(item.chapters.testing), /待验证/)
  assert.match(JSON.stringify(item.chapters.integration), /告警前端/)
  assert.doesNotMatch(JSON.stringify(data), /employeeNo|git\.example|receipt|\.ticket|已交付/)
  for (const format of ['md', 'html']) {
    const current = exportDocuments(data, item, null, format)
    const all = exportDocuments(data, null, null, format)
    assert.match(current.text, /处理人筛选/)
    for (const section of ['开发手册', '联调', '研发自测', '交付']) assert.ok(current.text.includes(section))
    for (const selection of [item, null]) {
      const log = exportDocuments(data, selection, 'log', format)
      assert.match(log.text, /工作日志/)
      assert.match(log.text, /制定开发计划/)
      assert.doesNotMatch(log.text, /需求范围|交付准备/)
    }
    assert.doesNotMatch(current.text, /工作日志/)
    assert.match(all.text, /工作日志/)
    assert.match(all.text, /待验证/)
  }
  for (const stage of ['development', 'integration', 'testing', 'handover', 'log']) {
    const remote = await call('front', 'document', { id, stage })
    assert.equal(remote.markdown, exportDocuments(data, item, stage, 'md').text)
    assert.doesNotMatch(JSON.stringify(remote), /employeeNo|git\.example|receipt|ticket|history/)
  }
  assert.match((await call('product', 'document')).markdown, /处理人筛选/)
  await assert.rejects(call('front', 'document', { id: 'REQ-missing', stage: 'log' }))
  await assert.rejects(call('front', 'document', { stage: 'constructor' }))
  await assert.rejects(call('front', 'document', { id }))
  const log = async (who, options) => (await call(who, 'document', { stage: 'log', ...options })).markdown
  assert.match(await log('product', { view: 'mine' }), /制定开发计划/)
  assert.doesNotMatch(await log('front', { view: 'mine' }), /制定开发计划/)
  for (const options of [
    { from: '2026-02-30' },
    { from: '2026-11-17', to: '2026-11-16' },
    { person: '同名', view: 'mine' },
  ])
    await assert.rejects(log('front', options))
  accounts(root, (db) => {
    for (const staff of [ids.product, ids.front])
      db.prepare('INSERT OR REPLACE INTO directory_people(staff,name,department) VALUES(?,?,?)').run(
        staff,
        '同名',
        '开发',
      )
    db.prepare('INSERT INTO project_audit(project,actor,action,at,detail) VALUES(?,?,?,?,?)').run(
      'ALERT',
      ids.front,
      'team',
      new Date().toISOString(),
      '仅管理可见',
    )
    db.prepare('INSERT INTO project_audit(project,actor,action,at,detail) VALUES(?,?,?,?,?)').run(
      'ALERT',
      ids.front,
      'permissions',
      new Date().toISOString(),
      'front +norms、back -upload',
    )
    transact(join(root, 'projects', hash(scope)), scope, (_, s) => {
      s.book.journal.push({
        op: 'knowledge',
        id: 'implementation',
        revision: 4,
        role: 'push',
        employeeNo: 'git',
        time: new Date().toISOString(),
        record: { baseline: 'Git · abc123', invalidated: { branch: 'main' } },
      })
      s.book.journal.push({
        op: 'knowledge',
        id: 'norms',
        revision: 7,
        role: 'front',
        employeeNo: ids.front,
        time: new Date().toISOString(),
        record: { changed: ['display.pageSize'], touched: [{ id }] },
      })
    })
  })
  const before = docs()
  const recent = docs('R1', overview).recentWork
  assert.ok(recent.length <= 5 && recent.some((e) => e.actor === 'Git 推送'))
  assert.ok(recent.every((e, i) => i === 0 || e.time <= recent[i - 1].time))
  assert.doesNotMatch(JSON.stringify(recent), /项目管理|employeeNo|output|receipt|chapters|仅管理可见/)
  assert.doesNotMatch(JSON.stringify(before.changes), /仅管理可见/)
  assert.match(await log('front', {}), /Git 推送/)
  assert.doesNotMatch(await log('front', { view: 'mine' }), /Git 推送/)
  const mine = before.changes.find((e) => e.mine)
  assert.ok(mine.related.includes(id))
  assert.match(mine.actor, /同名/)
  assert.match(await log('front', { view: 'mine', id }), /项目知识库/)
  assert.doesNotMatch(await log('front', { person: mine.actor }), /制定开发计划/)
  admins(ids.front)
  assert.ok(docs('R1', overview).recentWork.some((e) => e.area === '项目管理'))
  const ownAdminLog = exportDocuments(docs(), null, 'log', 'md', { view: 'mine' }).text
  assert.match(ownAdminLog, /仅管理可见/)
  assert.match(ownAdminLog, /前端 · 授予「知识库文档」权限、后端 · 撤销「上传文档」权限/)
  assert.doesNotMatch(await log('front', {}), /仅管理可见/)
  const manual = item.chapters.development
  assert.deepEqual(
    manual.map((b) => b.heading),
    ['范围', '原文', '逐条实现对照', '各角色澄清口径'],
  )
  assert.equal(manual[2].table.rows[0][3], '待验证')
  const start = Date.parse('2026-11-16T23:45:00+08:00')
  const event = { work: '后端 · 联调', output: '对照 | 结果', status: '已回填' }
  item.chapters.log = [
    { ...event, end: start + 3600000 },
    { ...event, start, end: start + 1800000 },
    { ...event, start: start - 60000, end: start - 55000 },
  ]
  const days = logDays([item])
  assert.deepEqual(logDays([item], [], { from: '2026-11-16', to: '2026-11-16' }), [days[1]])
  assert.deepEqual(logDays([item], [], { from: '2026-11-17' }), [days[0]])
  assert.deepEqual(
    days.map((d) => d[0]),
    ['2026-11-17', '2026-11-16'],
  )
  assert.equal(days[0][1][0][5], '—')
  assert.equal(days[1][1][0][5], '5 秒')
  assert.equal(days[1][1][1][0], '23:45 – 2026-11-17 00:15')
  assert.equal(days[1][1][1][5], '30 分钟')
  assert.ok(exportDocuments(data, item, 'log', 'md').text.includes('对照 \\| 结果'))
  assert.match(exportDocuments(data, item, 'log', 'html').text, /<th>时间段<\/th>/)
  const unsafe = '</title><img src=x onerror=alert(1)>\n![remote](https://example.invalid/)'
  item.title = unsafe
  manual[2].table.rows[0][1] = unsafe
  item.chapters.development[0].lines.push(['', unsafe])
  assert.doesNotMatch(exportDocuments(data, item, 'development', 'md').text, /<img|!\[remote/)
  assert.doesNotMatch(exportDocuments(data, null, null, 'html').text, /<img|<script/)
  const tech = { id, markdown: unsafe, route: 'service', revision: 2 }
  assert.equal(technicalExport(tech, 'md').text, unsafe)
  assert.doesNotMatch(technicalExport(tech, 'html').text, /<img/)
  const last = await row()
  accounts(root, (db) =>
    transact(join(root, 'projects', hash(scope)), scope, (store, s) => {
      shared(s, team(db, scope.projectNo).roles, 'product', ids.product, 'web', store).remove(
        id,
        removalStamp(s, id, last.stamp),
      )
    }),
  )
  assert.deepEqual(docs().items, [])
  assert.ok(docs('R1', overview).recentWork.every((e) => e.id !== id))
  console.log('PASS · 文档按版本鉴权、计划和自测、日志过滤、双格式导出及回收站隔离')
})
