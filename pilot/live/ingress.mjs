// Only the deployment configuration defines the external origin. Forwarded
// headers never select the trust boundary, session type, or public URL.
import { allowed } from '../field/wire.mjs'
import { check } from './core.mjs'

function normalize(value) {
  check(
    typeof value === 'string' && /^https:\/\/[a-z0-9.-]+(?::[0-9]+)?\/?$/i.test(value),
    'invalid_public_url',
  )
  const url = URL.parse(value)
  check(url && url.port !== '0' && !url.hostname.endsWith('.'), 'invalid_public_url')
  return url.origin
}

export function deployment(flags, prev, ips) {
  const direct = flags.has('--direct')
  check(!direct || (!flags.has('--public-url') && !flags.has('--gateway-ip')), 'invalid_deploy')
  const requested = direct ? null : (flags.get('--public-url') ?? prev?.publicUrl)
  const publicUrl = requested == null ? null : normalize(requested)
  check(publicUrl || !flags.has('--gateway-ip'), 'invalid_public_url')
  const gatewayIp = publicUrl ? (flags.get('--gateway-ip') ?? prev?.gatewayIp ?? '127.0.0.1') : null
  check(!gatewayIp || allowed(gatewayIp), 'invalid_gateway_ip')
  const local =
    gatewayIp === '127.0.0.1' ||
    (!publicUrl &&
      (flags.get('--ip') === '127.0.0.1' ||
        (!flags.has('--ip') && !prev?.publicUrl && prev?.a === '127.0.0.1')))
  const a =
    flags.get('--ip') ??
    (local ? '127.0.0.1' : ips.includes(prev?.a) ? prev.a : ips.length === 1 ? ips[0] : null)
  check(!publicUrl || !local || a === '127.0.0.1', 'local_gateway')
  check(local ? a === '127.0.0.1' : ips.includes(a), 'choose_ip')
  const port = prev?.port ?? 47830
  return { a, port, url: 'http://' + a + ':' + port, publicUrl, gatewayIp }
}

export function ingress(c) {
  const secure = !!c.publicUrl
  if (secure) {
    check(normalize(c.publicUrl) === c.publicUrl, 'invalid_public_url')
    check(
      allowed(c.gatewayIp) && (c.a === '127.0.0.1') === (c.gatewayIp === '127.0.0.1'),
      'invalid_gateway_ip',
    )
  }
  const origin = c.publicUrl || c.url
  const host = new URL(origin).host,
    internal = new URL(c.url).host
  function accepts(req) {
    if (req.headers.host !== host) return false
    return (
      !secure || (req.socket.remoteAddress === c.gatewayIp && req.headers['x-forwarded-proto'] === 'https')
    )
  }
  function admin(req) {
    return (
      req.socket.remoteAddress === c.a && req.headers.host === internal && !req.headers['x-forwarded-proto']
    )
  }
  return { origin, secure, accepts, admin }
}
