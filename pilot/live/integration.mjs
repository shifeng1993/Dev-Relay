// A read-only projection. Published fields, pinned code and live observations are separate evidence.
import { hash } from './common.mjs'
import { connections, forProduct } from './baseline.mjs'

const signature = (e) => e.method + ' ' + e.path.replace(/:\w+|\{\w+\}/g, ':')
const short = (v) => hash(v).slice(0, 24)
const label = (r) => r?.alias || r?.repository.split('/').at(-1) || '未识别服务'

// Include only this consumer's providers in watch cursors. A sibling's state
// change must not wake every front-end agent on the same project.
export function providers(t, jobs) {
  const contracts = new Set(
    jobs.filter((j) => j.kind === 'contract' && t.after.includes(j.key)).map((j) => j.route),
  )
  return jobs
    .filter((j) => j.kind === 'back' && (contracts.has(j.route) || t.after.includes(j.key)))
    .map((j) => {
      const dep = jobs.find((c) => c.route === j.route && c.kind === 'contract' && t.after.includes(c.key))
      return {
        route: j.route,
        contract: dep?.status === 'reported' ? 'reported' : 'pending',
        receipt: dep?.result?.receipt,
        implementation: j.status === 'reported' ? 'reported' : 'pending',
        commit: j.result?.commit,
      }
    })
}
function compare(api, actual) {
  const issues = []
  for (const part of ['request', 'response'])
    for (const [name, expected] of Object.entries(api[part] ?? {})) {
      const observed = Object.hasOwn(actual?.[part] ?? {}, name) ? actual[part][name] : undefined
      if (observed !== expected)
        issues.push({
          field: part + '.' + name,
          expected,
          observed,
          issue: !observed
            ? 'unknown'
            : observed.replace('?', '') === expected.replace('?', '')
              ? 'optional'
              : 'type',
        })
    }
  return issues
}
export function integration(plan, t, jobs, all, preview) {
  const selected = forProduct(all, plan.product)
  const byKey = new Map(selected.map((r) => [r.key, r]))
  const { links } = connections(selected)
  const routes = links.filter((e) => e.from === t.route)
  const planned = (plan.links ?? []).filter((e) => e.from === t.route)
  const providerList = providers(t, jobs)
  const front = jobs.find((j) => j.key === t.key)
  const client = byKey.get(t.route)
  const rows = []
  const add = (route, api, source, edge) => {
    const repo = byKey.get(route)
    const job = providerList.find((j) => j.route === route)
    const reused = source === 'reuse'
    const pin = plan.basis?.find((r) => r.route === route)
    const commit = reused ? pin?.commit : job?.commit
    const current = !!commit && repo?.commit === commit && (!reused || repo.digest === pin?.digest)
    const found =
      api && current ? repo.facts?.provides.filter((e) => signature(e) === signature(api)) : undefined
    const definition = found?.length === 1 ? found[0] : undefined
    const issues = api && definition ? compare(api, definition) : []
    const via = byKey.get(edge?.via)
    const gatewayPin = edge?.via && plan.basis?.find((r) => r.route === edge.via)
    const gatewayChanged =
      gatewayPin && (!via?.commit || gatewayPin.commit !== via.commit || gatewayPin.digest !== via.digest)
    const clientChanged = front?.result && front.result.commit !== client?.commit
    const declared = source === 'published' || reused
    const state = !declared
      ? job?.contract === 'reported'
        ? 'missing_schema'
        : 'await_contract'
      : !commit
        ? reused
          ? 'recheck'
          : 'await_code'
        : !current || gatewayChanged || clientChanged
          ? 'recheck'
          : !definition
            ? 'unverified'
            : issues.some((i) => i.issue !== 'unknown')
              ? 'conflict'
              : issues.length
                ? 'unverified'
                : !edge
                  ? 'check_path'
                  : 'candidate'
    const path = edge?.path
    rows.push({
      route,
      service: label(repo),
      source,
      state,
      commit,
      method: api?.method,
      path: api?.path,
      clientPath: path,
      via: via && label(via),
      gatewayCommit: via?.commit,
      gatewayRoute: edge?.via,
      request: api?.request,
      response: api?.response,
      issues,
    })
  }
  for (const provider of providerList) {
    const apiList = preview.apis.filter((a) => a.route === provider.route)
    if (!apiList.length) add(provider.route, null, 'missing')
    for (const api of apiList) {
      const matching = routes.filter((e) => e.to === api.route && signature(e.contract) === signature(api))
      if (!matching.length) add(api.route, api, api.source)
      else for (const edge of matching) add(api.route, api, api.source, edge)
    }
  }
  for (const edge of planned.filter((e) => plan.verifyOnly?.includes(e.to))) {
    const current = routes.find(
      (e) =>
        e.to === edge.to &&
        e.via === edge.via &&
        e.method === edge.method &&
        e.path === edge.path &&
        signature(e.contract) === signature(edge.contract),
    )
    add(edge.to, edge.contract, 'reuse', current)
  }
  const scope = {
    plan: plan.id,
    key: t.key,
    front: label(client),
    frontCommit: front?.result?.commit,
    clientIndex: client?.digest,
    clientHead: client?.commit,
    showcaseStamp: preview.stamp,
    previous: preview.previous,
    changes: preview.changes,
    rows,
  }
  return {
    ...scope,
    stamp: short(scope),
    mode: 'review',
    guide:
      '只对 candidate 逐项核对测试环境和真实请求。正式契约与模拟字段有差异时先核对调用方，缺失字段不代表已删除。未发布的接口继续模拟。静态分析与浏览器字段检查不作为自测通过凭证。',
  }
}
