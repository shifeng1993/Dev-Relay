// Only isolated assertions can identify an implementation. Never parse log prose
// as instructions or use the order of jobs to choose between multiple services.
import {check} from './common.mjs'

export function parseChecks(raw) {
  check(typeof raw === 'string' && raw.length <= 8192, 'invalid_checks')
  let checks
  try { checks = JSON.parse(raw) } catch { throw Error('invalid_checks') }
  check(Array.isArray(checks) && checks.length > 0 && checks.length <= 24, 'invalid_checks')
  const entries = checks.map(item => {
    check(item && typeof item === 'object' && !Array.isArray(item) &&
      typeof item.caseId === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(item.caseId), 'invalid_checks')
    if (item.layer === 'integration' || item.layer === 'environment') {
      check(Object.keys(item).length === 2, 'invalid_checks')
      return {caseId:item.caseId, layer:item.layer}
    }
    check((item.layer === 'api' || item.layer === 'request') && Object.keys(item).length === 4 &&
      typeof item.route === 'string' && typeof item.commit === 'string', 'invalid_checks')
    return {caseId:item.caseId, layer:item.layer, route:item.route, commit:item.commit}
  })
  return entries.sort((a,b) => {
    const left = JSON.stringify(a), right = JSON.stringify(b)
    return left < right ? -1 : left > right ? 1 : 0
  })
}

export function diagnose(jobs, checks) {
  const targets = new Set()
  let uncertain = false
  for (const item of checks) {
    if (!Object.hasOwn(item,'route')) {
      uncertain = true
      continue
    }
    const job = jobs.find(j => j.kind !== 'contract' && j.route === item.route)
    check(job && job.result.commit === item.commit, 'stale_evidence')
    check(job.kind === (item.layer === 'api' ? 'back' : 'front'), 'invalid_checks')
    targets.add(job)
  }
  if (uncertain) return {reason:'unattributed'}
  if (targets.size !== 1) return {reason:'multiple_targets'}
  const [job] = targets
  if ((job.autoRepairs ?? 0) >= 2) return {reason:'repair_limit'}
  return {job}
}
