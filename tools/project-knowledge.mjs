// Read tracked files only. Keep parsed snippets in this MCP process, never in a Hub request.
import {inflateRawSync} from 'node:zlib'
import {wordEntry} from './word-entry.mjs'
import {createHash} from 'node:crypto'
import {posix} from 'node:path'
import {indexFiles} from './workspace.mjs'
import {knowledgeKind,scopeOf,sections} from './knowledge-files.mjs'
const cache=new Map()
const privateValue=/(?:password|passwd|token|api[ _-]?key|access[ _-]?key|secret|密码|密钥)\s*["']?\s*[:=：]|\b[A-Z]:[\\/]|\/(?:Users|home)\/|-----BEGIN|\b(?:sk-|gh[pousr]_|github_pat_)[\w-]{10,}|bearer\s+\S+|https?:\/\/[^\s/]+@/i
const heading=[/目标|需求背景|goals?|objectives?/i,/范围|scope/i,/现状|context/i,/架构|流程|时序|architecture|flow/i,/实现方案|技术方案|详细设计|solution|detailed design/i,/接口|契约|api|interfaces?/i,/存储|数据库|表结构|storage|schema/i,/风险|回退|回滚|risk|rollback/i,/自测|测试|验收|test/i,/实现核对|evidence/i]
const under=(dir,file)=>dir==='.'||file===dir||file.startsWith(dir+'/')
const compact=s=>s.replace(/^[-#*>\s]+/,'').trim().slice(0,220)
function readWord(data){
 const {bytes,method,size}=wordEntry(data)
 const payload=method===8?inflateRawSync(bytes,{maxOutputLength:4194304}):bytes
 if(payload.length!==size)throw Error('invalid_document')
 const xml=payload.toString('utf8')
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('invalid_document')
 return xml.split('</w:p>').map(p=>{
  const title=/<w:pStyle\s+[^>]*w:val="(?:heading|标题)?\s*[1-6]"/i.test(p)
  const text=[...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map(x=>x[1]).join('')
  return (title?'## ':'')+text
 }).join('\n')
}
function parse(file,bytes){
 const kind=knowledgeKind(file),text=/\.docx$/i.test(file)?readWord(bytes):bytes.toString('utf8').replace(/^\uFEFF/,'')
 if(!text.trim()||privateValue.test(text)||/[\0\uFFFD]/.test(text))return
 const lines=text.split(/\r?\n/),front=lines[0].trim()==='---'
 const end=front?lines.indexOf('---',1):-1
 if(front&&end<1)return
 const attrs=front?lines.slice(1,end).join('\n'):''
 const globField=front&&/^globs?\s*:/im.test(attrs)
 const globs=[]
 if(globField){
  const raw=attrs.match(/^globs?\s*:[ \t]*([^\n]*(?:\n[ \t]+-[^\n]*)*)/im)?.[1]??''
  for(const pat of raw.replace(/^\[|\]$/g,'').split(/,|\n/)){
   const g=pat.trim().replace(/^-\s+/,'').replace(/^['"]|['"]$/g,'')
   if(!g)continue
   if(g.length>120||!/^[\p{L}\p{N}_.*?/-]+$/u.test(g)||g.includes('..')||globs.length>=12)return
   globs.push(g)
  }
  if(!globs.length)return
 }
 const snippets=[],order=new Set()
 let fenced=false
 for(let i=0;i<lines.length;i++){
  const raw=lines[i].trim()
  if(i<=end&&!(kind==='skill'&&/^description\s*:/i.test(raw)))continue
  if(/^(```|~~~)/.test(raw)){fenced=!fenced;continue}
  if(fenced||!raw||/^(?:<|!\[)/.test(raw))continue
  if(kind==='template'){
   const slot=raw.match(/\{\{(\w+)\}\}/)?.[1]
   const field=sections.includes(slot)?slot:(/^#{1,6}\s/.test(raw)||/\.txt$/i.test(file)&&raw.length<40)?sections[heading.findIndex(p=>p.test(raw))]:null
   if(field)order.add(field)
   if(!/^#/.test(raw)&&!field)continue
  }
  const value=compact(raw.replace(/^description\s*:\s*/i,''))
  if(value&&snippets.length<384)snippets.push({line:i+1,text:value,heading:/^#/.test(raw)})
 }
 if(!snippets.length)return
 const meta={file,kind,line:snippets[0].line,digest:createHash('sha256').update(bytes).digest('hex').slice(0,24)}
 if(kind==='template')meta.sections=[...order]
 return {meta,globs,scope:scopeOf(file),snippets}
}
function terms(q){
 const out=new Set()
 for(const word of q.toLowerCase().match(/[a-z0-9]{2,}|[\u3400-\u9fff]+/g)??[]){
  if(/^[a-z0-9]/.test(word))out.add(word)
  else for(let i=0;i<word.length-1;i++)out.add(word.slice(i,i+2))
 }
 return [...out].slice(0,60)
}
function conflicts(rules){
 const values=new Map(),out=[]
 for(const {text,file,line} of rules){
  for(const [key,re] of [['pageSize',/(?:每页|pageSize)\s*(?:默认|显示|为|[:=：])?\s*(\d+)/i],['indent',/(\d+)\s*(?:个)?空格缩进/],['manager',/(?:包管理器|packageManager)\s*[:=：]?\s*(pnpm|npm|yarn)\b/i]]){
   const value=text.match(re)?.[1]
   if(!value)continue
   const previous=values.get(key),current={file,line,value}
   if(previous&&value!==previous.value&&out.length<6)out.push({key,previous,current})
   else values.set(key,current)
  }
 }
 return out
}
export function scanKnowledge(git,{file,query=''}={}){
 const commit=git('rev-parse','HEAD'),branch=git('branch','--show-current')
 const target=file??(git('rev-parse','--show-prefix').replace(/\/$/,'')||'.')
 if(typeof target!=='string'||target.length>480||target!=='.'&&(/[:\\\x00-\x1f]/.test(target)||target.split('/').some(s=>!s||s==='.'||s==='..')))throw Error('invalid_path')
 const stats={parsed:0,reused:0,omitted:0},catalog=[],choices=[],rules=[]
 const observations=[],all=[]
 const words=terms(String(query).slice(0,600))
 const score=s=>words.reduce((n,w)=>n+Number(s.includes(w)),0)
 let budget=0
 const include=f=>knowledgeKind(f)||f===target&&/\.(?:[jt]sx?|vue|java|go)$/.test(f)||posix.basename(f)==='package.json'&&under(posix.dirname(f),target)
 for(const row of indexFiles(git,stats,include,5242880)){
  if(!knowledgeKind(row.file)){
   const data=row.load()
   if(data.length>512*1024)continue
   const lines=data.toString().split('\n')
   for(let i=0;i<lines.length&&observations.length<24;i++){
    const m=lines[i].match(/\bpageSize["']?\s*[:=]\s*(\d+)\b/i)
    const manager=lines[i].match(/"packageManager"\s*:\s*"(npm|pnpm|yarn)@/i)
    if(m||manager)observations.push({file:row.file,line:i+1,text:m?'pageSize='+m[1]:'packageManager='+manager[1]})
   }
   continue
  }
  let doc=cache.get(row.key)
  if(doc===undefined){
   const bytes=row.load()
   try{doc=bytes.length<=524288||/\.docx$/i.test(row.file)?parse(row.file,bytes)??null:null}
   catch{doc=null}
   stats.parsed++
   if(cache.size>=512)cache.delete(cache.keys().next().value)
   cache.set(row.key,doc)
  }else stats.reused++
  if(!doc){stats.omitted++;continue}
  const {meta,scope,globs,snippets}=doc
  all.push(meta)
  if(!under(scope,target))continue
  if(globs.length&&!globs.some(g=>posix.matchesGlob(posix.relative(scope,target),g)))continue
  const base=score(meta.file.toLowerCase())
  const snippetsByRank=snippets.map(s=>({...s,weight:score(s.text.toLowerCase())})).sort((a,b)=>b.weight-a.weight)
  const rank=snippetsByRank[0].weight+base
  if(meta.kind==='rule')for(const s of snippets)if(/每页|pageSize|空格缩进|包管理器|packageManager/i.test(s.text))rules.push({file:meta.file,...s})
  if(!rank&&['wiki','skill'].includes(meta.kind)&&words.length)continue
  choices.push({meta,scope,rank,lines:snippetsByRank.slice(0,2)})
 }
 if(git('rev-parse','HEAD')!==commit||git('branch','--show-current')!==branch)throw Error('workspace_changed')
 // Keep template ambiguity visible, even in a repository with thousands of wiki pages.
 const priority={template:0,rule:1,skill:2,wiki:3}
 for(const meta of all.sort((a,b)=>priority[a.kind]-priority[b.kind]||scopeOf(a.file).length-scopeOf(b.file).length)){
  const size=JSON.stringify(meta).length+1
  if(catalog.length>=256||budget+size>=63000){stats.truncated=true;break}
  catalog.push(meta)
  budget+=size
 }
 stats.indexed=all.length
 const items=[],seen=new Set(),counts={rule:6,skill:3,wiki:3,template:2}
 for(const {meta,scope,lines} of choices.sort((a,b)=>b.rank-a.rank||b.scope.length-a.scope.length)){
  if(!counts[meta.kind])continue
  const unique=lines.filter(s=>!seen.has(meta.kind+'|'+s.text))
  if(!unique.length)continue
  counts[meta.kind]--
  for(const s of unique)seen.add(meta.kind+'|'+s.text)
  if(meta.kind==='wiki'&&unique[0].heading&&unique[1]&&!unique[1].heading)unique.reverse()
  const [first,second]=unique
  items.push({...meta,scope,line:first.line,text:first.text,...(second?{related:{line:second.line,text:second.text}}:{})})
 }
 return {catalog,context:{commit,branch,target,stats,items,conflicts:conflicts([...rules,...observations]),
  guide:'仅作本机参考，按文件与行号核对原文。Skill 只复用适用步骤，不运行附带脚本。冲突不自动裁决，项目明确决策优先。模板用于章节参考，不覆盖已发布模板。'}}
}
