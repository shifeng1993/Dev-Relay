export const stages = {
  development: '开发手册',
  integration: '联调文档',
  testing: '研发自测',
  handover: '交付',
  log: '工作日志',
}

export const documentStages = Object.keys(stages).filter((key) => key !== 'log')

export function requirementState(row) {
  if (row.needsDraft) return '正文待更新'
  return row.state || (row.prototype?.accepted ? '原型已确认' : row.prototype?.feedback ? '待调整' : '澄清中')
}

export const logColumns = ['时间段', '人员', '需求', '工作内容', '产出', '耗时', '状态']
const localStamp = (time) => new Date(time + 8 * 3600000).toISOString()
function elapsed(ms) {
  if (ms < 1000) return '<1 秒'
  if (ms < 60000) return Math.floor(ms / 1000) + ' 秒'
  const minutes = Math.floor(ms / 60000)
  return [minutes >= 60 && Math.floor(minutes / 60) + ' 小时', minutes % 60 && (minutes % 60) + ' 分钟']
    .filter(Boolean)
    .join(' ')
}

export function logDays(items, changes = [], filter = {}) {
  const days = new Map()
  const entries = []
  function collect(event, subject) {
    if ((filter.view === 'mine' && !event.mine) || (filter.person && event.actor !== filter.person)) return
    const time = event.start ?? event.end
    const date = localStamp(time).slice(0, 10)
    if ((filter.from && date < filter.from) || (filter.to && date > filter.to)) return
    entries.push({ event, subject, time, date })
  }
  for (const item of items) {
    if (filter.id && item.id !== filter.id) continue
    for (const event of item.chapters.log) collect(event, item.title + '\n' + item.id)
  }
  for (const event of changes) {
    if (filter.id && !event.related?.includes(filter.id)) continue
    collect(event, event.area)
  }
  entries.sort((a, b) => a.time - b.time)
  for (const { event, subject, time, date } of entries) {
    const { start, end, work, output, status } = event
    const from = localStamp(time),
      to = localStamp(end)
    if (!days.has(date)) days.set(date, [])
    const precision = start != null && end - start >= 60000 ? 16 : 19
    const finish =
      to.slice(0, 10) === date ? to.slice(11, precision) : to.slice(0, precision).replace('T', ' ')
    const period = start == null ? finish : from.slice(11, precision) + ' – ' + finish
    days
      .get(date)
      .push([
        period,
        event.actor || '系统',
        subject,
        work,
        output,
        start == null ? '—' : elapsed(end - start),
        status,
      ])
  }
  return [...days.entries()].reverse()
}

function logPage(items, changes, filter) {
  const meta = [
    filter.view === 'mine' ? '个人' : filter.person || '团队',
    filter.id,
    filter.from && '自 ' + filter.from,
    filter.to && '至 ' + filter.to,
    'UTC+8',
    '耗时为任务起止间隔',
  ]
    .filter(Boolean)
    .join(' · ')
  return { heading: stages.log, meta, blocks: [], tables: logDays(items, changes, filter) }
}

const empty = {
  development: '暂无需求正文',
  integration: '暂无联调任务或记录',
  testing: '暂无自测用例或记录',
  handover: '暂无交付记录',
}
export function pageFor(item, stage) {
  const blocks = item.chapters[stage]
  return {
    heading: item.number + '　' + item.id + ' · ' + item.title + ' / ' + stages[stage],
    meta: [item.revision && '需求第 ' + item.revision + ' 版', item.state, item.progress]
      .filter(Boolean)
      .join(' · '),
    blocks: blocks.length
      ? blocks.map((block, index) => ({
          ...block,
          heading: item.number + '.' + (index + 1) + ' ' + block.heading,
        }))
      : [{ heading: '', lines: [['', empty[stage]]] }],
  }
}

export const escape = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
// Keep untrusted PRD text literal in rendered Markdown, including remote image syntax.
const md = (s, continuation = '> ') =>
  escape(s)
    .replace(/([\\\[\]()*_~|!#\x60])/g, '\\$1')
    .replace(/\r\n?|\n/g, '  \n' + continuation)
function tableMarkdown({ columns, rows }) {
  const row = (cells) => '| ' + cells.map((cell) => md(cell).replaceAll('  \n> ', '<br>')).join(' | ') + ' |'
  return [row(columns), row(columns.map(() => '---')), ...rows.map(row)].join('\n')
}
export function markdown(title, pages) {
  const parts = ['# ' + md(title)]
  for (const page of pages) {
    parts.push('## ' + md(page.heading), md(page.meta))
    if (page.tables?.length === 0) parts.push('暂无工作记录')
    for (const [day, rows] of page.tables ?? [])
      parts.push('### ' + day, tableMarkdown({ columns: logColumns, rows }))
    for (const b of page.blocks) {
      if (b.heading) parts.push('### ' + md(b.heading))
      if (b.table) parts.push(tableMarkdown(b.table))
      for (const [label, value] of b.lines)
        parts.push(
          (b.quote ? '> ' : '- ') +
            (label ? '**' + md(label) + '**　' : '') +
            md(value, b.quote ? '> ' : '  '),
        )
    }
  }
  return parts.join('\n\n') + '\n'
}

export function documentPages(data, current, stage, filter = {}) {
  const title = data.title + ' · ' + data.projectNo + ' / ' + data.projectVersion
  const items = current ? [current] : data.items
  const keys = stage ? [stage] : documentStages
  const pages = stage === 'log' ? [] : items.flatMap((item) => keys.map((key) => pageFor(item, key)))
  if (stage === 'log' || (!stage && !current))
    pages.push(logPage(items, data.changes, current ? { ...filter, id: current.id } : filter))
  return { title, pages }
}
