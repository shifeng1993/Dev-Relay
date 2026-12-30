// A proposal is data. Repository selection and task dependencies are constrained
// to the current project version. No text from a PRD is executed by this module.
import {check,hash} from './common.mjs'
import {connections,products,forProduct} from './baseline.mjs'
import {clean} from './knowledge.mjs'
const short=x=>hash(x).slice(0,24)
const byKey=(a,b)=>a.route.localeCompare(b.route)
const label=r=>r.alias||r.repository.split('/').at(-1)
function roleOf(r){
 const value=label(r)
 const front=/前端|客户端|网页|(?:^|[-_. ])(web|frontend|client)(?:$|[-_. ])/i.test(value)
 const back=/服务|网关|后端|接口|(?:^|[-_. ])(api|backend|service|gateway)(?:$|[-_. ])/i.test(value)
 if(!front&&!back&&r.facts){
  if(r.facts.provides.length||r.facts.routes.length)return 'back'
  if(r.facts.calls.length&&!r.facts.names.length)return 'front'
 }
 return front===back?null:front?'front':'back'
}
function infer(row,all){
 const text=[row.title,row.goal,row.boundary,row.acceptance].join('。').normalize('NFC')
 const sentences=text.split(/[。；;\n]/).map(s=>s.trim()).filter(Boolean)
 const labels=new Map()
 const compact=text.replace(/\s+/g,'')
 for(const r of all){
  const name=label(r)
  if(name.length<2||!text.includes(name))continue
  const list=labels.get(name)??[]
  list.push(r);labels.set(name,list)
 }
 const targets=[],issues=[]
 for(const [name,list] of labels){
  const relevant=sentences.filter(s=>s.includes(name))
  const role=roleOf(list[0])
  if(list.length!==1||!role||[...labels.keys()].some(n=>n!==name&&n.includes(name))){
   issues.push('请核对仓库、分支或职责 · '+name);continue
  }
  if(relevant.some(s=>/不涉及|无需|不改|不调整|不包含|不变|不需要|不依赖|排除|仅参考/.test(s))){
   issues.push('请核对排除范围 · '+name);continue
  }
  const focus=relevant.join('。').slice(0,240)
  const requires=[],uses=[]
  for(const [dep,rows] of labels){
   if(name===dep||rows.length!==1)continue
   const from=name.replace(/\s+/g,''), to=dep.replace(/\s+/g,'')
   const edges=['依赖','调用','使用','等待'].map(verb=>[verb,from+verb+to])
   for(const [verb,edge] of edges){
    if(!compact.includes(edge))continue
    const tail=compact.slice(compact.indexOf(edge)+edge.length)
    if(['调用','使用'].includes(verb)||/^(的)?(接口|契约|协议)/.test(tail))uses.push(rows[0].key)
    else requires.push(rows[0].key)
   }
  }
  targets.push({route:list[0].key,role,focus,requires:[...new Set(requires)],
    ...(uses.length?{uses:[...new Set(uses)]}:{})})
 }
 // Without an explicit alias use a unique role match only when there is a
 // matching responsibility in the confirmed text. Never select all services.
 const roles=[]
 const onlyFront=/(?:仅|只)(?:涉及|调整|修改|改动|改)?(?:前端|页面|文案|样式)/.test(text)
 const onlyBack=/(?:仅|只)(?:涉及|调整|修改|改动|改)?(?:后端|接口|服务端)/.test(text)
 if(!onlyBack&&/前端|页面|列表|交互|按钮|弹窗/.test(text))roles.push('front')
 if(!onlyFront&&/后端|接口|服务|数据库|导出|查询/.test(text))roles.push('back')
 for(const role of roles){
  if(targets.some(t=>t.role===role))continue
  const matches=all.filter(r=>roleOf(r)===role)
  if(matches.length===1&&!/无需|不改|不变|不涉及|排除|仅参考|不需要|不调整|不包含/.test(text))
    targets.push({role,route:matches[0].key,focus:row.boundary.slice(0,240)})
  else issues.push(role==='front'?'请核对前端仓库':'请核对后端仓库')
 }
 if(!targets.length)issues.push('未识别到明确的开发范围')
 if(issues.length)return {issues,targets}
 return {targets}
}

// Routing through a service is evidence for verification, never by itself a change request.
function affected(row,all){
 const text=[row.title,row.goal,row.boundary,row.acceptance].join('。')
 const reusing=/前端|页面|交互|按钮|弹窗/.test(text)&&/(?:复用|沿用)[^，；。\n]{0,30}接口/.test(text)&&
  !/(?:调整|新增|修改|更新|变更|改造|修复)(?:后端|服务端|接口)|(?:后端|服务端|接口)(?:需|需要)?(?:调整|新增|修改|更新|变更|改造|修复)/.test(text)
 const onlyFront=reusing||/(?:仅|只)(?:涉及|调整|修改|改动|改)?(?:前端|页面|文案|样式)|(?:后端|接口)(?:保持)?(?:不变|不改|无需调整)/.test(text)
 const onlyBack=/(?:仅|只)(?:涉及|调整|修改|改动|改)?(?:后端|接口|服务端)|(?:前端|页面)(?:保持)?(?:不变|不改|无需调整)/.test(text)
 if(onlyFront&&onlyBack)return {issues:['请核对实际改动范围']}
 const {links,unresolved}=connections(all)
 const endpoints=[...text.matchAll(/\b(GET|POST|PUT|DELETE|PATCH)\s+(\/[\w/:{}-]+)/gi)].map(m=>[m[1].toUpperCase(),m[2]])
 const paths=new Set([...text.matchAll(/(?:^|[^a-zA-Z0-9/])(\/[\w/:{}-]+)/g)].map(m=>m[1]))
 const match=(method,path)=>paths.has(path)&&(!endpoints.some(([,p])=>p===path)||endpoints.some(([m,p])=>m===method&&p===path))
 const explicit=r=>text.split(/[。；，,;\n]/).some(line=>{
  const n=label(r),i=line.indexOf(n)
  if(i<0||/不涉及|不改|不变|无需|不需要|仅参考|保持原样/.test(line))return false
  return /(?:更新|修改|变更|调整|新增|改造|修复)$/.test(line.slice(0,i).trim())||
   /^(?:需|需要|应|负责)?(?:更新|修改|变更|调整|增加|新增|展示|支持|过滤|实现|改造|修复)/.test(line.slice(i+n.length).trim())
 })
 const passive=r=>!explicit(r)&&(r.facts?.routes.length||/网关|gateway/i.test(label(r))||
  ['复用','经过','通过','沿用','仅联调','仅验证','调用现有','调用已有'].some(word=>text.includes(word+label(r)))||
  ['不变','不改','无需调整','保持不变','仅联调'].some(word=>text.includes(label(r)+word)))
 if(reusing&&all.some(r=>roleOf(r)==='back'&&explicit(r)))return {issues:['请核对复用接口和后端改动范围']}
 const checkOnly=all.filter(r=>passive(r)&&text.includes(label(r)))
 if(!paths.size){
  const candidates=all.filter(r=>!passive(r)&&!(onlyFront&&roleOf(r)==='back'||onlyBack&&roleOf(r)==='front'))
  const base=onlyFront||onlyBack?{...row,boundary:(onlyFront?'仅前端。':'仅后端。')+row.boundary}:row
  const draft=infer(base,candidates)
  if(draft.issues)return draft
  return withImpact(draft.targets,links,checkOnly)
 }
 const hit=links.filter(e=>match(e.method,e.path)||match(e.method,e.contract.path))
 const named=all.filter(r=>explicit(r))
 const back=new Set(hit.map(e=>e.to)),front=new Set(hit.map(e=>e.from).filter(k=>roleOf(all.find(r=>r.key===k))==='front'))
 for(const r of all)if(r.facts?.provides.some(c=>match(c.method,c.path)))back.add(r.key)
 const issues=[]
 if(unresolved.some(e=>match(e.method,e.path)))issues.push('接口调用链缺失或有多个目标，请核对路由')
 if(!hit.length&&!back.size)issues.push('当前提交未识别到该接口，请核对契约')
 const requireFront=!onlyBack&&/前端|页面|交互|按钮|弹窗/.test(text)
 const requireBack=!onlyFront&&/后端|接口|服务端|请求参数|返回字段/.test(text)
 const chosen=named.filter(r=>!(onlyFront&&roleOf(r)!=='front'||onlyBack&&roleOf(r)!=='back'))
 for(const [role,keys,needed] of [['front',front,requireFront],['back',back,requireBack]]){
  if(!needed||chosen.some(r=>roleOf(r)===role&&!passive(r)&&!r.facts?.routes.length))continue
  if(keys.size!==1)issues.push(role==='front'?'请核对前端调用方':'请核对接口提供方')
  else {
   const r=all.find(r=>keys.has(r.key))
   if(!chosen.includes(r))chosen.push(r)
  }
 }
 if(!chosen.length||chosen.some(r=>!roleOf(r)))issues.push('请核对本次实际改动范围')
 if(issues.length)return {issues}
 const targets=chosen.map(r=>({route:r.key,role:roleOf(r),focus:text.slice(0,240),requires:[],uses:[]}))
 return withImpact(targets,hit,checkOnly)

 function withImpact(targets,edges,transit){
  const writes=new Set(targets.map(t=>t.route))
  const verify=new Set(transit.map(r=>r.key))
  const related=edges.filter(e=>writes.has(e.from)||writes.has(e.to)||writes.has(e.via))
  for(const e of related){
   for(const k of [e.from,e.via,e.to])if(k&&!writes.has(k))verify.add(k)
   const a=targets.find(t=>t.route===e.from)
   if(a&&writes.has(e.to)&&!a.uses.includes(e.to))a.uses.push(e.to)
  }
  // Follow callers of changed providers for integration only. Never promote a
  // consumer to an implementation job simply because the graph is connected.
  const seen=new Set(related.filter(e=>writes.has(e.to)).map(e=>e.from))
  for(const k of seen)for(const e of links){
   if(e.to!==k||related.includes(e))continue
   related.push(e)
   seen.add(e.from)
   for(const key of [e.from,e.via])if(key&&!writes.has(key))verify.add(key)
  }
  const evidence=all.filter(r=>writes.has(r.key)||verify.has(r.key))
  if(evidence.some(r=>all.filter(a=>a.repository===r.repository).length>1))return {issues:['同一产品的仓库有多个分支，请核对分支']}
  if(evidence.some(r=>r.stale||['reconcile','deleted'].includes(r.availability)))
   return {issues:['相关仓库有未核对的变更，请先更新接口信息']}
  const impact={verifyOnly:[...verify].filter(k=>!writes.has(k)),links:related.slice(0,100),
   basis:evidence.map(r=>({route:r.key,commit:r.commit,digest:r.digest}))}
  return {targets,impact}
 }
}

export function propose(row,all,designs,spec='auto',productName){
 const names=products(all)
 if(productName!==undefined)check(names.includes(productName)&&(!names.includes(row.product)||productName===row.product),'invalid_plan')
 const product=productName??(names.includes(row.product)?row.product:names.length===1?names[0]:'')
 if(names.length&&!product)return {issues:['请核对本需求的产品范围'],products:names}
 if(product)all=forProduct(all,product)
 let impact

 let targets
 if(spec==='auto'){
  const draft=affected(row,all)
  impact=draft.impact
  if(draft.issues)return draft
  targets=draft.targets
 }else{
  check(typeof spec==='string'&&spec.length<=16000,'invalid_plan')
  try{targets=JSON.parse(spec)}catch{throw Error('invalid_plan')}
 }
 check(Array.isArray(targets)&&targets.length>0&&targets.length<=16,'invalid_plan')
 const routes=new Map(all.map(r=>[r.key,r]))
 const selected=new Map()
 for(const t of targets){
  check(t&&Object.keys(t).every(k=>['role','route','focus','requires','uses'].includes(k))&&
    ['front','back'].includes(t.role)&&clean(t.focus,2,240),'invalid_plan')
  check(routes.has(t.route),'unmapped_source')
  check(!selected.has(t.route),'duplicate_route')
  selected.set(t.route,t.role)
 }
 const services=targets.filter(t=>t.role==='back').map(t=>t.route)
 const nodes=targets.map(t=>{
  const uses=t.uses===undefined?(t.role==='front'?services:[]):t.uses
  const requires=t.requires===undefined?[]:t.requires
  for(const items of [uses,requires])check(Array.isArray(items)&&items.length<16&&new Set(items).size===items.length&&
   items.every(k=>k!==t.route&&selected.has(k)),'invalid_dependency')
  check(uses.every(k=>selected.get(k)==='back'),'invalid_dependency')
  return {role:t.role,route:t.route,focus:t.focus,uses:[...uses].sort(),requires:[...requires].sort()}
 }).sort(byKey)
 const steps=[]
 const contract=k=>'contract-'+k
 const implementation=k=>'implement-'+k
 for(const t of nodes){
  if(t.role==='back'&&nodes.length>1)
   steps.push({ref:contract(t.route),kind:'contract',role:'back',route:t.route,focus:t.focus,after:[]})
 }
 const pending=new Set(nodes)
 while(pending.size){
  const next=[...pending].find(t=>t.requires.every(k=>!pending.has(nodes.find(n=>n.route===k))))
  check(next,'dependency_cycle')
  const agreements=next.role==='back'&&nodes.length>1?[next.route,...next.uses]:next.uses
  steps.push({ref:implementation(next.route),kind:next.role,role:next.role,route:next.route,focus:next.focus,
   after:[...agreements.map(contract),...next.requires.map(implementation)]})
  pending.delete(next)
 }
 if(!impact){
  const draft=affected(row,all)
  if(draft.impact&&draft.targets.length===nodes.length&&draft.targets.every(t=>selected.has(t.route)))impact=draft.impact
 }
 const identity=nodes.map(t=>routes.get(t.route))
 return {targets:nodes,steps,...(product?{product}:{}),...impact,review:short([row.id,row.confirmed,hash(row),designs,identity,steps,impact,product])}
}

export function automatic(row,all,designs){
 try{return propose(row,all,designs)}
 catch(e){return {issues:[e.message]}}
}
export function instantiate(plan,proposal){
 const ids=new Map(proposal.steps.map(t=>[t.ref,short([plan.id,t.ref])]))
 return proposal.steps.map(({ref,after,...t})=>({...t,key:ids.get(ref),attempt:1,after:after.map(k=>ids.get(k))}))
}
