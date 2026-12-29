// A proposal is data. Repository selection and task dependencies are constrained
// to the current project version. No text from a PRD is executed by this module.
import {check,hash} from './common.mjs'
import {clean} from './knowledge.mjs'
const short=x=>hash(x).slice(0,24)
const byKey=(a,b)=>a.route.localeCompare(b.route)
const label=r=>r.alias||r.repository.split('/').at(-1)
function roleOf(r){
 const value=label(r)
 const front=/前端|客户端|网页|(?:^|[-_. ])(web|frontend|client)(?:$|[-_. ])/i.test(value)
 const back=/服务|网关|后端|接口|(?:^|[-_. ])(api|backend|service|gateway)(?:$|[-_. ])/i.test(value)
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

export function propose(row,all,designs,spec='auto'){
 let targets
 if(spec==='auto'){
  const draft=infer(row,all)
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
 const identity=nodes.map(t=>routes.get(t.route))
 return {targets:nodes,steps,review:short([row.id,row.confirmed,hash(row),designs,identity,steps])}
}

export function automatic(row,all,designs){
 try{return propose(row,all,designs)}
 catch(e){return {issues:[e.message]}}
}
export function instantiate(plan,proposal){
 const ids=new Map(proposal.steps.map(t=>[t.ref,short([plan.id,t.ref])]))
 return proposal.steps.map(({ref,after,...t})=>({...t,key:ids.get(ref),attempt:1,after:after.map(k=>ids.get(k))}))
}
