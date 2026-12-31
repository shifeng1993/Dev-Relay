// No import resolution or evaluation of workspace code. Only literal paths
// and methods whose values can be established in this source file are emitted.
import parser from './vendor/parser/index.cjs'
const clients = new Set(['service', 'axios', 'request', 'http', 'client', 'api'])
const transport = /(?:^|[/._-])(?:axios|requests?|https?|services?|client|fetch|api)(?:[/._-]|$)/i
const property = (n) => (!n?.computed && n?.key?.name) || n?.key?.value
const unwrap = (n) =>
  ['TSAsExpression', 'TSTypeAssertion', 'TSSatisfiesExpression', 'TSNonNullExpression'].includes(n?.type)
    ? n.expression
    : n
function literal(n, env, depth = 0) {
  if (!n || depth > 10) return
  n = unwrap(n)
  if (n.type === 'StringLiteral') return n.value
  if (n.type === 'Identifier') return env.get(n.name)?.literal
  if (n.type === 'BinaryExpression' && n.operator === '+') {
    const a = literal(n.left, env, depth + 1),
      b = literal(n.right, env, depth + 1)
    if (a !== undefined && b !== undefined && a.length + b.length <= 1024) return a + b
  }
  if (n.type === 'TemplateLiteral') {
    let value = n.quasis[0].value.cooked
    for (const [i, expr] of n.expressions.entries()) {
      const part = literal(expr, env, depth + 1)
      if (part === undefined || value.length + part.length > 1024) return
      value += part + n.quasis[i + 1].value.cooked
    }
    return value
  }
}
function options(node, env) {
  if (node?.type === 'Identifier') return env.get(node.name)?.options
  if (node?.type !== 'ObjectExpression') return
  const out = {}
  for (const prop of node.properties) {
    const key = property(prop)
    if (prop.type === 'SpreadElement' || key === undefined) return
    if (['method', 'type', 'url'].includes(key)) out[key] = literal(prop.value, env)
  }
  return out
}
function client(node, env) {
  if (node?.type === 'Identifier') return env.get(node.name)?.client
  if (
    node?.type === 'CallExpression' &&
    node.callee?.property?.name === 'create' &&
    node.callee.object?.type === 'Identifier'
  )
    return env.get(node.callee.object.name)?.client
}
function request(n, env, emit) {
  const fn = n.callee,
    [first, second] = n.arguments
  let method, url, opts
  if (fn.type === 'Identifier' && fn.name === 'fetch' && !env.has('fetch')) {
    url = literal(first, env)
    opts = second ? options(second, env) : {}
  } else if (fn.type === 'Identifier' && env.get(fn.name)?.imported && !client(fn, env)) {
    // An unfamiliar default import needs both the URL and an explicit HTTP verb.
    opts = options(first, env)
    if (!opts || !('method' in opts || 'type' in opts)) return
  } else if (client(fn, env)) {
    opts = options(first, env)
    if (!opts) {
      url = literal(first, env)
      opts = second ? options(second, env) : {}
    }
  } else if (['MemberExpression', 'OptionalMemberExpression'].includes(fn.type) && client(fn.object, env)) {
    const key = fn.computed ? literal(fn.property, env) : fn.property.name
    if (key === 'request') opts = options(first, env)
    else if (/^(get|post|put|patch|delete)$/i.test(key)) {
      method = key
      url = literal(first, env)
      opts = {}
    }
  }
  if (!opts) return
  url ??= opts.url
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return
  if ('type' in opts && 'method' in opts && opts.type?.toUpperCase() !== opts.method?.toUpperCase()) return
  method ??= 'method' in opts ? opts.method : 'type' in opts ? opts.type : 'GET'
  if (method) emit(method, url.split(/[?#]/, 1)[0])
}
function scanScript(src, jsx, emit) {
  const tree = parser.parse(src, {
    sourceType: 'unambiguous',
    allowReturnOutsideFunction: true,
    allowAwaitOutsideFunction: true,
    plugins: ['typescript', 'decorators-legacy', ...(jsx ? ['jsx'] : [])],
  })
  const initial = new Map([...clients].map((k) => [k, { client: true }]))
  function walk(n, env) {
    if (!n?.type) return
    if (n.type === 'ImportDeclaration') {
      for (const spec of n.specifiers) {
        const name = spec.local.name
        const imported = spec.type === 'ImportDefaultSpecifier' || spec.imported?.name === 'default'
        env.set(name, {
          imported,
          client:
            clients.has(name) ||
            clients.has(spec.imported?.name) ||
            (transport.test(n.source.value) && imported),
        })
      }
      return
    }
    if (n.type === 'BlockStatement' || n.params) {
      env = new Map(env)
      for (const p of n.params ?? []) if (p.name) env.set(p.name, {})
    }
    if (n.type === 'VariableDeclaration') {
      for (const { id, init } of n.declarations) {
        const value = unwrap(init)
        if (id.type === 'Identifier')
          env.set(
            id.name,
            n.kind === 'const'
              ? {
                  client: client(value, env) || clients.has(id.name),
                  literal: literal(value, env),
                  options: options(value, env),
                }
              : {},
          )
        walk(value, env)
      }
      return
    }
    if (n.type === 'CallExpression' || n.type === 'OptionalCallExpression') request(n, env, emit)
    for (const child of Object.values(n)) {
      if (Array.isArray(child)) {
        for (const item of child) if (item?.type) walk(item, env)
      } else if (child?.type) walk(child, env)
    }
  }
  walk(tree.program, initial)
}
export function scanRequests(file, text, emit) {
  const scripts = /\.vue$/i.test(file)
    ? [...text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].map((m) => [m[2], /sx\b/i.test(m[1])])
    : [[text, !/\.[mc]?ts$/i.test(file)]]
  for (const [script, jsx] of scripts) scanScript(script, jsx, emit)
}
