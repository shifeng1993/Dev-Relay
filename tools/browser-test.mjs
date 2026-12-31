// Runs in the authorized test host only. The Hub supplies no URLs, selectors, commands or scripts.
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { collector, observe } from './network-check.mjs'

const requireCondition = (ok, code = 'browser_incomplete') => {
  if (!ok) throw Error(code)
}
export function chooseTool(names) {
  const available = new Set(names)
  if (
    ['take_snapshot', 'click', 'list_network_requests', 'get_network_request', 'list_console_messages'].every(
      (n) => available.has(n),
    )
  )
    return 'chrome-devtools-mcp'
  if (available.has('agent-browser')) return 'agent-browser'
  if (available.has('playwright')) return 'playwright'
  return null
}

async function launch() {
  const local = createRequire(resolve('package.json'))
  let chromium
  for (const name of [
    'playwright',
    '@playwright/test',
    'playwright-core',
    './web/node_modules/playwright-core',
  ]) {
    try {
      chromium = local(name).chromium
      if (chromium) break
    } catch {}
  }
  if (!chromium) {
    try { chromium = createRequire(import.meta.url)('../web/node_modules/playwright-core').chromium } catch {}
  }
  requireCondition(chromium, 'browser_unavailable')
  const executablePath =
    process.env.CHROME_PATH ||
    [
      chromium.executablePath(),
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
        .filter(Boolean)
        .flatMap((p) => [
          resolve(p, 'Google/Chrome/Application/chrome.exe'),
          resolve(p, 'Microsoft/Edge/Application/msedge.exe'),
        ]),
    ].find((p) => existsSync(p))
  requireCondition(executablePath, 'browser_unavailable')
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(?:PATH|HOME|TEMP|TMP|TMPDIR|USERPROFILE|LOCALAPPDATA|SYSTEMROOT|WINDIR|LANG|DISPLAY|XDG_RUNTIME_DIR)$/i.test(
        key,
      ),
    ),
  )
  return chromium.launch({ executablePath, env })
}
async function onPage(page, plan, origin, drive) {
  let errors = 0
  const error = () => errors++
  const consoleMessage = (m) => {
    if (m.type() === 'error') error()
  }
  const stop = observe(page, plan, origin)
  page.on('console', consoleMessage)
  page.on('pageerror', error)
  let rows, passed
  try {
    passed = await drive(page, plan)
  } finally {
    page.off('console', consoleMessage)
    page.off('pageerror', error)
    rows = (await stop()).rows
  }
  return { rows, errors, passed }
}

// Dedicated tool session, opened on a blank tab by the host. Refuse partial or unknown tool output.
async function agentBrowser(ab, plan, origin, drive) {
  const c = collector(plan, origin)
  const requests = async () => (await ab('network', 'requests')).requests
  requireCondition((await requests()).length === 0, 'browser_session_not_empty')
  const passed = await drive(ab, plan)
  const list = await requests()
  requireCondition(Array.isArray(list) && list.length <= 5000)
  for (const req of list) {
    const match = c.select(req.method, req.url)
    if (!match) continue
    const detail = await ab('network', 'request', req.requestId)
    requireCondition(
      detail.url === req.url && detail.method === req.method && detail.requestId === req.requestId,
    )
    const postData = detail.postData === undefined ? undefined : { text: detail.postData }
    const content = /json/i.test(detail.mimeType) ? { text: detail.responseBody } : undefined
    c.add(match, { method: req.method, postData }, { status: detail.status, content })
  }
  const { messages } = await ab('console')
  const { errors } = await ab('errors')
  requireCondition(Array.isArray(messages) && Array.isArray(errors))
  return {
    rows: c.result().rows,
    passed,
    errors: errors.length + messages.filter((m) => m.type === 'error').length,
  }
}
async function devTools(cd, plan, origin, drive) {
  const c = collector(plan, origin)
  const read = async (name, args = {}) => {
    const out = await cd(name, args)
    requireCondition(!out.isError && out.content?.length === 1 && typeof out.content[0].text === 'string')
    return out.content[0].text
  }
  const list = async () => read('list_network_requests', { pageSize: 500 })
  const before = await list()
  requireCondition(
    /^## Network requests\n(?:No requests found\.|<no (?:network )?requests found>)$/i.test(before.trim()),
    'browser_session_not_empty',
  )
  const passed = await drive(cd, plan)
  const network = await list()
  const items = [...network.matchAll(/^reqid=(\d+) (\S+) (\S+) \[.*\]$/gm)]
  const total = network.match(/Showing 1-\d+ of (\d+) \(Page 1 of 1\)/)
  requireCondition(total && Number(total[1]) === items.length)
  for (const [, id, method, url] of items) {
    const match = c.select(method, url)
    if (!match) continue
    const text = await read('get_network_request', { reqid: Number(id) })
    requireCondition(text.startsWith('## Request ' + url + '\n'))
    const status = Number(text.split('\n')[1].match(/^Status: (\d+)/)?.[1])
    const body = text.match(/\n### Request Body\n([\s\S]*?)\n### Response Headers\n/)
    const json = /\n- content-type:[^\n]*json/i.test(
      text.split('\n### Response Body\n')[0].split('\n### Response Headers\n')[1] ?? '',
    )
    const content = json ? { text: text.split('\n### Response Body\n')[1] } : undefined
    c.add(match, { method, postData: body ? { text: body[1] } : undefined }, { status, content })
  }
  const log = await read('list_console_messages', { types: ['error'] })
  const errors = log.trim() === '## Console messages\n<no console messages found>' ? 0 : 1
  return { rows: c.result().rows, passed, errors }
}

export async function runBrowser(options) {
  const { id, call, openSession } = options
  const plan = await call('browser', { id })
  if (plan.step !== 'run') return plan
  const session = await openSession?.()
  try {
    return await execute(plan, { ...options, ...session })
  } finally {
    await session?.close?.()
  }
}

async function execute(plan, { id, call, origin, drive, deployed, page, agent, devtools, confirmApi }) {
  requireCondition(
    typeof origin === 'string' && /^https?:\/\//.test(origin) && new URL(origin).origin === origin,
    'invalid_origin',
  )
  // The trusted deployment reader must be independent of the proposed commits.
  async function verify() {
    let actual
    if (deployed) actual = await deployed()
    else {
      requireCondition(plan.deployment?.ready, 'deployment_reader_required')
      // Reload before driving and before submission. The server checks once
      // more in the same transaction that records the evidence.
      const latest = await call('browser', { id })
      requireCondition(
        latest.step === 'run' && latest.deployment?.ready && latest.stamp === plan.stamp,
        'stale_deployment',
      )
      actual = Object.fromEntries(latest.deployment.rows.map((r) => [r.route, r.actual]))
    }
    const found = {}
    for (const [key, commit] of Object.entries(plan.targets)) {
      requireCondition(actual && Object.hasOwn(actual, key) && actual[key] === commit, 'stale_deployment')
      found[key] = actual[key]
    }
    return found
  }
  await verify()
  const tool = page
    ? 'playwright'
    : chooseTool([...(devtools?.tools ?? []), ...(agent ? ['agent-browser'] : []), 'playwright'])
  // A thrown assertion/timeout is not an isolated code failure. Keep details local.
  const scenario = async (...args) => {
    try {
      return await drive(...args)
    } catch {
      return undefined
    }
  }
  let result, browser
  try {
    if (tool === 'chrome-devtools-mcp') result = await devTools(devtools.call, plan, origin, scenario)
    else if (tool === 'agent-browser') result = await agentBrowser(agent, plan, origin, scenario)
    else {
      if (!page) {
        browser = await launch()
        page = await browser.newPage({ serviceWorkers: 'block' })
      }
      result = await onPage(page, plan, origin, scenario)
    }
  } finally {
    await browser?.close()
  }
  const { rows, passed, errors } = result
  if (confirmApi)
    for (const [i, r] of rows.entries()) {
      if (
        r.state === 'mismatch' &&
        r.issues.every((x) => x.field.startsWith('response.')) &&
        plan.rows[i].source !== 'reuse' &&
        (await confirmApi(plan.rows[i], r.issues)) === true
      )
        r.apiConfirmed = true
    }
  // Structured driver results are emitted by the host's actual assertions.
  // A legacy boolean alone cannot satisfy individual acceptance criteria.
  const assertions = Array.isArray(passed) ? passed : undefined
  const evidence = {
    assertions,
    stamp: plan.stamp,
    tool,
    deployed: await verify(),
    rows,
    errors,
    business: assertions ? (assertions.some(a=>a.result==='failed') ? 'failed' : assertions.some(a=>a.result==='blocked') ? 'blocked' : 'passed') : passed === true ? 'passed' : passed === false ? 'failed' : 'blocked',
  }
  return call('browser', { id, evidence: JSON.stringify(evidence) })
}

// No background process. While this session lives, watch the existing Hub
// queue and repeat the entire authorized scenario only on a replacement build.
export async function selfTest(options) {
  const { call, id, onRepair, signal } = options
  const awaitingDeployment = (status) => ['waiting_deployment', 'deployment_failed'].includes(status)
  for (;;) {
    signal?.throwIfAborted()
    const result = await runBrowser(options)
    if (!awaitingDeployment(result.step)) {
      if (result.decision !== 'repair' || result.step === 'unchanged') return result
      await onRepair?.(result)
    }
    let cursor = '-'
    for (;;) {
      signal?.throwIfAborted()
      const updates = await call('watch', { cursor })
      cursor = updates.cursor
      if (updates.step === 'waiting') continue
      const plan = updates.development?.find((p) => p.id === id)
      if (plan && plan.plan !== result.plan) return { step: 'plan_changed' }
      // A failed rollout may be retried by CI without any changes to the task.
      if (awaitingDeployment(plan?.status)) continue
      if (plan?.hold) return { step: 'blocked', reason: plan.hold }
      if (plan?.status === 'selftest' && plan.build && plan.build !== result.build) break
      const current = (await call('delivery', {})).plans.find((p) => p.id === id)
      if (awaitingDeployment(current?.status)) continue
      if (!current || !['development', 'selftest'].includes(current.status))
        return { step: current?.status ?? 'unavailable' }
      if (current.plan !== result.plan) return { step: 'plan_changed' }
      if (current.status === 'selftest' && current.build !== result.build) break
    }
  }
}
