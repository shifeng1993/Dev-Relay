// Only the fixed local renderer runs. The model supplies labels and example data.
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {check,hash} from './common.mjs'
import {clean,inspect} from './knowledge.mjs'

const options=(s,max,optional=false)=>{
  if(optional&&s==='-')return []
  const parts=s.split(/[,，]/).map(t=>t.trim())
  check(parts.length<=max&&parts.every(t=>clean(t,1,28))&&new Set(parts).size===parts.length,'prototype_labels')
  return parts
}
export function design(book,args){
  const [layout,title,fields,filters,actions,examples,note]=args
  check(args.length===7&&['list','form','detail'].includes(layout)&&clean(title,2,48)&&clean(note,2,240),'prototype_fields')
  const names=options(fields,8)
  const tools=options(filters,4,true)
  const buttons=options(actions,4)
  check(layout==='list'||!tools.length,'prototype_filters')
  const rows=examples==='-'?[]:examples.split('|').map(line=>line.split(/[,，]/).map(t=>t.trim()))
  check(rows.length<=(layout==='list'?8:1)&&rows.every(row=>row.length===names.length&&row.every(t=>clean(t,1,60))),'prototype_rows')
  const knowledge=inspect(book)
  const page=knowledge.pinned.find(t=>t.topic==='display.pageSize')
  const pageSize=layout==='list'&&page&&!knowledge.differences.some(t=>t.topic===page.topic)&&/^[1-9]\d{0,2}$/.test(page.value)?Number(page.value):null
  return {layout,title,fields:names,filters:tools,actions:buttons,rows,note,pageSize,
    normsRevision:book.norms?.revision??0,implementationRevision:book.implementation?.revision??0}
}
export const fileName=(id,p)=>'prototype-'+id+'-v'+p.version+'-'+hash(p).slice(0,10)+'.html'
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8')
export function savePreview(dir,id,p){
  check(/^[a-zA-Z][a-zA-Z0-9._-]{0,39}$/.test(id)&&Number.isSafeInteger(p.version),'bad_section_id')
  const path=join(dir,fileName(id,p))
  const json=JSON.stringify({id,p}).replaceAll('<','\\u003c')
  const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>低保真原型 · ${id} v${p.version}</title><style>body{background:#f1f4f5;margin:0;padding:clamp(12px,4vw,56px)}main{max-width:1060px;margin:auto}${read('./prototype.css')}${read('./journey.css')}</style>
<main></main><script>${read('./replay.js')}
${read('./split.mjs').replaceAll('export function ','function ')}
${read('./annotate.js')}
${read('./design.js')}
${read('./studio.mjs').replaceAll('export function ','function ')}
${read('./visual.js')}
${read('./studio.js')}
${read('./journey.js')}
${read('./prototype.js')}
const data=${json}
renderPrototype(document.querySelector('main'),data.id,data.p)
</script></html>`
  writeFileSync(path,html,{mode:0o600})
  return path
}
export function previews(doc,dir){
  return [...doc.sections,...doc.boards].filter(t=>t.prototype).map(t=>savePreview(dir,t.id,t.prototype))
}
