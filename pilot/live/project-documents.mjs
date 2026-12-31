import { topicTitle } from './topic-labels.mjs'
import { requirementState } from './handbook.mjs'
import { acceptanceClauses } from './acceptance.mjs'
import { shared } from './book.mjs'
import { delivery } from './delivery.mjs'
import { routes as projectRoutes } from './routing.mjs'

const roles = {
  product: '产品',
  front: '前端',
  back: '后端',
  ui: '设计',
  devtest: '研发自测',
  pm: '项目负责人',
}
const actions = {
  compose: '更新需求',
  section: '修订需求',
  flow: '生成流程',
  prototype: '生成原型',
  accept: '确认原型',
  visual: '更新设计稿',
  ui_design: '更新 UI 设计稿',
  design_review: '复核设计变更',
  dependency: '复核关联需求',
  build_reassigned: '重新分派任务',
  remark: '添加标注',
  address: '处理标注',
  feedback: '反馈原型',
  comment: '添加标注',
  reply: '回复讨论',
  clarify: '补充澄清',
  deliver: '处理标注',
  ask: '登记问题',
  decide: '更新决策',
  consult: '提出问题',
  route: '分派澄清点',
  respond: '提供依据',
  answer_point: '答复标注',
  peer_ask: '发起跨岗位协作',
  peer_cancel: '撤回协作问题',
  peer_reply: '回复协作问题',
  peer_resume: '接续开发任务',
  review: '提交意见',
  approve: '确认需求',
  change: '提出变更',
  assign_change: '指定变更负责人',
  revert_change: '撤回变更',
  resolve_change: '核实变更',
  incremental: '分析变更影响',
  schedule: '制定开发计划',
  tech_save: '更新技术设计',
  tech_review: '评审技术设计',
  build_handoff: '交接任务',
  build_recover: '恢复任务',
  build_discard: '释放任务',
  build_seal: '封存开发成果',
  sync_offer: '提供联调版本',
  sync_accept: '接受联调版本',
  sync_repair: '退回联调版本',
  build_unit: '记录单项测试',
  build_result: '回填开发成果',
  contract_impact: '核对契约影响',
  verify: '记录自测结果',
  verify_for: '记录专项自测',
  browser_test: '回填浏览器证据',
  build_failure: '退回修复',
  build_diagnosis: '分析联调失败',
  restore_requirement: '恢复需求',
}
const progress = {
  proposed: '待制定开发计划',
  mapping_changed: '仓库映射已变化',
  development: '开发中',
  selftest: '待研发自测',
  missing_devtest: '待安排自测人员',
  tested: '研发自测通过',
  waiting_deployment: '等待部署',
  deployment_failed: '部署失败',
}
const work = {
  ready: '待领取',
  busy: '进行中',
  waiting: '等待依赖',
  reported: '已回填',
  no_member: '待安排人员',
  design_changed: '设计待核对',
  asking: '等待答复',
  resumable: '可接续',
  peer_stale: '答复待复核',
  gap: '待补充',
}
const deploy = {
  ready: '已就绪',
  deploying: '部署中',
  failed: '失败',
  building: '构建中',
  mismatch: '版本不一致',
  pending: '等待部署',
  unverified: '待核实',
}
const outcome = { passed: '通过', failed: '未通过', blocked: '阻塞' }
const block = (heading, ...lines) => ({
  heading,
  lines: lines.filter(([, text]) => typeof text === 'string' && text.trim()),
})
// Match the signed-in account before formatting. Never compare display names for ownership.
function authors(db, who) {
  const name = db.prepare('SELECT name FROM directory_people WHERE staff=?')
  const labels = new Map(),
    used = new Set(['系统', 'Git 推送'])
  return (staff) => {
    if (!staff) return { actor: '系统', mine: false }
    if (!labels.has(staff)) {
      const base = name.get(staff)?.name?.trim() || '项目成员'
      let label = base,
        n = 1
      while (used.has(label)) label = base + ' (' + ++n + ')'
      labels.set(staff, label)
      used.add(label)
    }
    return { actor: labels.get(staff), mine: staff === who }
  }
}
const adminActions = {
  create: '创建版本',
  routes: '更新仓库与分支',
  permissions: '调整角色权限',
  team: '更新成员与角色',
  tech_template: '更新接口设计模板',
  baseline: '更新版本基线',
}
const permissions = {
  team: '成员与授权',
  version: '项目版本',
  routes: '仓库与分支',
  norms: '知识库文档',
  implementation: '代码资料',
  capture: 'Agent 采集',
  upload: '上传文档',
}
function permissionSummary(detail) {
  return detail?.replace(/(\w+) ([+-])(\w+)/g, (raw, role, sign, key) =>
    Object.hasOwn(roles, role) && Object.hasOwn(permissions, key)
      ? roles[role] + ' · ' + (sign === '+' ? '授予' : '撤销') + '「' + permissions[key] + '」权限'
      : raw,
  )
}

function knowledgeChange(e, live, aliases) {
  const r = e.record ?? {}
  const related = (r.touched ?? []).map((t) => t.id).filter((id) => live.has(id))
  const source = r.invalidated || r.capture || r
  const output = [
    r.baseline,
    r.copiedFrom && '复制自 ' + r.copiedFrom.version + ' 修订 ' + r.copiedFrom.revision,
    r.invalidated &&
      (r.invalidated.incomplete ? '变更清单不完整，暂停本分支引用' : '文件有改动，暂停相关引用'),
    aliases.get(source.repository),
    source.branch,
    !r.baseline && (source.commit || source.head)?.slice(0, 12),
    (r.changed ?? r.topics ?? []).map(topicTitle).join('、'),
    related.length && '复核 ' + related.join('、'),
  ]
    .filter(Boolean)
    .join(' · ')
  return {
    area: '项目知识库',
    related,
    work:
      e.op === 'retire'
        ? '移除失效引用'
        : (e.id === 'norms' ? '知识库文档' : '代码资料') + ' · 修订 ' + e.revision,
    output: output || '—',
    status: r.invalidated ? '待复核' : '已更新',
  }
}

// Use only public summaries and explicitly selected metadata. A claim interval is
// elapsed time, not billable effort. Never infer its start from an adjacent event.
function logs(book, rows, author, audit, aliases, collect) {
  const changes = []
  const live = new Set([...book.sections, ...(book.boards ?? [])].map((row) => row.id))
  const standalone = new Set((book.designs ?? []).filter((d) => !d.requirement).map((d) => d.id))
  const groups = new Map(rows.map((row) => [row.id, []]))
  function add(entry, id) {
    if (collect) collect(entry, id)
    else if (id) groups.get(id).push(entry)
    else changes.push(entry)
  }
  const seen = new Set()
  const checks = new Map()
  for (const e of book.journal) {
    const { id, op, receipt, role, revision } = e
    const end = Date.parse(e.time)
    if (!Number.isFinite(end) || (receipt && seen.has(receipt))) continue
    if (receipt) seen.add(receipt)
    const by =
      role === 'push' && e.employeeNo === 'git' ? { actor: 'Git 推送', mine: false } : author(e.employeeNo)
    if (op === 'knowledge' || op === 'retire') {
      add({ ...by, end, ...knowledgeChange(e, live, aliases) })
      continue
    }
    const unlinked = op === 'ui_design' && standalone.has(id)
    if (!Object.hasOwn(actions, op) || (!groups.has(id) && !unlinked)) continue
    const r = e.record ?? {}
    // A single integration check can also emit diagnostic, browser and repair events.
    const ref =
      op === 'build_diagnosis'
        ? r.response?.receipt
        : op === 'build_failure'
          ? r.verification
          : op === 'browser_test'
            ? r.receipt
            : null
    const check = ref && checks.get(ref)
    if (check && check.id === id) {
      if (op === 'build_failure') check.entry.work += '，已退回修复'
      if (op === 'browser_test') check.entry.output += ' · 浏览器证据'
      continue
    }
    const start = e.claimedAt ?? r.claimedAt
    let detail = actions[op],
      output = '',
      status = '已记录'
    if (op === 'ui_design') {
      output = r.title + ' · v' + revision
      status = '已更新'
    } else if (op === 'sync_offer' || op === 'sync_accept' || op === 'sync_repair') {
      output = '第 ' + r.round + ' 轮 · ' + r.version.slice(0, 12)
      status = op === 'sync_repair' ? '待修复' : op === 'sync_offer' ? '待核对' : '已确认'
    } else if (op === 'build_result') {
      detail = r.summary || detail
      output = [r.source, r.commit !== '-' && r.commit?.slice(0, 10)].filter(Boolean).join(' · ')
      status = r.kind === 'contract' ? '已发布' : '已回填'
    } else if (op === 'verify' || op === 'verify_for') {
      detail = r.summary || detail
      output = [r.build, r.source].filter(Boolean).join(' · ')
      status = outcome[r.result] || status
    } else if (op === 'build_unit') {
      status = outcome[r.result] || status
      output = '通过 ' + r.passed + ' 项，失败 ' + r.failed + ' 项'
    } else if (op === 'flow' || op === 'prototype') {
      output = r.pages?.length ? r.pages.map((p) => p.title).join('、') : r.title
      status = '已生成'
    } else if (op === 'compose' || op === 'section') {
      detail = r.goal || detail
      output = revision ? '需求第 ' + revision + ' 版' : '需求正文'
      status = '已更新'
    } else if (op === 'schedule') {
      output = '开发计划'
      status = '已制定'
    } else if (op === 'tech_save') {
      output = '技术设计 v' + r.revision
      status = '已保存'
    } else if (op === 'review') {
      output = r.analysis
      status = r.result === 'block' ? '有分歧' : '已评审'
    } else if (['answer_point', 'resolve_change', 'respond', 'peer_reply'].includes(op)) {
      output = r.answer || r.source
      status = r.result === 'gap' || r.state === 'gap' ? '待补充' : '已答复'
    } else if (op === 'approve' || op === 'accept') status = '已确认'
    else if (op === 'build_handoff') status = '已交接'
    else if (op === 'peer_ask') status = '待答复'
    else if (op === 'build_failure') status = '待修复'
    const entry = {
      ...by,
      end,
      start: Number.isFinite(start) && start <= end ? start : undefined,
      work: (roles[role] || '项目') + ' · ' + detail,
      output: output || '—',
      status,
    }
    if (unlinked) add({ ...entry, area: 'UI 设计稿' })
    else add(entry, id)
    if (op === 'verify' && receipt) checks.set(receipt, { id, entry })
  }
  for (const { actor, at, action, detail } of audit) {
    if (!Object.hasOwn(adminActions, action) || !Number.isFinite(Date.parse(at))) continue
    add({
      ...author(actor),
      end: Date.parse(at),
      area: '项目管理',
      work: adminActions[action],
      output: (action === 'permissions' ? permissionSummary(detail) : detail) || '—',
      status: '已更新',
    })
  }
  return { groups, changes }
}

// Keep references until related check and repair events have been merged.
export function recentWork(db, book, who, audit) {
  const latest = []
  logs(book, [...book.sections, ...(book.boards ?? [])], authors(db, who), audit, new Map(), (entry, id) => {
    const time = entry.start ?? entry.end
    let index = latest.findIndex((row) => time >= row.time)
    if (index < 0) index = latest.length
    if (index >= 5) return
    latest.splice(index, 0, { entry, id, time })
    if (latest.length > 5) latest.pop()
  })
  return latest.map(({ entry, id, time }) => ({
    ...(id ? { id } : { area: entry.area }),
    time,
    actor: entry.actor,
    work: entry.work.slice(0, 120),
    status: entry.status,
  }))
}

function interaction(row) {
  const p = row.prototype
  if (!p) return []
  const pages = new Map(p.pages?.map((page) => [page.id, page.title]))
  const targets = { back: '返回上一页', download: '模拟下载', restart: '重新开始', again: '保留历史并重来' }
  const lines = (p.pages ?? []).map((page) => {
    const paths = page.actions.map((a) => {
      const condition = a.when ? '（' + a.when.field + ' = ' + a.when.equals + '）' : ''
      return a.label + condition + ' → ' + (pages.get(a.to) ?? targets[a.op] ?? a.op)
    })
    return [page.title, paths.join('\n') || (p.note === page.hint && row.requirementText ? '' : page.hint)]
  })
  return [
    block(
      '原型交互 · v' + p.version + (p.accepted ? ' · 已确认' : ' · 讨论中'),
      ['说明', !row.requirementText && p.note],
      ['字段', p.fields?.join('、')],
      ['操作', p.actions?.join('、')],
      ...lines,
    ),
  ]
}

// Preserve source numbers (including gaps) in a numbered PRD. A row with
// several sentences still belongs to one clause. Keep unnumbered prose intact
// in the original quote, and use the acceptance splitter for its comparison.
function sourceRows(row) {
  const original = row.requirementText?.trim()
  if (original) {
    const parts = original.split(/\n(?=[ \t]*\d{1,5}(?:[、)）]|\.(?!\d)))/u)
    const numbered = parts.map((part) => part.trim().match(/^(\d{1,5})(?:[、)）]|\.(?!\d))\s*([\s\S]+)/u))
    if (numbered.every(Boolean)) return numbered.map(([, number, text]) => [number, text])
  }
  return acceptanceClauses(original || row.acceptance || '').map((text, i) => [String(i + 1), text])
}

function chapters(row, plan, names, days) {
  const jobs = plan?.jobs ?? []
  const task = (j) =>
    [
      names.get(j.route),
      { front: '前端实现', back: '后端实现', contract: '接口契约' }[j.kind] || roles[j.role],
    ]
      .filter(Boolean)
      .join(' · ')
  const cases = plan?.selfTest?.cases ?? []
  const audit = plan?.test?.audit
  const evidence = new Map(audit?.assertions?.map((a) => [a.caseId, a]))
  const verdicts = new Map(
    ['passed', 'failed', 'blocked'].flatMap((k) => (audit?.[k] ?? []).map((id) => [id, k])),
  )
  const results = new Map(
    cases.map((c) => {
      const status = verdicts.get(c.caseId)
      const proof = evidence.get(c.caseId)
      return [c.expected, { ...c, status, proof }]
    }),
  )
  const status = plan ? progress[plan.status] : row.state || '待整理'
  const scope = block(
    '范围',
    ['目标', row.goal || row.prototype?.title || row.title],
    ['边界', row.boundary],
    ['验收条件', row.acceptance],
  )
  if (jobs.length)
    scope.table = {
      columns: ['组', '任务', '内容', '状态'],
      rows: jobs.map((j) => [roles[j.role] || '研发', task(j), j.focus || '—', work[j.status] || '待核实']),
    }
  const source = block('原文', ['', row.requirementText || '暂无 PRD 原文'])
  source.quote = true

  // The original text and acceptance criteria have separate provenance.
  // Never spread a requirement-level commit or a successful run over unmatched clauses.
  const clauses = sourceRows(row)
  const comparison = block('逐条实现对照')
  if (clauses.length) {
    comparison.table = {
      columns: ['条', row.requirementText ? 'PRD 要求' : '验收条件', '做了什么 / 怎么做', '还差什么'],
      rows: clauses.map(([number, text]) => {
        const c = results.get(text.replace(/[。；;]+$/u, '').trim()),
          proof = c?.proof
        const detail = proof
          ? ['实测 · ' + proof.actual, '依据 · ' + proof.ref].join('\n')
          : c
            ? '验证方式 · ' + c.action
            : '暂无逐条回填'
        const gap =
          { passed: '本条验证通过', failed: '需修复并复验', blocked: '验证受阻' }[c?.status] ||
          (c ? '待验证' : jobs.length ? '待关联实现与验证依据' : '待补充实现方案')
        return [number, text, c ? detail + '\n' + c.caseId : detail, gap]
      }),
    }
  } else comparison.lines.push(['', '暂无可对照条目'])
  for (const b of interaction(row))
    comparison.lines.push(...b.lines.map(([key, text]) => [b.heading + ' · ' + key, text]))
  for (const d of row.decisions ?? [])
    if (['confirmed', 'standard', 'linked'].includes(d.status))
      comparison.lines.push(['已确认 · ' + d.topic, d.value])
  for (const j of jobs)
    if (j.result)
      comparison.lines.push([
        '需求级回填 · ' + task(j),
        [j.result.summary, j.result.source, j.result.commit !== '-' && j.result.commit]
          .filter(Boolean)
          .join('\n'),
      ])

  const questions = new Map()
  function add(role, question) {
    const name = roles[role] || '待分派'
    if (!questions.has(name)) questions.set(name, new Set())
    questions.get(name).add(question)
  }
  for (const topic of row.unresolved ?? []) {
    const requests = row.agenda?.filter((q) => q.topic === topic).flatMap((q) => q.requests) ?? []
    const consult = row.consults?.find((q) => q.topic + ' · ' + q.question === topic)
    if (requests.length) for (const q of requests) add(q.role, q.text || topic)
    else add(consult?.role || (topic.startsWith('原型') ? 'product' : null), topic)
  }
  for (const t of row.pending ?? []) add(t.role, '待补充意见')
  for (const t of row.notes ?? []) if (t.result === 'block') add(t.role, t.analysis)
  for (const t of row.unassigned ?? []) add(t.role, '待重新分派')
  const clarification = block(
    '各角色澄清口径',
    ...[...questions].map(([name, values]) => [name, [...values].join('\n')]),
  )
  if (!clarification.lines.length) clarification.lines.push(['', '暂无待确认事项'])
  const development = [scope, source, comparison, clarification]

  const integration = [
    block(
      '联调结论',
      ['进度', status],
      ['候选构建', plan?.build],
      ['结论', plan?.test ? outcome[plan.test.result] : '暂无当前构建的联调结论'],
      ['实测', plan?.test?.summary],
      ['依据', plan?.test?.source],
    ),
  ]
  for (const j of jobs)
    if (j.lastFailure && !j.result)
      integration.push(
        block(
          '上次联调未通过',
          ['待复验', task(j)],
          ['历史构建', j.lastFailure.build],
          ['实测', j.lastFailure.summary],
          ['依据', j.lastFailure.source],
        ),
      )
  const verification = block(
    '核验记录',
    ...[...results.values()].map(({ caseId, expected, status, proof }, i) => [
      '第 ' + (i + 1) + ' 条 · ' + (outcome[status] || '待验证'),
      [expected, proof?.actual, proof?.ref, caseId].filter(Boolean).join('\n'),
    ]),
  )
  if (verification.lines.length) integration.push(verification)
  const changes = block(
    '接口与提交',
    ...jobs.flatMap((j) => [
      [
        task(j),
        [
          work[j.status],
          j.result?.summary || j.focus,
          j.result?.source,
          j.result?.commit && j.result.commit !== '-' && '提交 ' + j.result.commit,
        ]
          .filter(Boolean)
          .join('\n'),
      ],
      ...(j.result?.interfaces ?? []).flatMap((i) => [
        [i.method, i.path],
        ...[
          ['请求', i.request],
          ['响应', i.response],
        ].map(([label, fields]) => [
          label,
          Object.entries(fields ?? {})
            .map(([name, type]) => name + ' · ' + type)
            .join('、'),
        ]),
      ]),
    ]),
  )
  if (changes.lines.length) integration.push(changes)
  const remaining = block(
    '遗留事项',
    ...jobs.filter((j) => j.status !== 'reported').map((j) => [task(j), work[j.status] || '待核实']),
    ...[...results.values()]
      .filter((c) => c.status !== 'passed')
      .map((c) => [outcome[c.status] || '待验证', c.expected]),
    ...(questions.size ? clarification.lines : []),
  )
  if (remaining.lines.length) integration.push(remaining)
  const testing = [...results.values()].map(({ caseId, action, expected, status: result, proof }, i) => {
    return block(
      '验收点 ' + (i + 1) + ' · ' + (outcome[result] || '待验证'),
      ['编号', caseId],
      ['预期', expected],
      ['验证方式', action],
      ['实测', proof?.actual],
      ['证据', proof?.ref],
    )
  })
  for (const t of row.devTests ?? [])
    testing.push(
      block(
        (t.caseId === 'integration' ? '联调' : t.caseId) +
          ' · ' +
          (t.caseId === 'integration' && t.state === '当前记录' && t.build !== plan?.build
            ? '历史构建'
            : t.state),
        ['构建', t.build],
        ['结果', outcome[t.result]],
        ['记录', t.summary],
        ['依据', t.source],
      ),
    )
  const handover = [
    block(
      '交付准备',
      ['当前进度', plan ? progress[plan.status] : '待确认需求'],
      ['产品', plan?.product],
      ['候选构建', plan?.build],
      ['自测结论', plan?.test && (outcome[plan.test.result] || '未通过')],
    ),
    ...jobs
      .filter((j) => j.result)
      .map((j) =>
        block(
          task(j),
          ['成果', j.result.summary],
          ['提交', j.result.commit !== '-' && j.result.commit],
          ['依据', j.result.source],
        ),
      ),
    ...(plan?.deployment?.rows ?? []).map((r, i) =>
      block(
        names.get(r.route) || '组件 ' + (i + 1),
        ['部署状态', deploy[r.state]],
        ['候选提交', r.commit],
        ['运行提交', r.actual],
      ),
    ),
  ]
  return {
    development,
    integration,
    testing,
    handover,
    log: days ?? [],
  }
}

export function projectDocuments(db, s, team, who, id, audit = []) {
  const doc = shared(s, team, undefined, who).snapshot()
  const all = [...doc.sections, ...doc.boards]
  const rows = id ? all.filter((r) => r.id === id) : all
  const { plans, routes } = doc.sections.some((r) => r.confirmed)
    ? delivery(db, s, team, who, id)
    : {
        plans: [],
        routes: projectRoutes(db, s.scope.projectNo).filter(
          (r) => r.projectVersion === s.scope.projectVersion,
        ),
      }
  const byId = new Map(plans.map((p) => [p.id, p]))
  const names = new Map(routes.map((r) => [r.key, r.alias]))
  const aliases = new Map(routes.map((r) => [r.repository, r.alias || r.repository.split('/').at(-1)]))
  const { groups, changes } = logs(s.book, rows, authors(db, who), audit, aliases)
  return {
    ...s.scope,
    title: doc.title,
    edition: doc.edition,
    changes: id ? changes.filter((e) => e.related?.includes(id)) : changes,
    items: rows.map((row, index) => ({
      number: id ? all.indexOf(row) + 1 : index + 1,
      id: row.id,
      title: row.title || row.prototype?.title || row.id,
      state: requirementState(row),
      progress: progress[byId.get(row.id)?.status],
      revision: row.revision,
      chapters: chapters(row, byId.get(row.id), names, groups.get(row.id)),
    })),
  }
}
