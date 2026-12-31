import { documentPages, markdown, escape, logColumns } from '../pilot/live/handbook.mjs'
export { stages, documentStages, logDays, logColumns, pageFor } from '../pilot/live/handbook.mjs'

function tableHtml({ columns, rows }) {
  const row = (cells, tag) =>
    '<tr>' + cells.map((v) => '<' + tag + '>' + escape(v) + '</' + tag + '>').join('') + '</tr>'
  return (
    '<div class="grid"><table><thead>' +
    row(columns, 'th') +
    '</thead><tbody>' +
    rows.map((r) => row(r, 'td')).join('') +
    '</tbody></table></div>'
  )
}

function tablesHtml(tables) {
  if (!tables) return ''
  if (!tables.length) return '<p>暂无工作记录</p>'
  return tables
    .map(([day, rows]) => '<h3>' + day + '</h3>' + tableHtml({ columns: logColumns, rows }))
    .join('')
}

function html(title, pages) {
  const contents =
    pages.length < 2
      ? ''
      : '<nav><h2>目录</h2>' +
        pages.map((p, i) => '<a href="#doc-' + i + '">' + escape(p.heading) + '</a>').join('') +
        '</nav>'
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
    escape(title) +
    '</title><style>body{max-width:1040px;margin:40px auto;padding:0 6%;color:#22243a;font:16px/1.8 system-ui,sans-serif;overflow-wrap:anywhere}a{display:block;color:#5141bd}article{border-top:1px solid #ddd;margin-top:32px}h1{font-size:28px}h2,h3{border-left:3px solid #6957ce;background:#f4f5fa;padding:6px 12px}h2{font-size:22px}h3{font-size:17px}blockquote{margin:0;padding:10px 16px;background:#f8f8fb;white-space:pre-wrap}p{white-space:pre-wrap}strong{color:#4839ab}small{color:#626477}.grid{overflow:auto}table{width:100%;border-collapse:collapse;font-size:14px;min-width:700px}th,td{padding:8px;text-align:left;border:1px solid #dde0e9;vertical-align:top;white-space:pre-line}th{background:#f5f6fa}td:nth-child(4):nth-last-child(4){width:28%}td:first-child{width:10%}td:nth-child(3):nth-last-child(2){width:42%}@media print{nav{display:none}article+article{break-before:page}h2,h3{break-after:avoid}}</style></head><body><h1>' +
    escape(title) +
    '</h1>' +
    contents +
    pages
      .map(
        (p, i) =>
          '<article id="doc-' +
          i +
          '"><h2>' +
          escape(p.heading) +
          '</h2><small>' +
          escape(p.meta) +
          '</small>' +
          tablesHtml(p.tables) +
          p.blocks
            .map(
              (b) =>
                (b.heading ? '<h3>' + escape(b.heading) + '</h3>' : '') +
                (b.table ? tableHtml(b.table) : '') +
                (b.quote
                  ? '<blockquote class="src">' + escape(b.lines[0][1]) + '</blockquote>'
                  : b.lines
                      .map(
                        ([k, v]) =>
                          '<p>' + (k ? '<strong>' + escape(k) + '</strong>　' : '') + escape(v) + '</p>',
                      )
                      .join('')),
            )
            .join('') +
          '</article>',
      )
      .join('') +
    '</body></html>'
  )
}

export function exportDocuments(data, current, stage, format, filter) {
  const { title, pages } = documentPages(data, current, stage, filter)
  const suffix = current ? current.id + '-' + (stage || 'document') : stage || 'handbook'
  const name = [data.projectNo, data.projectVersion, suffix].join('-')
  return { name, text: format === 'md' ? markdown(title, pages) : html(title, pages) }
}

export function technicalExport(doc, format) {
  const name = 'design-' + doc.id + '-' + doc.route.slice(0, 8) + '-v' + doc.revision
  const text =
    format === 'md'
      ? doc.markdown
      : html('接口设计 · ' + doc.id, [
          {
            heading: doc.service || doc.id,
            meta: 'v' + doc.revision,
            blocks: [{ lines: [['', doc.markdown]] }],
          },
        ])
  return { name, text }
}

export function saveDocument({ name, text }, format) {
  const type = format === 'md' ? 'text/markdown' : 'text/html'
  const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').slice(0, 210) + '.' + format
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
