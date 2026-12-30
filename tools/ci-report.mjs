// Run from a trusted CI job, never from the developer's startup scripts.
const env = process.env
const [stage, status] = process.argv.slice(2)
const stop = (reason) => {
  console.error(reason)
  process.exit(1)
}
const url = URL.parse(env.RELAY_CI_URL)
if (
  !url ||
  !['https:', 'http:'].includes(url.protocol) ||
  url.pathname !== '/hooks/ci' ||
  url.username ||
  url.password ||
  url.search ||
  url.hash ||
  !env.RELAY_CI_TOKEN
)
  stop('invalid_ci_config')
const data = {
  stage,
  status,
  repository: env.RELAY_REPOSITORY || env.CI_PROJECT_URL,
  branch: env.RELAY_BRANCH || env.CI_COMMIT_BRANCH,
  commit: env.RELAY_COMMIT || env.CI_COMMIT_SHA,
  sequence: Number(env.RELAY_SEQUENCE || env.CI_PIPELINE_ID),
}
if (
  !data.repository ||
  !data.branch ||
  !data.commit ||
  !Number.isSafeInteger(data.sequence) ||
  data.sequence < 1 ||
  !['build', 'deploy'].includes(stage) ||
  !['running', 'success', 'failed', 'canceled'].includes(status)
)
  stop('invalid_ci_event')
try {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.RELAY_CI_TOKEN },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    body: JSON.stringify(data),
  })
  const body = await res.json()
  if (!res.ok || !['recorded', 'unchanged', 'ignored'].includes(body.step)) stop('ci_rejected_' + res.status)
  console.log(JSON.stringify({ step: body.step }))
} catch {
  stop('ci_unavailable')
}
