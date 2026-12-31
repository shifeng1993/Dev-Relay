// One trusted CI binding per product and project version. No callback can
// select a workspace, publish a baseline, run commands or pass through logs.
import { timingSafeEqual } from 'node:crypto'
import { join } from 'node:path'
import { root, hash, check, load, scopeOf, transact } from './core.mjs'
import { accounts } from './accounts.mjs'
import { routes, repository, branch } from './routing.mjs'
import { validHead } from './git-context.mjs'
import { products, forProduct, keyOf, connections } from './baseline.mjs'

const bindings = new Map()
const bindingKey = (scope, product) => hash([scope, product || ''])
const states = ['running', 'success', 'failed', 'canceled']

export function ciHooks(file) {
  bindings.clear()
  if (!file) return null
  const input = load(file)
  check(Array.isArray(input) && input.length && input.length <= 2000, 'invalid_ci_config')
  const seen = new Set()
  const hooks = input.map((entry) => {
    const { projectNo, projectVersion, product = '', environment, token } = entry
    check(
      Object.keys(entry).every((k) =>
        ['projectNo', 'projectVersion', 'product', 'environment', 'token'].includes(k),
      ),
      'invalid_ci_config',
    )
    const scope = scopeOf(projectNo, projectVersion)
    const key = bindingKey(scope, product)
    check(
      typeof product === 'string' &&
        product.trim() === product &&
        /^[\p{L}\p{N} _.-]{0,40}$/u.test(product) &&
        typeof environment === 'string' &&
        /^[\p{L}\p{N}_.-]{1,64}$/u.test(environment) &&
        !bindings.has(key),
      'invalid_ci_config',
    )
    check(typeof token === 'string' && /^[\w-]{32,128}$/.test(token) && !seen.has(token), 'invalid_ci_config')
    seen.add(token)
    const binding = { scope, product, environment, slot: hash([key, environment]) }
    bindings.set(key, binding)
    return { binding, digest: Buffer.from(hash(token), 'hex') }
  })
  return async (req) => {
    const token = /^Bearer ([\w-]{32,128})$/.exec(req.headers.authorization ?? '')?.[1]
    const digest = Buffer.from(hash(token ?? ''), 'hex')
    const hook = hooks.find((h) => timingSafeEqual(h.digest, digest))
    check(hook, 'forbidden')
    let raw = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      raw += chunk
      check(raw.length <= 4096, 'too_large')
    }
    const data = JSON.parse(raw)
    check(
      data && Object.keys(data).sort().join(',') === 'branch,commit,repository,sequence,stage,status',
      'invalid_ci_event',
    )
    const { stage, sequence, commit, status } = data
    check(
      ['build', 'deploy'].includes(stage) &&
        Number.isSafeInteger(sequence) &&
        sequence > 0 &&
        validHead(commit) &&
        states.includes(status),
      'invalid_ci_event',
    )
    const repo = repository(data.repository),
      ref = branch(data.branch)
    const { scope, product, slot } = hook.binding
    return accounts(root, (db) => {
      const all = routes(db, scope.projectNo).filter((r) => r.projectVersion === scope.projectVersion)
      check(product ? products(all).includes(product) : !products(all).length, 'unmapped_product')
      const mapped = forProduct(all, product).find((r) => r.repository === repo && r.branch === ref)
      check(mapped, 'unmapped_source')
      const key = keyOf(scope, mapped)
      return transact(join(root, 'projects', hash(scope)), scope, (_, s) => {
        check(s.book, 'unmapped_source')
        const pool = ((s.ci ??= {})[slot] ??= {})
        const row = (pool[key] ??= {})
        const prev = row[stage]
        if (prev?.sequence > sequence) return { step: 'ignored' }
        if (prev?.sequence === sequence) {
          check(prev.commit === commit, 'ci_sequence_conflict')
          if (prev.status === status) return { step: 'unchanged' }
          if (status === 'running') return { step: 'ignored' }
          check(prev.status === 'running', 'ci_sequence_conflict')
        }
        const event = { sequence, commit, status, at: new Date().toISOString() }
        if(stage==='deploy'&&status==='success'&&row.live)
          event.previous={commit:row.live.commit,sequence:row.live.sequence}
        row[stage] = event
        if (status === 'success') row[stage === 'deploy' ? 'live' : 'built'] = event
        return { step: 'recorded', stage, status, sequence }
      })
    })
  }
}

export function tracked(s, p) {
  return bindings.has(bindingKey(s.scope, p.product))
}

// A task's implementation receipt wins. Unchanged services keep their pinned
// commit, even if a different product has already rolled forward.
export function combination(s, p, jobs, all, front) {
  const binding = bindings.get(bindingKey(s.scope, p.product))
  if (!binding) return
  const pool = s.ci?.[binding.slot] ?? {}
  const selected = forProduct(all, p.product)
  const byKey = new Map(selected.map((r) => [r.key, r]))
  const implementations = jobs.filter((j) => j.kind !== 'contract')
  const expected = new Map(implementations.map((j) => [j.route, j.result?.commit]))
  const required = new Set(front ? [front.route] : [...expected.keys(), ...(p.verifyOnly ?? [])])
  const edges =
    p.links ?? connections(selected).links.filter((e) => expected.has(e.from) && expected.has(e.to))
  // Follow only the current consumer's dependencies for its early notification.
  const visit = (route) => {
    for (const e of edges)
      if (e.from === route) {
        required.add(e.to)
        if (e.via) required.add(e.via)
      }
    for (const j of implementations)
      if (j.route === route)
        for (const key of j.after) {
          const dep = jobs.find((d) => d.key === key)
          if (dep) required.add(dep.route)
        }
  }
  for (const route of required) visit(route)
  const rows = [...required].sort().map((key) => {
    const r = byKey.get(key)
    const pin = p.basis?.find((b) => b.route === key)
    const reuse = !expected.has(key)
    const commit = reuse ? (pin ? pin.commit : r?.commit) : expected.get(key)
    const { deploy, live, build, built } = pool[key] ?? {}
    const current =
      !!r && !!commit && (!reuse || !pin || (r.commit === pin.commit && r.digest === pin.digest))
    const state = !current
      ? 'unverified'
      : deploy?.status === 'running'
        ? 'deploying'
        : deploy && deploy.status !== 'success'
          ? 'failed'
          : live?.commit === commit
            ? 'ready'
            : build?.commit === commit && ['failed', 'canceled'].includes(build.status)
              ? 'failed'
              : build?.commit === commit && build.status === 'running'
                ? 'building'
                : live
                  ? 'mismatch'
                  : 'pending'
    return {
      route: key,
      name: r?.alias || r?.repository.split('/').at(-1),
      commit,
      reuse,
      state,
      built: built?.commit,
      build,
      deploy,
      actual: live?.commit,
    }
  })
  const ready = rows.length > 0 && rows.every((r) => r.state === 'ready')
  const step = ready
    ? 'deployed'
    : rows.some((r) => r.state === 'failed')
      ? 'deployment_failed'
      : 'waiting_deployment'
  // Do not wake a consumer when only an unrelated pipeline or a later build changes.
  const stamp = hash([
    binding.slot,
    rows.map((r) => [r.route, r.commit, r.state, r.deploy?.sequence, r.actual]),
  ]).slice(0, 24)
  // Compare only this consumer's dependency closure to the last tested
  // deployment. A later pipeline build alone never invalidates a live rollout.
  const last=p.test?.deployment
  let recheck
  if(last?.stamp && last.environment===binding.environment && last.product===binding.product){
    const prior=new Map(last.rows.map(r=>[r.route,r]))
    const changed=[],unchanged=[]
    for(const r of rows){
      const old=prior.get(r.route)
      if(old && r.state==='ready' && r.actual===old.commit && r.deploy?.sequence===old.sequence){
        unchanged.push(r.route)
        continue
      }
      const reason=r.state!=='ready'?r.state:!old?'added':old.commit!==r.actual?'updated':
        r.deploy.previous && r.deploy.previous.commit!==r.actual?'restored':'redeployed'
      changed.push({route:r.route,reason,previous:old?.sequence,current:r.deploy?.sequence})
    }
    if(changed.length)recheck={previous:last.stamp,changed,unchanged}
  }
  return { product: binding.product, environment: binding.environment, ready, step, stamp, rows, recheck }
}

// Keep CI suggestions separate from the branch head and manually adopted
// baseline. Never adopt a later build from a different product or branch.
export function ciVersions(s, baselines) {
  return baselines.map((b) => {
    const binding = bindings.get(bindingKey(s.scope, b.product))
    if (!binding) return b
    const pool = s.ci?.[binding.slot] ?? {}
    return {
      ...b,
      environment: binding.environment,
      rows: b.rows.map((r) => {
        const { live, deploy, build } = pool[r.key] ?? {}
        const fresh = build?.status === 'success' && build.commit === r.latest
        const previous = r.previousBranch === r.branch ? r.previous : null
        const candidate = ['deleted', 'ambiguous', 'reconcile'].includes(r.status)
          ? null
          : fresh
            ? r.latest
            : (live?.commit ?? previous ?? null)
        return { ...r, ci: { candidate, actual: live?.commit, build, deploy } }
      }),
    }
  })
}
