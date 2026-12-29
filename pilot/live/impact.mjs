// Persist assignments separately from the PRD. A technical reply must not
// invalidate the stamp of a concurrent, unrelated edit or approve a decision.
import {check,hash} from './core.mjs'
import {clean,topicOK,evidence} from './knowledge.mjs'
import {sameDesign} from './studio.mjs'

export function behavior(pg){
  const {locks,componentLocks,placements,design,kits,columnOrder,title,...rest}=pg
  return {...rest,actions:pg.actions.map(({label,...a})=>a)}
}
function diffPage(a,b){
  if(!a||!b||!sameDesign(behavior(a),behavior(b)))return ['structure']
  const changes=[]
  if(a.title!==b.title||a.actions.some((t,i)=>t.label!==b.actions[i].label))changes.push('copy')
  if(['placements','design','columnOrder','kits'].some(k=>!sameDesign(a[k],b[k])))changes.push('layout')
  return changes
}
export function analyze(old,spec){
  if(!old?.pages||!spec.pages)return
  const pages=[]
  for(const page of new Set([...old.pages,...spec.pages].map(t=>t.id))){
    const a=old.pages.find(t=>t.id===page),b=spec.pages.find(t=>t.id===page)
    if(sameDesign(a,b))continue
    const kinds=diffPage(a,b)
    const labels=[]
    if(kinds.includes('copy')){
      if(a.title!==b.title)labels.push([a.title,b.title])
      a.actions.forEach((t,i)=>{if(t.label!==b.actions[i].label)labels.push([t.label,b.actions[i].label])})
    }
    pages.push({page,kinds,labels})
  }
  // Reordering a board does not retarget its buttons. Only a new entry screen
  // changes the start of the user journey.
  const entry=spec.pages[0].id
  if(old.pages[0].id!==entry){
    const diff=pages.find(t=>t.page===entry)
    if(!diff)pages.push({page:entry,kinds:['structure','entry'],labels:[]})
    else diff.kinds.push('entry')
  }
  const structural=pages.some(p=>p.kinds.includes('structure'))||
    !sameDesign(old.pages.map(p=>p.id),spec.pages.map(p=>p.id))||
    ['title','note','defaultDevice','normsRevision','implementationRevision'].some(k=>old[k]!==spec[k])
  return {kind:structural?'structure':pages.some(p=>p.kinds.length)?'presentation':'locks',pages}
}

const rolesFor=topic=>topic.startsWith('permission.')||topic.startsWith('technical.')||topic==='business.retention'?['back']:
  topic.startsWith('display.')?['front']:[]
const norm=t=>t.trim().replace(/\s+/g,' ')
const supported=['front','back','ui']
const current=(book,id)=> (book.impacts??[]).filter(t=>t.id===id&&t.state!=='superseded')
function eligible(row,team,role){
  const ids=row.assignments?.[role]
  return ids?.length?ids.filter(id=>team[role].includes(id)):team[role]
}
function pick(row,team,role,topic){
  const ids=eligible(row,team,role)
  const known=new Set((row.consults??[]).filter(q=>q.topic===topic&&q.role===role&&ids.includes(q.employeeNo)).map(q=>q.employeeNo))
  return known.size===1?[...known][0]:ids.length===1?ids[0]:null
}
function basis(book,row,topic){
  return hash([row.impactEpoch??0,evidence(book,topic).map(({revision,...source})=>source)])

}
function enqueue(book,row,team,topic,request,role,page=null,version=null){
  const old=current(book,row.id).find(t=>t.topic===topic&&t.page===page&&t.role===role)
  const baseline=basis(book,row,topic)
  if(old&&old.request===request&&old.baseline===baseline&&old.version===version)return {step:'unchanged',item:old}
  if(old)old.state='superseded'
  const member=old?.member&&eligible(row,team,role).includes(old.member)?old.member:pick(row,team,role,topic)
  const item={id:row.id,topic,request,role,page,version,baseline,member,state:member?'waiting':'unassigned',
    key:hash([row.id,topic,role,page,book.sequence,baseline,request]).slice(0,24)}
  ;(book.impacts??=[]).push(item)
  return {step:'routed',item}
}
export function confirmedChange(book,row,team,topic,value){
  const [role]=rolesFor(topic)
  if(!role)return
  const prior=current(book,row.id).find(t=>!t.page&&t.topic===topic)
  if(prior?.state==='fact'&&norm(value)===prior.request&&prior.baseline===basis(book,row,topic))return
  return enqueue(book,row,team,topic,norm(value),role).item
}
export function routeDraft(book,row,team,delta,notify=true){
  if(!delta||delta.kind==='locks')return
  if(delta.kind==='structure'){
    row.impactEpoch=(row.impactEpoch??0)+1
    for(const item of current(book,row.id))if(item.page)item.state='superseded'
  }
  for(const {page,kinds,labels} of delta.pages){
    if(!kinds.length)continue
    const reason=kinds.includes('entry')?'走查起始页面已变化，请核实新入口与后续跳转。':kinds.includes('structure')?'页面结构或交互已改变，请核实页面行为和相关断言':
      [labels.map(pair=>pair.join(' → ')).join('、'),kinds.includes('layout')?'检查双端布局':''].filter(Boolean).join('。')
    const prior=current(book,row.id).find(t=>t.page===page&&t.role==='front')
    if(!notify&&!prior)continue
    const previous=prior&&['waiting','unassigned'].includes(prior.state)?'合并前次未处理变更，请核对最新整页。':''
    enqueue(book,row,team,'display.page',previous+reason,'front',page,row.prototype.version)
  }
}
export function visible(book,row,team,role,employeeNo){
  return current(book,row.id).map(t=>{
    const valid=eligible(row,team,t.role).includes(t.member)
    const state=t.baseline!==basis(book,row,t.topic)?'outdated':!valid?'unassigned':t.state
    return {...t,state}
  }).filter(t=>team.product.includes(row.owner)&&(
    (role==='product'&&row.owner===employeeNo)||(t.member===employeeNo&&t.role===role&&team[role].includes(employeeNo))))
}
export function mine(book,row,team,role,id){
  return visible(book,row,team,role,id).filter(t=>t.member===id&&t.state==='waiting').map(t=>({
    ...t,context:t.page?row.prototype.pages.find(p=>p.id===t.page):undefined,
    sources:evidence(book,t.topic),next:'只核实本项。以实际职责调用 resolve_change，资料不足用 gap。勿要求用户转述或代替批准。'
  }))
}
export function impactCommand(book,row,team,role,id,args,stamp,log){
  const [op,,key,a,b,c]=args
  const owner=role==='product'&&row.owner===id
  check(owner||supported.includes(role),'not_assigned')
  const cursor=hash([stamp,current(book,row.id).map(t=>t.key)]).slice(0,20)
  if(op==='impact'){
    const items=visible(book,row,team,role,id)
    return {step:'impact',stamp,cursor,items,mine:mine(book,row,team,role,id),delta:row.prototype?.impact}
  }
  if(op==='change'){
    check(owner,'other_owner')
    check(args.length===5&&topicOK(a)&&clean(b,2,240),'impact_fields')
    const previous=current(book,row.id).find(t=>t.topic===a&&!t.page)
    check(key===cursor||!previous&&key===stamp||previous&&previous.request===norm(b)&&previous.baseline===basis(book,row,a),'stale_change')
    const [target]=rolesFor(a)
    // Unknown topics stay with the original session for clarification.
    if(!target)return {step:'needs_scope',topic:a,next:'先核对问题归属。没有自动分发。'}
    const request=norm(b)
    const existingPoint=row.prototype?.comments?.find(t=>t.work&&t.work.state!=='paused'&&!t.reply&&t.work.role===target&&norm(t.work.request??t.text)===request)
    if(existingPoint)return {step:'reference',number:existingPoint.number}
    const existingConsult=row.consults?.find(q=>!q.paused&&q.topic===a&&norm(q.question)===request&&['open','fact'].includes(q.state)&&eligible(row,team,q.role).includes(q.employeeNo))
    if(existingConsult)return {step:'reference',question:existingConsult}
    const known=row.decisions?.find(t=>t.topic===a&&['confirmed','standard','linked'].includes(t.status)&&norm(t.value)===request)
    if(known){
      // Reverting to the confirmed value cancels just this pending proposal.
      if(previous&&previous.request!==request){
        previous.state='superseded'
        log('revert_change',row,{topic:a,key:previous.key})
      }
      return {step:'reference',decision:known}
    }
    const out=enqueue(book,row,team,a,request,target)
    if(out.step==='routed')log('change',row,out.item)
    return out
  }
  const t=current(book,row.id).find(t=>t.key===key)
  check(t&&basis(book,row,t.topic)===t.baseline,'stale_change')
  if(op==='assign_change'){
    check(owner&&args.length===4&&eligible(row,team,t.role).includes(a),'not_assigned')
    if(t.member===a)return {step:'unchanged',item:t}
    check(!t.member||!eligible(row,team,t.role).includes(t.member),'already_assigned')
    delete t.answer;delete t.source;delete t.receipt
    t.member=a;t.state='waiting'
    t.key=hash([key,a,book.sequence]).slice(0,24)
    log(op,row,t)
    return {step:'assigned',item:t}
  }
  check(t.role===role&&t.member===id&&team.product.includes(row.owner)&&eligible(row,team,role).includes(id),'not_assigned')
  check(args.length===6&&['fact','gap'].includes(a)&&clean(b,2,240)&&clean(c,2,120),'answer_fields')
  if(t.state===a&&t.answer===b&&t.source===c)return {step:'unchanged',receipt:t.receipt}
  check(t.state==='waiting','stale_change')
  Object.assign(t,{state:a,answer:b,source:c})
  t.receipt=log(op,row,t)
  return {step:'answered',receipt:t.receipt}
}

// Scope-aware evidence never turns a prior build into a new passing run.
export function testBasis(row,topic){
  const d=row.decisions?.find(t=>t.topic===topic)
  if(!['display.page','display.copy','display.layout'].includes(topic)&&!d)return null
  return hash([row.impactEpoch??0,topic.startsWith('display.')?row.displayEpoch??0:0,d,
    row.consults?.filter(t=>t.topic===topic)??[],row.visuals?.filter(t=>t.topic===topic)??[]])
}
