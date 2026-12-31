// Diff against the last authorized plan, never an intermediate draft.
import {hash} from './common.mjs'
import {behavior} from './impact.mjs'
const fields=['title','goal','boundary','acceptance']
const parts=text=>text.split(/[。；;\n]+/).map(s=>s.trim()).filter(Boolean)
function clauses(before,row){
 const delta=[]
 for(const field of fields){
  if(before[field]===row[field])continue
  const a=parts(before[field]),b=parts(row[field])
  let start=0
  while(start<a.length&&a[start]===b[start])start++
  while(a.length>start&&b.length>start&&a.at(-1)===b.at(-1)){a.pop();b.pop()}
  for(const [action,list] of [['remove',a],['add',b]])
   for(const text of list.slice(start))delta.push({field,action,text})
 }
 return delta
}
const restricted=/并|且|以及|和后台|后端|规则|同步|迁移|权限|角色|可见|鉴权|授权|脱敏|删除|校验|必填|接口|请求|响应|返回|导出|逻辑|数据|跳转|范围|状态|服务|条件|限制|[，,]|并且|同时|\b(?:api|role|auth)\b/i
const presentation=text=>!restricted.test(text)&&/^(?:仅|只)?(?:调整|修改|更新)?(?:前端)?(?:按钮文案|按钮颜色|按钮样式|页面文案|标题文案|提示文案|布局|样式|字号|间距|配色|文案)/.test(text)
const sameScope=(a,b)=>['product','method','owner'].every(k=>a[k]===b[k])&&hash(a.assignments)===hash(b.assignments)
const endpoint=/^((?:GET|POST|PUT|PATCH|DELETE) (?:\/[\w:{}-]+)+)\s+/
function apiChange(text){
 const api=text.match(endpoint)?.[1]
 if(!api)return
 const tail=text.slice(api.length).trim()
 if(/^(?:新增|增加|调整|移除|修改|删除)(?:可选|必填|请求|响应|返回|字段|参数)[\w .一-龥-]{0,60}$/.test(tail)&&
   !/权限|角色|鉴权|前端|页面|展示|同时|并|以及|服务|脱敏|授权|逻辑|语义|改变|改为|行为|范围|数据/.test(tail))return api
}
export function editScope(before,row){
 const changes=clauses(before,row)
 if(before.needsDraft||!sameScope(before,row)||!changes.length)return
 if(changes.every(c=>presentation(c.text))){
  const topics=new Set(['display.page'])
  for(const c of changes)topics.add(c.text.includes('文案')?'display.copy':'display.layout')
  return {display:true,roles:['front','ui'],touches:topic=>topics.has(topic)}
 }
 if(changes.every(c=>apiChange(c.text)))return {roles:['back','front'],touches:topic=>topic.startsWith('technical.')}
}
export function snapshot(row){
 const proto=row.prototype
 return {
  product:row.product,owner:row.owner,method:row.method,assignments:row.assignments,
  ...Object.fromEntries(fields.map(k=>[k,row[k]])),
  decisions:(row.decisions??[]).map(({topic,value,status,source})=>({topic,value,status,source})),
  facts:hash(row.consults??[]),visuals:hash(row.visuals??[]),
  behavior:hash(proto?.pages?[proto.pages.map(behavior),proto.defaultDevice,proto.note,proto.title,proto.normsRevision,proto.implementationRevision]:proto?.digest??null),
  display:hash(proto?.pages?.map(p=>[p.title,p.actions.map(a=>a.label),p.design,p.placements,p.columnOrder,p.kits])??null)
 }
}
function classify(p,delta,routes){
 const jobs=p.jobs
 const selected=new Set()
 const one=(kind,route)=>{
  const matches=jobs.filter(t=>t.kind===kind&&(!route||route===t.route))
  if(matches.length!==1)return false
  selected.add(matches[0].key)
  return true
 }
 for(const entry of delta){
  const {topic,text}=entry
  if(topic){
   if(topic.startsWith('display.')&&!restricted.test(text)){
    if(!one('front'))return
   }else if(topic==='business.retention'&&!restricted.test(text.replace(/数据/g,''))){
    if(!one('back'))return
   }else return
   continue
  }
  if(presentation(text)&&!routes.some(r=>r.alias&&text.includes(r.alias))){
   if(!one('front'))return
   continue
  }
  // An endpoint must have exactly one publisher in the approved plan.
  const api=apiChange(text)
  if(api){
   const publishers=jobs.filter(j=>j.kind==='contract'&&(j.result??j.priorContract)?.interfaces?.some(i=>i.method+' '+i.path===api))
   if(publishers.length!==1||!one('contract',publishers[0].route)||!one('back',publishers[0].route))return
   continue
  }
  const names=routes.filter(r=>r.alias&&text.includes(r.alias))
  if(names.length!==1||!text.startsWith(names[0].alias)||restricted.test(text.slice(names[0].alias.length)))return
  const rest=text.slice(names[0].alias.length).trim()
  if(presentation(rest)){if(!one('front',names[0].key))return}
  else if(!/^(?:仅|只)?(?:调整|修改|更新)?(?:内部缓存|缓存时长|日志格式|索引优化|保留期)/.test(rest)||!one('back',names[0].key))return
 }
 return selected
}
export function assess(p,row,routes){
 const before=p.baseline,now=snapshot(row)
 if(!before||!sameScope(before,now)||before.facts!==now.facts||before.behavior!==now.behavior)return
 const delta=clauses(before,now)
 const retained=[]
 for(const d of now.decisions){
  const prev=before.decisions.find(v=>v.topic===d.topic)
  if(!prev||prev.status!==d.status||d.status==='linked'&&d.source!==prev.source)return
  if(prev.value===d.value)retained.push(d.topic)
  else delta.push({topic:d.topic,previous:prev.value,text:d.value})
 }
 if(now.decisions.length!==before.decisions.length)return
 if(now.display!==before.display||now.visuals!==before.visuals)delta.push({topic:'display.page',text:'原型或设计参考已更新'})
 const selected=classify(p,delta,routes)
 if(!selected)return
 return {selected,delta,retained}
}

// Implementations depending on code must recheck their own downstream chain.
// Interface consumers wait for the new schema before any rework is issued.
export function invalidateJobs(p,keys,change){
 const direct=new Set(keys),changed=new Set(direct)
 for(const key of changed){
  const job=p.jobs.find(t=>t.key===key)
  if(job.kind!=='contract')for(const t of p.jobs)if(t.after.includes(key))changed.add(t.key)
 }
 for(const t of p.jobs){
  if(!changed.has(t.key))continue
  if(t.kind==='contract'&&t.result)t.priorContract=t.result
  if(t.result){
   t.priorReceipt=t.result.receipt
   if(direct.has(t.key)&&t.kind!=='contract')t.previousCommit=t.result.commit
  }
  for(const prop of ['claim','handoff','result','lastFailure','peer','lastPeerAck','showcase','autoRepairs'])delete t[prop]
  // Later approvals for other jobs must never replace this job's brief.
  t.jobChange={...change,reason:direct.has(t.key)?'direct':'implementation_dependency'}
  t.attempt++
 }
 if(changed.size)for(const prop of ['test','failedTest','browserReceipt'])delete p[prop]
 return [...changed]
}
export function partition(p,changed){
 const pending=p.jobs.filter(t=>!changed.includes(t.key)&&t.after.some(k=>p.jobs.find(j=>j.key===k)?.priorContract)).map(t=>t.key)
 const kept=p.jobs.filter(t=>!changed.includes(t.key)&&!pending.includes(t.key)).map(t=>t.key)
 return {changed,kept,pending}
}
export function compatible(previous,next){
 if(!previous?.length||!next?.length)return false
 return previous.every(api=>{
  const n=next.find(v=>v.method===api.method&&v.path===api.path)
  if(!n)return false
  const same=key=>Object.entries(api[key]).every(([field,type])=>n[key][field]===type)
  return same('response')&&same('request')&&Object.entries(n.request).every(([key,type])=>Object.hasOwn(api.request,key)||type.endsWith('?'))
 })
}
