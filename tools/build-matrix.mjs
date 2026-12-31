// Inspect literals only. Never run a build script to discover its targets.
import parser from './vendor/parser/index.cjs'
import {createHash} from 'node:crypto'
const token = /^[\p{L}\p{N}_.-]{1,60}$/u
const axis = name => /^(platform|platformType|channel)$/i.test(name) ? 'platform'
  : /^(business|businessType|product|biz)$/i.test(name) ? 'business' : null
const requireStatic = ok => { if (!ok) throw Error('interactive_build') }
const digest = code => createHash('sha256').update(code).digest('hex')
function inspect(code) {
  requireStatic(code.length <= 512 * 1024)
  const body = parser.parse(code,{sourceType:'unambiguous'}).program.body
  const constants = new Map(), selectors = new Set(), fields = {}, calls = []
  for (const node of body) {
    if (node.type === 'ImportDeclaration' && node.source.value === 'inquirer') {
      for (const s of node.specifiers) if (s.type === 'ImportDefaultSpecifier') selectors.add(s.local.name)
    }
    if (node.kind !== 'const') continue
    for (const {id,init} of node.declarations) {
      if (id.type !== 'Identifier') continue
      constants.set(id.name,init)
      if (init?.callee?.name === 'require' && init.arguments[0]?.value === 'inquirer') selectors.add(id.name)
    }
  }
  const resolve = n => n?.type === 'Identifier' ? constants.get(n.name) : n
  const string = n => {
    const value = resolve(n)
    requireStatic(value?.type === 'StringLiteral' && token.test(value.value))
    return value.value
  }
  function object(n, allowed) {
    requireStatic(n?.type === 'ObjectExpression')
    const o = Object.create(null)
    for (const prop of n.properties) {
      const key = prop.key?.name ?? prop.key?.value
      requireStatic(prop.type === 'ObjectProperty' && !prop.computed && allowed.includes(key) && !(key in o))
      o[key] = prop.value
    }
    return o
  }
  function visit(n) {
    if (!n || typeof n !== 'object') return
    if (n.type === 'CallExpression' && n.callee.property?.name === 'prompt') {
      requireStatic(selectors.has(n.callee.object?.name) && !n.callee.computed && n.arguments.length === 1)
      const arg = resolve(n.arguments[0])
      const keys = []
      for (const item of arg.type === 'ArrayExpression' ? arg.elements : [arg]) {
        const q = object(resolve(item),['type','name','message','choices','default','pageSize','loop'])
        const name = string(q.name), key = axis(name)
        requireStatic(key && !fields[key] && ['list','select','rawlist'].includes(string(q.type)))
        const options = resolve(q.choices)
        requireStatic(options?.type === 'ArrayExpression' && options.elements.length && options.elements.length <= 64)
        const values = options.elements.map(e => {
          const v = resolve(e)
          return v.type === 'ObjectExpression' ? string(object(v,['name','value','short']).value) : string(v)
        })
        requireStatic(new Set(values).size === values.length)
        fields[key] = values
        keys.push({name,key})
      }
      requireStatic(keys.length && !n.arguments[0].extra?.parenthesized)
      calls.push({at:n.arguments[0].end,keys})
    }
    for (const child of Object.values(n)) if (Array.isArray(child)) child.forEach(visit)
    else if (child?.type) visit(child)
  }
  body.forEach(visit)
  requireStatic(calls.length)
  let variants = [{}]
  for (const [key,values] of Object.entries(fields)) {
    requireStatic(variants.length * values.length <= 64)
    variants = variants.flatMap(v => values.map(value => ({...v,[key]:value})))
  }
  return {variants,calls}
}
export function buildOptions(build,entry,code) {
  if (code && /['"](?:@inquirer\/[^'"]+|inquirer|prompts|enquirer|readline(?:\/promises)?|node:readline(?:\/promises)?)['"]/.test(code)) {
    try {
      const {variants} = inspect(code)
      return variants.map(variant => ({variant,selector:{entry,hash:digest(code)}}))
    } catch { return [{interactive:true}] }
  }
  const [,platform,business,...extra] = build?.split(':') ?? []
  return platform && !extra.length ? [{variant:{platform,...(business?{business}:{})}}] : [{}]
}
// Use Inquirer's prefilled answers argument only in the temporary snapshot.
export function preselect(code,{selector,variant}) {
  requireStatic(digest(code) === selector.hash)
  const {variants,calls} = inspect(code)
  requireStatic(variants.some(v => JSON.stringify(v) === JSON.stringify(variant)))
  for (const {at,keys} of calls.sort((a,b) => b.at-a.at)) {
    const answer = Object.fromEntries(keys.map(({name,key}) => [name,variant[key]]))
    code = code.slice(0,at) + ',' + JSON.stringify(answer) + code.slice(at)
  }
  return code
}
export function selectVariant(targets,env) {
  const platform = env.BUILD_PLATFORM || env.PLATFORM
  const business = env.BUILD_BUSINESS || env.BUSINESS || env.PRODUCT
  if (!platform && !business || !targets.some(t => t.variant)) return targets
  return targets.filter(t => t.variant && (!platform || platform === t.variant.platform)
    && (!business || business === t.variant.business))
}
