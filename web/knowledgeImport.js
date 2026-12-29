export const acceptKnowledge = '.md,.markdown,.html,.htm,.txt,.json'
export const formats = {
  markdown: 'Markdown',
  'html-text': 'HTML 提取文本',
  text: '纯文本',
}
const encoder = new TextEncoder()
const sensitive =
  /(?:password|passwd|token|api[_-]?key|secret|密码|密钥)\s*[:=：]|\b[A-Z]:[\\/]|\/Users\/|\/home\/|-----BEGIN|\bsk-[\w-]{10,}|bearer\s+\S+|https?:\/\/[^\s/]+@/i
const invalid = /[\x00-\x08\x0b\x0c\x0e-\x1f]|\p{Surrogate}/u
export function checkDocuments(rows) {
  let size = 0
  for (const row of rows) {
    if (!Object.hasOwn(row, 'document') && !Object.hasOwn(row, 'format')) continue
    const body = row.document
    if (
      !Object.hasOwn(formats, row.format) ||
      typeof body !== 'string' ||
      !body.trim() ||
      invalid.test(body)
    )
      throw Error('文档没有可读取的正文，或含有无效字符。请使用 UTF-8 文本。')
    const bytes = encoder.encode(body).length
    if (bytes > 500 * 1024) throw Error('每份文档最多 500 KB，请拆分后导入。')
    size += bytes
    if (sensitive.test(body)) throw Error('正文含疑似凭据或本机绝对路径，请脱敏后再导入。')
  }
  if (size > 1024 * 1024 || JSON.stringify(rows).length > 2 * 1024 * 1024 - 4096)
    throw Error('本库正文合计最多 1 MB，序列化后最多约 2 MB。请减少文档或拆分版本。')
}

// A detached HTML template uses an inert document. Never insert any of its
// nodes into the page, load referenced resources or use their markup for display.
export function extractText(html) {
  const template = document.createElement('template')
  template.innerHTML = html
  const fragment = template.content
  for (const node of fragment.querySelectorAll(
    'script,style,noscript,iframe,object,embed,template,svg,math,canvas,title,link,meta,base,[hidden],[aria-hidden="true"]',
  ))
    node.remove()
  for (const node of fragment.querySelectorAll('[style]')) {
    if (node.style?.display === 'none' || node.style?.visibility === 'hidden') node.remove()
  }
  for (const node of fragment.querySelectorAll(
    'br,hr,p,div,li,ol,ul,h1,h2,h3,h4,h5,h6,section,article,header,footer,aside,main,blockquote,pre,tr,table,dl,dt,dd,figcaption',
  )) {
    node.before('\n')
    node.after('\n')
  }
  for (const node of fragment.querySelectorAll('th,td')) node.after('\t')
  return fragment.textContent
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function readKnowledgeFile(file) {
  const json = /\.json$/i.test(file.name)
  if (file.size > (json ? 3 * 1024 * 1024 : 500 * 1024))
    throw Error(json ? 'JSON 快照超过 3 MB。' : '文档超过 500 KB，请拆分后导入。')
  let raw
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  } catch {
    throw Error('无法读取文件，请另存为 UTF-8 文本后重试。')
  }
  if (json) return { pack: JSON.parse(raw) }
  const format = /\.(md|markdown)$/i.test(file.name)
    ? 'markdown'
    : /\.html?$/i.test(file.name)
      ? 'html-text'
      : /\.txt$/i.test(file.name)
        ? 'text'
        : null
  if (!format) throw Error('请选择 Markdown、HTML、TXT 文档或 JSON 快照。')
  const body = format === 'html-text' ? extractText(raw) : raw
  checkDocuments([{ document: body, format }])
  return { document: body, format }
}

// Classification is independent of write permissions and of the rule's authority.
// The short prefix makes the category searchable by existing Agent clients too.
const classifiers = [
  [
    '二开组件库',
    /(?:二开|二次开发|自定义|公共|业务|基础|通用|封装|扩展)组件|组件库|组件开发|component[s-]?(?:\s*library)?\b|design system|storybook/i,
  ],
  [
    '技术栈',
    /技术(?:栈|选型|架构)|开发环境|依赖(?:清单|版本)|架构设计|tech[ _-]?stack|dependencies|architecture/i,
  ],
  ['项目规范', /规范|约定|规约|编码风格|命名规则|guidelines?|standards?|conventions?|style[ _-]?guide/i],
  ['接口文档', /接口|\b(?:openapi|api|swagger|graphql|restful)\b/i],
  ['业务需求', /业务(?:需求|规则|流程)|需求(?:说明|文档|分析)|产品需求|\bprd\b|requirements?/i],
  ['研发自测', /自测|测试(?:用例|计划|报告)|单元测试|集成测试|\btests?\b/i],
  ['当前实现', /实现|源码|代码结构|部署|implementation|deployment/i],
]
export const archiveLabels = [...classifiers.map(([label]) => label), '其他资料']
const marked = (text) => archiveLabels.find((label) => text?.startsWith('【' + label + '】'))
export function archiveText(text, label) {
  const old = marked(text)
  return '【' + label + '】' + (old ? text.slice(old.length + 2) : text)
}
export function classify(row) {
  const existing = marked(row.text)
  if (existing) return existing
  const body = row.document?.slice(0, 12000) || ''
  for (const context of [row.source, body.match(/^#{1,4}\s+(.+)$/m)?.[1], row.value, row.text, body]) {
    if (!context) continue
    const found = classifiers.find(([, match]) => match.test(context.replace(/[_-]+/g, ' ')))
    if (found) return found[0]
  }
  if (
    /\b(?:react|vue|angular|typescript|vite|spring boot|node\.js|mysql|webpack)\b/i.test(
      [row.source, row.value, row.text, body].join(' '),
    )
  )
    return '技术栈'
  return (
    {
      must: '项目规范',
      default: '项目规范',
      api: '接口文档',
      test: '研发自测',
      code: '当前实现',
      ui: '当前实现',
    }[row.level] || '其他资料'
  )
}

function availableName(fileName, taken) {
  // Match Workspace's reversible topic format. Keep the source filename intact.
  const stem = fileName.replace(/\.[^.]+$/, '').trim() || fileName
  for (let i = 1; i <= taken.size + 1; i++) {
    const suffix = i === 1 ? '' : ' ' + i
    const chars = Array.from(stem)
    if (encoder.encode(stem + suffix).length > 45) {
      while (encoder.encode(chars.join('') + '…' + suffix).length > 45) chars.pop()
      chars.push('…')
    }
    const value = chars.join('') + suffix
    const topic =
      'technical.u1_' +
      btoa(String.fromCharCode(...encoder.encode(value)))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace(/=+$/, '')
    if (!taken.has(topic)) return { topic, value }
  }
  throw Error('无法分配文档编号，请更换文件名。')
}

// Plan one atomic append. Use the original revision for compare-and-swap on
// the Hub, so a concurrent edit can never be lost to a late upload.
export function planUpload(store, lib, files) {
  if (
    !['norms', 'implementation'].includes(lib) ||
    (!(store.rights?.[lib] ?? store.manage) && !(lib === 'implementation' && store.rights?.upload))
  )
    throw Error('no_access')
  if (store.norms?.sample || store.implementation?.sample) throw Error('sample_readonly')
  const pack = store[lib]
  const existing = pack?.items ?? []
  const all = [...(store.norms?.items ?? []), ...(store.implementation?.items ?? [])]
  const taken = new Set(all.map((r) => r.topic))
  const added = []
  let skipped = 0
  for (const { name: source, document, format } of files) {
    if (
      source.length > 300 ||
      source.trim().length < 2 ||
      sensitive.test(source) ||
      /[<>\x00-\x1f]|https?:\/\//i.test(source)
    )
      throw Error('请使用不含路径、凭据或特殊符号的文件名，最多 300 字。')
    if (all.some((row) => row.source === source && row.document === document && row.format === format)) {
      skipped++
      continue
    }
    if (existing.length + added.length >= 200) throw Error('本次上传会超过 200 条上限，请整理已有资料。')
    const row = {
      ...availableName(source, taken),
      source,
      document,
      format,
      level: lib === 'norms' ? 'reference' : 'doc',
      applies: '当前项目版本',
    }
    // No unreviewed document prose or instructions in the Agent's digest.
    row.text = archiveText(row.value, classify(row))
    taken.add(row.topic)
    added.push(row)
    all.push(row)
  }
  const items = [...added, ...existing]
  checkDocuments(items)
  return {
    added,
    skipped,
    request: {
      projectNo: store.projectNo,
      projectVersion: store.projectVersion,
      lib,
      base: pack?.revision ?? 0,
      baseline: pack?.baseline || store.projectVersion + ' · 项目资料',
      items,
    },
  }
}
