// Pure local comparison. Do not send HAR, Playwright objects or response bodies to the Hub.
const limit = 1024 * 1024
const bounded = (text) => text.length <= limit && new TextEncoder().encode(text).length <= limit
function matches(pattern, path) {
  const parts = pattern.split('/'),
    actual = path.split('/')
  return (
    parts.length === actual.length &&
    parts.every((p, i) => p === actual[i] || (actual[i] && /^(:\w+|\{\w+\})$/.test(p)))
  )
}
function matchType(value, type, query) {
  switch (type) {
    case 'integer':
      return query ? /^-?\d+$/.test(value) : Number.isInteger(value)
    case 'number':
      return query ? value.trim() !== '' && Number.isFinite(Number(value)) : Number.isFinite(value)
    case 'date':
      return (
        typeof value === 'string' &&
        /^\d{4}-\d\d-\d\d$/.test(value) &&
        !Number.isNaN(Date.parse(value)) &&
        new Date(value).toISOString().startsWith(value)
      )
    case 'datetime':
      return (
        typeof value === 'string' &&
        /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(value) &&
        !Number.isNaN(Date.parse(value))
      )
    case 'boolean':
      return query ? /^(true|false)$/.test(value) : typeof value === 'boolean'
    case 'array':
      return Array.isArray(value)
    case 'object':
      return !!value && typeof value === 'object' && !Array.isArray(value)
    default:
      return typeof value === 'string'
  }
}
function parse(text) {
  if (typeof text !== 'string' || !bounded(text)) return
  try {
    const data = JSON.parse(text)
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch {}
}
function compare(row, url, request, response) {
  if (!Number.isInteger(response?.status) || response.status < 200 || response.status >= 300)
    return { state: 'http_error', issues: [] }
  const issues = []
  let checked = 0,
    incomplete = false
  for (const area of ['request', 'response']) {
    const fields = Object.entries(row[area] ?? {})
    if (!fields.length) continue
    const incoming = area === 'request'
    const body = incoming ? request.postData : response.content
    const parsed = !body?.encoding ? parse(body?.text) : undefined
    if (!parsed && (!incoming || body || !['GET', 'HEAD'].includes(request.method))) incomplete = true
    for (const [name, expected] of fields) {
      const query = incoming && url.searchParams.has(name)
      const json = parsed && Object.hasOwn(parsed, name)
      if ((query && json) || (query && url.searchParams.getAll(name).length !== 1)) {
        incomplete = true
        continue
      }
      const value = query ? url.searchParams.get(name) : json ? parsed[name] : undefined
      if (value === undefined) {
        if (expected.endsWith('?') || (!parsed && (!incoming || incomplete))) continue
        issues.push({ field: area + '.' + name, issue: 'missing' })
      } else if (!matchType(value, expected.replace('?', ''), query)) {
        issues.push({ field: area + '.' + name, issue: 'type' })
      } else checked++
    }
  }
  return {
    state: incomplete ? 'incomplete' : issues.length ? 'mismatch' : !checked ? 'incomplete' : 'matched',
    issues,
  }
}
export function collector(report, origin) {
  if (origin !== undefined && (!/^https?:\/\//.test(origin) || new URL(origin).origin !== origin))
    throw Error('invalid_origin')
  const slots = report.rows.map((row) => ({
    row,
    origins: new Set(),
    count: 0,
    issues: new Map(),
    states: new Set(),
  }))
  const index = new Map()
  for (const slot of slots) {
    const { method, clientPath } = slot.row
    if (!clientPath) continue
    const head = clientPath.split('/')[1]
    const key = method + ' ' + (/^[:{]/.test(head) ? '*' : head)
    if (!index.has(key)) index.set(key, [])
    index.get(key).push(slot)
  }
  function select(method, raw) {
    let url
    try {
      url = new URL(raw)
    } catch {
      return
    }
    if (!['https:', 'http:'].includes(url.protocol) || (origin && url.origin !== origin)) return
    const head = url.pathname.split('/')[1]
    const possible = index.get(method + ' ' + head) ?? []
    const dynamic = head === '*' ? [] : (index.get(method + ' *') ?? [])
    const targets = possible.concat(dynamic).filter(({ row }) => matches(row.clientPath, url.pathname))
    if (targets.length > 1) {
      for (const t of targets) t.states.add('ambiguous')
      return
    }
    const target = targets[0]
    if (target?.row.state !== 'candidate') return
    target.origins.add(url.origin)
    return { target, url }
  }
  function add({ target, url }, request, response) {
    const { state, issues } = compare(target.row, url, request, response)
    target.count++
    target.states.add(state)
    for (const issue of issues) target.issues.set(issue.field + issue.issue, issue)
  }
  function result() {
    return {
      stamp: report.stamp,
      rows: slots.map(({ row, origins, count, issues, states }) => {
        const state =
          row.state !== 'candidate'
            ? 'skipped'
            : origins.size > 1 || states.has('ambiguous')
              ? 'ambiguous'
              : (['http_error', 'incomplete', 'mismatch', 'matched'].find((s) => states.has(s)) ?? 'unseen')
        return { state, count, issues: state === 'mismatch' ? [...issues.values()] : [] }
      }),
    }
  }
  return { select, add, result }
}
export function checkHar(report, har) {
  const entries = har?.log?.entries
  if (!Array.isArray(entries) || entries.length > 5000) throw Error('invalid_har')
  const c = collector(report)
  for (const { request, response } of entries) {
    const match = c.select(request?.method, request?.url)
    if (match) c.add(match, request, response)
  }
  return c.result()
}

// Observe an existing test page. No navigation, request replay, cookies, URL or values in the result.
export function observe(page, report, origin) {
  if (!/^https?:\/\//.test(origin) || new URL(origin).origin !== origin) throw Error('invalid_origin')
  const c = collector(report, origin)
  const pending = new Set()
  async function capture(match, res, req) {
    const request = { method: req.method() }
    const response = { status: res.status() }
    try {
      const text = req.postData()
      if (text) request.postData = bounded(text) ? { text } : {}
      if (
        !res.fromServiceWorker() &&
        /json/i.test(res.headers()['content-type']) &&
        Number(res.headers()['content-length'] ?? 0) <= limit
      ) {
        const body = await res.text()
        if (bounded(body)) response.content = { text: body }
      }
    } catch {
      /* Missing bodies stay unverified. */
    }
    c.add(match, request, response)
  }
  function listener(res) {
    const req = res.request()
    const match = c.select(req.method(), res.url())
    if (!match) return
    const promise = capture(match, res, req)
    pending.add(promise)
    promise.then(
      () => pending.delete(promise),
      () => pending.delete(promise),
    )
  }
  function failed(req) {
    const match = c.select(req.method(), req.url())
    if (match) c.add(match, { method: req.method() }, { status: 0 })
  }
  page.on('requestfailed', failed)
  page.on('response', listener)
  return async () => {
    page.off('requestfailed', failed)
    page.off('response', listener)
    await Promise.all([...pending])
    return c.result()
  }
}
