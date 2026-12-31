// Local, static evidence only. Never import or execute application code during search.
import {posix} from 'node:path'
import {indexFiles,discover} from './workspace.mjs'

import {scanComponentFile,bindings,patterns,pascal,packageName} from './component-evidence.mjs'

const groups=[
 ['查询','筛选','搜索','检索','过滤','search','filter','query'],
 ['列表','明细','表格','分页','table','list','grid','pagination'],
 ['日期','起止','时间','时段','date','time','range','picker'],
 ['导出','下载','export','download'],['上传','导入','upload','import'],
 ['表单','编辑','新增','form','edit','create'],['树','组织','部门','tree','org','department'],
 ['按钮','button','btn'],['图表','趋势','统计','chart','trend'],['详情','detail'],
 ['选择','下拉','多选','select','picker'],['弹窗','弹框','对话框','modal','dialog','drawer'],
 ['状态','标签','status','badge','tag'],['告警','报警','alarm','alert'],['巡检','inspect','patrol'],
 ['工单','workflow','ticket'],['监控','monitor'],['资产','asset'],['权限','permission','auth']
]
const words=s=>s.replace(/([A-Z]+)([A-Z][a-z])/g,'$1 $2').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().match(/[a-z][a-z\d]+|[\u3400-\u9fff]+/g)??[]
function tokens(value){
 const out=new Set()
 for(const word of words(value)){
  if(/^[a-z]/.test(word)){if(!/^(src|index|components?|views?|pages?|tsx|vue|react|jsx|default|return|class|render|data|props|import|from|const|function|true|false)$/.test(word))out.add(word)}
  else for(let i=0;i<word.length-1;i++)out.add(word.slice(i,i+2))
 }
 return out
}
const distinct=(items,n=12)=>[...new Set(items)].slice(0,n)
const uiPackage=/^(?:antd|element-plus|element-ui|@ant-design|ant-design-vue|@mui|@arco-design|naive-ui|vuetify|@headlessui|@radix-ui)(?:\/|$)/
function librarySlot(c,vue){
 if(!packageName(c.source)||c.path||!c.uses.length||!/^[$A-Z_][\w$]*$|^default$/.test(c.exported))return
 const names=new Set([c.exported,...c.uses.map(e=>pascal(e.tag.split('.').at(-1)))])
 const slot=['Button','Tag','Input'].find(type=>[...names].some(n=>n===type||n.endsWith(type)&&/^[A-Z][A-Za-z0-9]{0,10}$/.test(n.slice(0,-type.length))))?.toLowerCase()
 if(!slot||[...names].some(n=>/delete|remove|upload|download|export|submit|save|permission|auth|logout|payment|password/i.test(n)))return
 // A binding name alone is insufficient for an unknown library.
 const known=(vue?['ant-design-vue','element-plus']:['antd']).includes(c.source)
 const sample=c.uses.find(e=>{
  if(e.resolution==='plugin-match')return false
  if(slot==='input')return vue?e.events.some(k=>['update:value','update:modelValue'].includes(k)):e.props.includes('value')&&e.events.includes('onChange')
  return e.slots.includes(vue?'default':'children')&&(slot==='tag'||e.events.includes(vue?'@click':'onClick'))
 })
 if(!sample&&!known)return
 const model=vue&&slot==='input'?(sample?.events.includes('update:modelValue')||c.source==='element-plus'?'modelValue':'value'):undefined
 return {slot,model,sample:sample??c.uses[0]}
}
function componentName(file){
 const base=posix.basename(file).split('.')[0]
 return pascal(base==='index'?posix.basename(posix.dirname(file)):base)
}
function resolveFile(files,t,file,src){
 const dir=t.dir,vue=t.kind==='vue3'
 const base=src.startsWith('.')?posix.join(posix.dirname(file),src):src.startsWith('@/')?posix.join(dir,'src',src.slice(2)):null
 if(!base||base.startsWith('../'))return
 for(const ext of ['','.vue','.tsx','.jsx','.ts','.js','/index.vue','/index.tsx','/index.jsx','/index.ts','/index.js']){
  if((vue||!(base+ext).endsWith('.vue'))&&Object.hasOwn(files,base+ext)&&sourceFile(base+ext,t))return base+ext
 }
}
// In a nested SPA only inherit UI installation evidence from ancestor entry points.
function hostEntry(file,t){
 if(t.kind!=='vue3'||t.dir==='.')return false
 for(let dir=posix.dirname(t.dir);;dir=posix.dirname(dir)){
  const relative=posix.relative(dir,file)
  if(/^(?:src\/)?(?:main|bootstrap)\.[cm]?[jt]s$/.test(relative))return true
  if(dir==='.'||dir===posix.dirname(dir))return false
 }
}
function sourceFile(file,t){
 return (t.dir==='.'||file.startsWith(t.dir+'/'))&&!t.exclude?.some(d=>file.startsWith(d+'/'))&&
  !/(^|\/)(tests?|__tests__|fixtures?|stories|mocks?|vendor|generated|e2e|scripts?)\/|\.(spec|test|stories)\./i.test(file)&&
  (/\.(?:[cm]?[jt]sx?|mdx?|less|css|scss)$/.test(file)||t.kind==='vue3'&&file.endsWith('.vue'))
}
// Keep only pointers to matching headings or already-authorized Hub search results.
function referenceMatcher(components){
 const names=new Map()
 for(const c of components){
  for(const name of [c.name,c.exported,...c.aliases]){
   const key=pascal(name.split('.').at(-1))
   if(key.length<3||key==='default')continue
   names.set(key,names.has(key)&&names.get(key)!==c?null:c)
  }
 }
 return (text,ref)=>{
  for(const token of text.match(/[a-zA-Z][\w-]*/g)??[]){
   const c=names.get(pascal(token))
   if(!c)continue
   const docs=c.docs??=[]
   if(docs.length<5&&!docs.some(d=>ref.file?d.file===ref.file:d.reference===ref.reference))docs.push(ref)
  }
 }
}
export function linkReferences(reuse,refs){
 if(!reuse.components||!Array.isArray(refs))return
 const link=referenceMatcher(reuse.components)
 refs.forEach((r,i)=>link([r.topic,r.source,r.summary,r.excerpt].join(' '),{reference:i+1}))
}
export function componentIndex(files,t,query=''){
 const vue=t.kind==='vue3'
 const catalog=new Map(),wrappers=new Map(),pages=[],styles=new Set(),libraries=new Set()
 const colors=new Set(),radii=new Set()
 const needs=tokens(query.slice(0,1200))
 const relevant=groups.filter(g=>g.some(term=>needs.has(term)||/[\u3400-\u9fff]/.test(term)&&query.includes(term)))
 const match=text=>{
  const tags=tokens(text),hits=[]
  let score=0
  for(const w of tags)if(needs.has(w)){hits.push(w);score+=4}
  for(const g of relevant)if(g.some(k=>tags.has(k))){score+=3;hits.push(g[0])}
  return {score,hits:distinct(hits,6)}
 }
 const entry=(name,source,exported,path)=>{
  const key=[path||source,exported].join('#')
  if(!catalog.has(key))catalog.set(key,{name,source,exported,path,uses:[],declared:[]})
  return catalog.get(key)
 }
 const modules=new Map(),skipped=[],documents=[]
 for(const file of Object.keys(files)){
  if(hostEntry(file,t)){
   const content=files[file]
   if(content.length<=1024*1024){
    const m=scanComponentFile(file,content.toString())
    modules.set(file,{...m,uses:[],globals:[]})
   }
   continue
  }
  if(!sourceFile(file,t))continue
  if(/\.mdx?$/i.test(file)){documents.push(file);continue}
  const bytes=files[file]
  if(bytes.length>1024*1024)continue
  if(/\.(less|css|scss)$/.test(file)){
   for(const m of bytes.toString().matchAll(/(--[\w-]*(?:color|radius|space|font|primary)[\w-]*)\s*:\s*([^;{}\n]+)/gi)){
    if(styles.size<20)styles.add(m[1])
    const value=m[2].trim()
    if(/-(?:color-primary|primary-color|primary)$/i.test(m[1])&&/^#[\da-f]{6}$/i.test(value))colors.add(value)
    if(/-radius(?:-base)?$/i.test(m[1])&&/^\d{1,2}px$/.test(value)&&parseInt(value)<=32)radii.add(parseInt(value))
   }
   continue
  }
  if(!(/\.[cm]?[jt]sx?$/.test(file)||vue&&file.endsWith('.vue')))continue
  const text=bytes.toString()
  if(vue&&/\.[jt]sx$/.test(file)&&!/(?:from\s+['"]vue['"]|jsxImportSource\s+vue)/.test(text))continue
  if(vue&&/from\s+['"]react['"]/.test(text)||!vue&&/from\s+['"]vue['"]/.test(text))continue
  const mod=scanComponentFile(file,text)
  if(mod.incomplete&&skipped.length<10)skipped.push(file)
  if(mod.uses.length||mod.exports.size||mod.stars.length||mod.globals.length||mod.plugins.length||mod.css.length)modules.set(file,mod)
  const component=/(^|\/)(components?|widgets|ui|shared|controls|packages)\//i.test(file)
  if(component&&/\.(?:vue|jsx?|tsx)$/.test(file)){
   const name=componentName(file)
   if(/^[A-Z]\w+$/.test(name)){
    const item=entry(name,file,'default',file)
    const decl=text.match(/(?:defineProps\s*<|(?:type|interface)\s+\w*Props\s*=?\s*)\s*\{([^}]{1,1600})\}/)?.[1]??''
    item.name=name
    item.declared=distinct([...decl.matchAll(/(\w+)\??\s*:/g)].map(m=>m[1]))
    const slot=vue?/<slot(?:\s|\/|>)/.test(text):/\bchildren\b/.test(text)&&/\bexport\s+default\b/.test(text)
    if(slot&&!/\b(?:fetch|axios|request|useStore|useRouter|useRoute|useContext|useSelector|useDispatch|inject)\b/.test(text)&&!/required\s*:\s*true/.test(text)&&!decl.match(/(?:^|[;,\n])\s*(?!children\b)\w+\s*:/)&&
      /^(?:[\p{L}\p{N}_. -]+\/)*[\p{L}\p{N}_. -]+$/u.test(file))
     item.slot=/Button$/.test(name)?'button':/Tag$/.test(name)?'tag':undefined
   }
  }
  const page={file,usage:[],...match(file+' '+text.slice(0,32000).replace(/<script[^>]*>[\s\S]*?<\/script>/gi,'').replace(/\bimport[^;'\n]*['"][^'"]*['"]/g,''))}
  if(component)wrappers.set(file,page)
  else if(page.score&&(/\.(?:vue|[jt]sx)$/.test(file)||/<[A-Z]/.test(text)))pages.push(page)
  mod.page=page
  mod.component=component
 }
 const links=bindings(modules,(file,src)=>resolveFile(files,t,file,src))
 const registrations=vue?links.registrations:[]
 for(const r of registrations)libraries.add(packageName(r.library))
 const plugins=registrations.filter(r=>!r.options&&/^(?:default|[A-Z][\w$]*)$/.test(r.exported))
  .filter((r,i,all)=>all.findIndex(other=>other.library===r.library&&other.exported===r.exported)===i)
  .map(({library,exported})=>({library,exported,css:[...(links.css.get(packageName(library))??[])]}))
 for(const [file,{page,component,uses}] of modules){
  for(const use of uses){
   if(use.tag.includes('-')&&(!vue||/^router-|^transition-|^keep-alive/.test(use.tag)))continue
   const name=pascal(use.tag)
   const ref=links.lookup(file,name)
   if(!ref&&(!vue||/^(?:Teleport|KeepAlive|Transition|Suspense|RouterView|RouterLink)$/.test(name)))continue
   const source=ref?.src??'global'
   const item=entry(name,source,ref?.exported??name,ref?.path)
   const lib=ref&&!ref.path&&packageName(source)
   if(lib)libraries.add(lib)
   item.uses.push({...use,file,source,score:page.score,component,
    resolution:!ref?'unresolved':links.globals.get(name)===ref?'registered':'import'})
   page.usage.push(name)
  }
 }
 // Resolve auto-registered tags only when a matching component definition is unique.
 const definitions=new Map()
 for(const c of catalog.values())if(c.path&&c.exported==='default'){
  definitions.set(c.name,definitions.has(c.name)?null:c)
 }
 for(const [key,c] of catalog)if(c.source==='global'&&!links.globals.has(c.name)&&definitions.get(c.name)){
  const def=definitions.get(c.name)
  for(const use of c.uses)def.uses.push({...use,resolution:'local-match'})
  def.inferred=true
  catalog.delete(key)
 }
 for(const [key,c] of catalog)if(c.source==='global'&&!links.globals.has(c.name)&&!definitions.has(c.name)){
  const ref=links.observed.get(c.name)
  const def=ref&&catalog.get([ref.src,ref.exported].join('#'))
  if(!def)continue
  for(const use of c.uses)def.uses.push({...use,source:def.source,resolution:'plugin-match'})
  def.inferred=true
  catalog.delete(key)
 }
 const example=({file,line,tag,source,props,events,slots,resolution})=>({
  file,line,tag,source,props,events,slots,resolution,
  with:distinct(modules.get(file).page.usage.filter(n=>n!==pascal(tag)),6)
 })
 const candidates=[],slots=[],families=new Map()
 for(const c of catalog.values()){
  if(c.source==='global'){
   for(const {tag} of c.uses){
    const prefix=tag.includes('-')?tag.split('-')[0]:tag.match(/^[A-Z]+(?=[A-Z][a-z])|^[A-Z][a-z]+(?=[A-Z])/)?.[0]?.toLowerCase()
    if(!prefix)continue
    if(!families.has(prefix))families.set(prefix,new Set())
    families.get(prefix).add(tag)
   }
  }
  const examples=c.uses.sort((a,b)=>b.score-a.score||Number(a.component)-Number(b.component))
  const props=distinct([...c.declared,...examples.flatMap(e=>e.props)])
  const events=distinct(examples.flatMap(e=>e.events))
  const wrapper=wrappers.get(c.path)
  const wraps=distinct(wrapper?.usage??[],8)
  const aliases=distinct(examples.map(e=>e.tag),32)
  const direct=match([c.name,c.exported,c.path,c.source,...aliases,...props,...events].join(' '))
  const nested=match(wraps.join(' '))
  const evidence=examples.filter(e=>!e.component)
  const context=evidence[0]?.score??0
  const uses=new Set(examples.map(e=>e.file)).size
  const score=direct.score*3+Math.min(20,examples[0]?.score||0)+Math.min(4,uses)+(c.path?4:0)-(uiPackage.test(c.source)?3:0)
  if(c.slot&&c.path&&uses)slots.push({slot:c.slot,path:c.path,sample:examples[0],score:score+context})
  const global=c.source==='global'
  const control=(!global||plugins.length&&plugins.length<=4&&!links.globals.has(c.name)&&!definitions.has(c.name))&&librarySlot(c,vue)
  if(control){
   const css=links.css.get(packageName(c.source))
   const path=global?{global:c.name,tag:control.sample.tag,plugins,model:control.model}:
    {library:c.source,exported:c.exported,model:control.model,css:css?[...css]:undefined}
   slots.push({slot:control.slot,sample:control.sample,path,score:score+context})
  }
  if(needs.size&&!direct.score&&!nested.score&&!context&&!wrapper?.score)continue
  candidates.push({name:c.name,registrations:global?registrations.map((_,i)=>i+1):undefined,aliases:aliases.slice(0,6),path:c.path,source:c.source,exported:c.exported,slot:c.slot||control?.slot,examples,props,events,uses,wraps,inferred:c.inferred,
   matched:distinct([...direct.hits,...nested.hits,...(wrapper?.hits??[])]),
   score:score+Math.min(14,nested.score*2)+Math.min(8,wrapper?.score??0)+(evidence.length?4:0),
  })
 }
 candidates.sort((a,b)=>b.score-a.score||b.uses-a.uses||a.name.localeCompare(b.name))
 const reusable={},evidence={}
 const local=c=>Number(typeof c.path==='string')
 for(const c of slots.sort((a,b)=>local(b)-local(a)||b.score-a.score))if(!reusable[c.slot]){
  reusable[c.slot]=c.path
  evidence[c.slot]=example(c.sample)
 }
 const components=candidates.slice(0,16).map(({examples,...info})=>{
  const seen=new Set(),samples=[]
  for(const e of examples){
   if(seen.has(e.file))continue
   seen.add(e.file)
   samples.push(example(e))
   if(samples.length===3)break
  }
  return {...info,patterns:patterns(examples),examples:samples}
 })
 const link=referenceMatcher(components)
 for(const file of documents){
  const raw=files[file]
  if(raw.length>1024*1024)continue
  let fenced=false,line=0
  for(const text of raw.toString().split('\n')){
   line++
   if(/^\s*(?:```|~~~)/.test(text))fenced=!fenced
   if(!fenced&&/^#{1,6}\s/.test(text))link(text.slice(0,240),{file,line})
  }
 }
 const globalFamilies=[...families].map(([prefix,tags])=>({prefix,tags:[...tags].sort().slice(0,20),count:tags.size})).sort((a,b)=>b.count-a.count).slice(0,12)
 const theme={primary:colors.size===1?[...colors][0]:undefined,radius:radii.size===1?[...radii][0]:undefined}
 return {framework:t.kind,dir:t.dir,theme,globalFamilies,registrations,plugins:vue?links.plugins:[],skipped,libraries:[...libraries],themeTokens:[...styles],reusable,
  components,evidence,pages:pages.sort((a,b)=>b.score-a.score).slice(0,6).map(p=>({file:p.file,matched:p.hits,components:distinct(p.usage)}))}
}
export function recommendations(git,query,id){
 const report=discover(git)
 const all=report.targets.filter(t=>t.role==='front')
 const selected=all.find(t=>t.id===(id||report.selected))
 const targets=selected?[selected]:all.filter((t,i)=>all.findIndex(a=>a.kind===t.kind&&a.dir===t.dir)===i)
 if(id&&!selected)throw Error('unknown_target')
 if(targets.length!==1)return {status:targets.length?'needs_choice':'unrecognized',targets:targets.map(({id,dir,kind})=>({id,dir,kind}))}
 const stats={},files=Object.create(null)
 for(const row of indexFiles(git,stats,f=>sourceFile(f,targets[0])||hostEntry(f,targets[0]),1024*1024)){
  // Lazy reads keep multi-app repositories out of a single source snapshot.
  Object.defineProperty(files,row.file,{enumerable:true,get:row.load})
 }
 return {status:'ready',stats,...componentIndex(files,targets[0],query)}
}
