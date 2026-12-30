import {combination,tracked} from './ci.mjs'
import {browserPlan,browserResult} from './browser.mjs'
import {integration,providers} from './integration.mjs'
import {showcase,initTechnical,documents,forClaim,revise,syncDocument} from './technical.mjs'
import {components,products,forProduct} from './baseline.mjs'
import {link,exchange} from './exchange.mjs'
import {diagnose,parseChecks} from './diagnostics.mjs'
import {interfaces,contractStamp} from './interfaces.mjs'
// Development is distinct from read-only clarification. Never execute a repository,
// shell command, or model instruction in the Hub.
import {automatic,propose,instantiate} from './planner.mjs'
import {createHmac} from 'node:crypto'
import {hash,secret,check} from './common.mjs'
import {clean} from './knowledge.mjs'
import {branch,repository,gitSource} from './routing.mjs'
import {state,validHead,origins} from './git-context.mjs'
import {sectionView} from './book.mjs'
import {peerAsk,peerReply,peerCancel,peerViews,validReply} from './peer.mjs'
import {parseGuard,binding,verify,recoveryKey,checkpoint,inspectRecovery} from './recovery.mjs'
const lanes=['front','back']
const short=x=>hash(x).slice(0,24)
const refs=(book,id)=>(book.designs??[]).filter(d=>d.requirement===id).map(d=>({id:d.id,title:d.title,revision:d.versions.at(-1).revision}))
const changed=(s,row,p)=>hash(refs(s.book,row.id))!==hash(p.designs)
const eligible=(team,row,r)=>row.assignments[r]?.length?row.assignments[r].filter(m=>team[r].includes(m)):team[r]??[]
const pick=(routes,r)=>{
 const match=routes.filter(t=>(r==='front'?/前端|\b(web|frontend|client)\b/i:/后端|服务|\b(api|backend|service)\b/i).test(t.alias||t.repository))
 return (match.length===1?match[0]:routes.length===1?routes[0]:null)?.key
}
const uid=(s,row)=>short([s.scope,row.id,row.confirmed])
function active(s,team,row,all){
 if(!row.confirmed||sectionView(row,team).state!=='已确认')return
 const plan=s.delivery?.[uid(s,row)]
 if(plan&&plan.jobs.every(t=>all.some(r=>r.key===t.route))&&(!plan.verifyOnly||plan.verifyOnly.every(k=>all.some(r=>r.key===k))))return plan
}
function evidenceValid(book,record,sources){
 if(!record||record.kind==='contract')return true
 const item=sources.get(record.topic)
 if(!item||item.commit!==record.commit||item.path!==record.source)return false
 const git=state(book,item.repository,item.branch,sources)
 return !git.deleted&&!git.mixed&&!git.pending.some(r=>r.topic===item.topic)
}
// Fingerprint exactly the dependencies this job consumes, not its siblings.
const interruption=(t,who)=>t.claim?.guard&&!t.result&&t.claim.member===who&&t.claim.until<=Date.now()
 ? short(['expired',t.key,t.claim.nonce]):undefined
const inputs=(p,t)=>short(t.after.map(key=>p.jobs.find(j=>j.key===key)?.result?.receipt))
function stage(s,p,t,team,row,who,sources=origins(s.book),memo=new Map()){
 if(memo.has(t.key))return memo.get(t.key)
 const dependencies=t.after.map(k=>stage(s,p,p.jobs.find(j=>j.key===k),team,row,who,sources,memo))
 const waiting=dependencies.filter(j=>j.status!=='reported').map(j=>j.key)
 const matches=record=>!record?.inputs||record.inputs===inputs(p,t)
 const members=eligible(team,row,t.role)
 const current=!waiting.length&&t.claim?.until>Date.now()&&members.includes(t.claim.member)&&matches(t.claim)
 const stale=t.role==='front'&&changed(s,row,p)
 const valid=evidenceValid(s.book,t.result,sources)
 const result=valid&&matches(t.result)&&!waiting.length&&!stale?t.result:undefined
 const item={key:t.key,kind:t.kind,role:t.role,route:t.route,after:t.after,focus:t.focus,
  mine:members.includes(who),showcaseAt:t.showcase?.at,attempt:t.attempt,lastFailure:t.lastFailure,
  status:stale?'design_changed':waiting.length?'waiting':result?'reported':!members.length?'no_member':current?'busy':'ready',
  ...(current&&!stale?{member:t.claim.member,until:t.claim.until}:{}),result,
  ...(waiting.length?{waiting}:{}),
  ...(!valid?{reason:'source_changed'}:!matches(t.result)||!matches(t.claim)?{reason:'dependency_changed'}:{})}
 memo.set(t.key,item)
 return item
}
function targets(db,s){
 return components(db,s).map(({facts,digest,stale,commit,availability,...r})=>r)
}
const build=(p,ci)=>'RD-'+short([...p.jobs.map(t=>t.result?.receipt),...(ci?[ci.stamp]:[])])
const verified=(p,ci)=>p.test?.deployment?.stamp===ci?.stamp?p.test:undefined
function report(db,s,p,row,t,team,who,preview){
 const sources=origins(s.book),memo=new Map()
 const jobs=p.jobs.map(j=>stage(s,p,j,team,row,who,sources,memo))
 const all=components(db,s)
 const result=integration(p,t,jobs,all,preview??showcase(db,s,p,row,t))
 const deployment=combination(s,p,jobs,all,t)
 if(deployment){
  result.deployment=deployment
  result.stamp=short([result.stamp,deployment.stamp])
  if(!deployment.ready)result.guide='部署尚未就绪。请用 patrol_watch 等待对应服务，不要使用旧环境联调。'
 }
 return result
}
export function webShowcases(db,s,team,id,showIntegration=false){
 const all=targets(db,s),ids=[]
 for(const row of s.book.sections){
  if(id&&row.id!==id)continue
  const p=active(s,team,row,all)
  if(!p||changed(s,row,p))continue
  const fronts=p.jobs.filter(j=>j.kind==='front')
  if(!fronts.length)continue
  if(id)return fronts.map(t=>{
   const r=all.find(v=>v.key===t.route)
   const demo=showcase(db,s,p,row,t)
   const {title,screens,scenarios,stamp}=demo
   return {title,screens,scenarios,stamp,integration:showIntegration?report(db,s,p,row,t,team,null,demo):undefined,name:r.alias||r.repository.split('/').at(-1),mode:'mock'}
  })
  ids.push(row.id)
 }
 check(!id,'stale_plan')
 return ids
}
export function delivery(db,s,team,who,id,source){
 const all=targets(db,s)
 const plans=[]
 let indexed
 const sources=s.delivery?origins(s.book):null
 for(const row of s.book.sections){
  if(id&&row.id!==id)continue
  if(!row.confirmed||sectionView(row,team).state!=='已确认')continue
  const p=active(s,team,row,all)
  const info={id:row.id,title:row.title,stamp:hash(row).slice(0,20),owner:row.owner,designs:refs(s.book,row.id)}
  if(!p){
   const roles=lanes.filter(r=>row.assignments[r]?.length||row.consults?.some(q=>q.role===r&&!q.paused))
   plans.push({...info,status:s.delivery?.[uid(s,row)]?'mapping_changed':'proposed',roles,
    candidates:{front:pick(all,'front'),back:pick(all,'back')},proposal:automatic(row,indexed??=components(db,s),info.designs)})
   continue
  }
  const memo=new Map()
  const jobs=p.jobs.map(t=>stage(s,p,t,team,row,who,sources,memo))
  if(source&&source!=='product'){
   for(const job of jobs){
    const route=all.find(r=>r.key===job.route)
    job.mine=job.mine&&source===gitSource(route.repository,route.branch)
    if(job.mine){
     const t=p.jobs.find(t=>t.key===job.key)
     const ref=interruption(t,who)
     if(ref)job.interruption=ref
     if(!t.result&&t.claim?.member===who&&t.claim.replyBasis&&!validReply(s,p,row,all,team,t,t.claim.replyBasis))
      job.reason='stale_peer'
    }
   }
  }
  const deployment=tracked(s,p)?combination(s,p,jobs,indexed??=components(db,s)):undefined
  for(const job of jobs)if(job.kind==='front'&&job.mine&&!changed(s,row,p)){
   const upstream=providers(job,jobs)
   if(upstream.length||p.links?.some(e=>e.from===job.route))job.integration={upstream,tool:'patrol_integration',args:{id:row.id,key:job.key}}
   if(deployment&&job.integration&&job.result?.member===who){
    const local=combination(s,p,jobs,indexed,job)
    if(local.ready)job.start={tool:'patrol_integration',args:job.integration.args,stamp:local.stamp,environment:local.environment}
   }
  }
  peerViews(s,p,row,all,team,jobs,who,source)
  const ready=jobs.every(t=>t.status==='reported')
  const test=ready?verified(p,deployment):undefined
  plans.push({...info,plan:p.id,jobs,product:p.product,verifyOnly:p.verifyOnly,basis:p.basis,...(changed(s,row,p)?{previousDesigns:p.designs,designStamp:short(refs(s.book,row.id))}:{}),
    deployment,status:ready?(deployment&&!deployment.ready?deployment.step:test?.result==='passed'?'tested':!team.devtest.length?'missing_devtest':'selftest'):'development',
    ...(ready?{build:build(p,deployment),test}:{} )})
 }
 return {plans,routes:all}
}

export function work(db,s,team,who,role,context,fp,args,handler){
 const options=args.at(-1)?.constructor===Object?args.at(-1):{}
 if(options===args.at(-1))args=args.slice(0,-1)
 const [op,id,...rest]=args
 const all=targets(db,s)
 const epoch=db.prepare("SELECT 1 FROM sqlite_master WHERE name='role_epochs'").get()
  &&db.prepare('SELECT epoch FROM role_epochs WHERE project=? AND staff=? AND role=?').get(s.scope.projectNo,who,role)?.epoch
 const actor=hash(epoch?[fp,context,who,role,epoch]:[fp,context,who,role])
 const ctx=db.prepare('SELECT source FROM mcp_contexts WHERE id=? AND fp=?').get(context,fp)
 if(op==='recover'){
  const g=parseGuard(id,ctx?.source)
  return inspectRecovery(s,delivery(db,s,team,who,undefined,ctx.source),who,role,actor,g)
 }
 const row=s.book.sections.find(r=>r.id===id)
 check(row?.confirmed&&sectionView(row,team).state==='已确认','unconfirmed_section')
 const slot=uid(s,row)
 const existing=active(s,team,row,all)
 if(op==='plan'){
  const [stamp,spec,apply,productName]=rest
  check(role==='product'&&row.owner===who,'other_owner')
  check(stamp===hash(row).slice(0,20),'stale_section')
  const designs=refs(s.book,id)
  const proposal=propose(row,components(db,s),designs,spec,productName)
  if(apply==='preview')return {step:'preview',...proposal}
  check(!proposal.issues&&proposal.review===apply,'stale_proposal')
  if(existing){
   check(existing.review===apply,'plan_conflict')
   return {step:'unchanged',plan:existing.id,receipt:existing.receipt}
  }
  const plan={id:secret().slice(0,22),designs,review:apply,product:proposal.product,verifyOnly:proposal.verifyOnly,basis:proposal.basis,links:proposal.links}
  plan.jobs=instantiate(plan,proposal)
  plan.receipt=handler.log('schedule',row,{plan:plan.id,review:apply,targets:proposal.targets})
  initTechnical(db,s,row,plan)
  ;(s.delivery??={})[slot]=plan
  return {step:'scheduled',plan:plan.id,receipt:plan.receipt}
 }
 if(op==='schedule'){
  const [stamp,front,back]=rest
  check(role==='product'&&row.owner===who,'other_owner')
  check(stamp===hash(row).slice(0,20),'stale_section')
  const selection={front,back}
  const names=products(all)
  const product=names.includes(row.product)?row.product:names.length===1?names[0]:null
  if(names.length){
   check(product&&lanes.every(r=>selection[r]==='-'||forProduct(all,product).some(t=>t.key===selection[r])),'unmapped_source')
  }
  check(lanes.some(r=>selection[r]!=='-')&&lanes.every(r=>selection[r]==='-'||all.some(a=>a.key===selection[r])),'unmapped_source')
  if(existing){
   check(existing.selection&&hash(existing.selection)===hash(selection),'plan_conflict')
   if(!changed(s,row,existing))return {step:'unchanged',plan:existing.id}
   throw Error('design_review_required')
  }
  const plan={id:secret().slice(0,22),selection,product,designs:refs(s.book,id),jobs:[]}
  const job=(kind,role,after=[])=>{
   const key=short([plan.id,kind])
   plan.jobs.push({kind,key,role,route:selection[role],after,attempt:1})
   return key
  }
  const after=front!=='-'&&back!=='-'?[job('contract','back')]:[]
  for(const r of lanes)if(selection[r]!=='-')job(r,r,after)
  initTechnical(db,s,row,plan)
  ;(s.delivery??={})[slot]=plan
  return {step:'scheduled',plan:plan.id,receipt:handler.log('schedule',row,{plan:plan.id,selection})}
 }
 const p=existing
 check(p,'stale_plan')
 if(op==='technical')return {plan:p.id,documents:documents(p)}
 if(op==='design_review'){
  const [plan,revision,decision,reference]=rest
  check(role==='product'&&row.owner===who,'other_owner')
  const images=refs(s.book,id)
  check(plan===p.id&&revision===short(images)&&changed(s,row,p),'stale_design')
  check(['visual','unchanged'].includes(decision)&&/^user-[\w-]{1,80}$/.test(reference),'user_reference_required')
  const fronts=p.jobs.filter(j=>j.role==='front')
  check(fronts.length||decision==='unchanged','plan_conflict')
  for(const front of fronts){
   delete front.claim
   if(decision==='visual'){delete front.showcase;front.previousCommit=front.result?.commit??front.previousCommit;delete front.result;front.attempt++;delete p.test}
  }
  p.designs=images
  return {step:'reviewed',receipt:handler.log(op,row,{plan,revision,decision,reference})}
 }
 if(op==='build_test'||op==='browser'){
  check(role==='devtest'&&team.devtest.includes(who),'wrong_role')
  const ci=tracked(s,p)?combination(s,p,p.jobs,components(db,s)):undefined
  const activeTest=verified(p,ci)
  let browser,requestHash
  if(op==='browser'){
   requestHash=hash([who,p.id,rest])
   const previous=p.browserReceipt
   const repeat=rest.length&&previous?.request===requestHash
   check(!changed(s,row,p),'design_review_required')
   if(repeat&&previous.response.decision==='repair'&&p.jobs.some(t=>t.key===previous.response.job&&!t.result))
    return {...previous.response,step:'unchanged'}
   check(p.jobs.every(t=>stage(s,p,t,team,row,who).status==='reported'),'stale_build')
   if(ci&&!ci.ready){
    check(!rest.length,'deployment_required')
    return {id,plan:p.id,step:ci.step,deployment:ci,guide:'等待当前产品的测试部署完成，使用 patrol_watch。失败时先核实流水线。'}
   }
   const reports=p.jobs.filter(t=>t.kind==='front').map(t=>({frontRoute:t.route,report:report(db,s,p,row,t,team,who)}))
   const review=browserPlan(p,row,build(p,ci),reports,ci)
   if(repeat&&activeTest?.browser?.stamp===review.stamp&&previous.response.receipt===p.test.receipt)
    return {...previous.response,step:'unchanged'}
   if(!rest.length)return activeTest?.result==='passed'?{step:'tested',receipt:p.test.receipt}:review
   check(activeTest?.result!=='passed','stale_browser')
   browser=browserResult(review,rest[0])
  }
  const [version,result,summary,source,rawChecks]=browser?.args??rest
  check(!ci||ci.ready,'deployment_required')
  check((result==='auto')===(rawChecks!==undefined),'invalid_checks')
  const checks=result==='auto'?parseChecks(rawChecks):null
  const request=requestHash??hash([who,checks?[...args.slice(0,-1),checks]:args])
  const replay=checks&&s.book.journal.findLast(e=>e.op==='build_diagnosis'&&e.record.plan===p.id&&e.record.request===request)
  if(replay)return {step:'unchanged',...replay.record.response}
  if(p.failedTest?.request===request)return {step:'unchanged',receipt:p.failedTest.receipt}
  check(version===build(p,ci)&&p.jobs.every(t=>stage(s,p,t,team,row,who).status==='reported'),'stale_build')
  const candidates=p.jobs.filter(j=>j.kind!=='contract'&&(j.kind===result||j.key===result))
  check(candidates.length<=1,'ambiguous_job')
  const diagnostic=checks?diagnose(p.jobs,checks):null
  const fix=diagnostic?.job??candidates[0]
  const outcome=diagnostic?(fix?.key??'blocked'):result
  check((fix||['passed','blocked'].includes(outcome))&&clean(summary,6,240)&&clean(source,2,160),'verify_fields')
  const out=handler.act(['verify',id,hash(row).slice(0,20),version,'integration',fix?'failed':outcome,summary,source])
  p.test={result:outcome,summary,source,receipt:out.receipt,member:who}
  if(ci)p.test.deployment={stamp:ci.stamp,environment:ci.environment,product:ci.product,
   rows:ci.rows.map(r=>({route:r.route,commit:r.actual,sequence:r.deploy.sequence}))}
  if(diagnostic){
   const {reason}=diagnostic
   const decision=fix?{decision:'repair',job:fix.key}:{decision:'blocked',reason}
   const response={receipt:out.receipt,build:version,...decision}
   handler.log('build_diagnosis',row,{plan:p.id,checks,response,request})
   Object.assign(p.test,{checks,...decision})
   if(fix)fix.autoRepairs=(fix.autoRepairs??0)+1
   Object.assign(out,response)
  }
  if(browser){
   p.test.browser=browser.evidence
   if(!checks)Object.assign(out,{decision:'passed',build:version})
   out.plan=p.id
   out.next=fix?'用 patrol_watch 等待返修提交。新构建就绪并部署后重新调用 patrol_browser 全量复测。':checks?'保留证据，查明阻塞后重新实测。勿循环提交。':'研发自测完成。'
   p.browserReceipt={request:requestHash,response:out}
   handler.log('browser_test',row,{plan:p.id,build:version,receipt:out.receipt,...browser.evidence})
  }
  if(fix){
   p.failedTest={request,receipt:out.receipt}
   handler.log('build_failure',row,{plan:p.id,job:fix.key,build:version,verification:out.receipt})
   fix.lastFailure={...p.test,commit:fix.result.commit,build:version,attempt:fix.attempt+1}
   fix.attempt++;delete fix.result;delete fix.claim;delete p.test
  }
  return out
 }
 const views=()=>delivery(db,s,team,who,id,ctx?.source).plans[0].jobs
 if(op==='peer_reply')return peerReply(p,row,all,team,who,role,ctx?.source,rest,handler,views())
 const [key]=rest
 const t=p.jobs.find(j=>j.key===key)
 check(t&&role===t.role&&eligible(team,row,role).includes(who),'not_assigned')
 const route=all.find(r=>r.key===t.route)
 check(ctx?.source===gitSource(route.repository,route.branch),'unmapped_source')
 if(op==='integration'){
  check(t.kind==='front'&&!changed(s,row,p),'design_review_required')
  return report(db,s,p,row,t,team,who)
 }
 if(op==='showcase'){
  check(!changed(s,row,p),'design_review_required')
  return showcase(db,s,p,row,t,rest[1],rest[2],who)
 }
 if(op==='peer_cancel')return peerCancel(row,team,p,t,who,rest[1],handler)
 const current=stage(s,p,t,team,row,who)
 check(current.status!=='design_changed','design_review_required')
 const old=t.peer??t.claim
 const release=op==='build_update'&&['release','discard'].includes(rest[2])
 if(!release&&!t.result&&old?.member===who&&old.replyBasis)
  check(validReply(s,p,row,all,team,t,old.replyBasis),'stale_recovery')
 const g=options.guard!==undefined?parseGuard(options.guard,ctx.source,release):undefined
 if(g?.draft)check(old?.guard?.draft===g.draft&&(op==='build_take'||op==='build_update'&&['renew','checkpoint','unit','sync'].includes(rest[2])),'code_plan_changed')
 if(op==='peer_ask'&&t.claim?.guard)verify(t.claim.guard,g&&binding(s,p,t,all,actor,g),true)
 if(op==='peer_ask')return peerAsk(s,p,row,all,team,t,who,actor,current,rest,handler)
 if(op==='build_take'){
  const [,repo,ref,request,resume]=rest
  check(repository(repo)===route.repository&&branch(ref)===route.branch,'unmapped_source')
  check(/^[a-zA-Z0-9_-]{12,80}$/.test(request),'invalid_request_id')
  const proof=hash([actor,request])
  const recovered=t.claim?.request===proof&&current.status==='busy'
  const now=g&&binding(s,p,t,all,actor,g)
  const restore=options.restore
  if(t.peer?.guard||old?.guard&&(restore||recovered))verify(old.guard,now,recovered)
  if(restore&&!recovered){
   check(!t.peer&&!t.result&&old?.guard&&old.member===who&&old.actor===actor&&
    ['busy','ready'].includes(current.status)&&!current.reason&&restore===recoveryKey(old,now),'stale_recovery')
  }
  if(!restore&&!resume&&old?.guard&&!t.result&&old.member===who&&!recovered)
   throw Error('recovery_required')
  if(t.peer){
   check(resume,'peer_pending')
   const job=views().find(j=>j.key===key)
   check(job.status==='resumable'&&job.resume?.number===resume&&t.peer.from===who,'stale_peer')
  }else if(resume)check(recovered&&t.claim.resume?.number===resume,'stale_peer')
  check(recovered||restore||current.status==='ready','task_unavailable')
  if(!recovered){
   const attempts=s.buildRequests??={}
   for(const [k,v] of Object.entries(attempts))if(v<=Date.now())delete attempts[k]
   check(!attempts[proof]&&Object.keys(attempts).length<10000,'request_expired')
   attempts[proof]=Date.now()+86400000
   if(t.result){delete t.result;delete p.test;t.attempt++}
   t.claim={actor,inputs:inputs(p,t),member:who,request:proof,nonce:secret(),until:Date.now()+300000}
   if(now)t.claim.guard=binding(s,p,t,all,actor,g)
   if(old?.checkpoint&&(restore||t.peer))t.claim.checkpoint=old.checkpoint
   if(restore){
    t.claim.resume=old.resume
    t.claim.replyBasis=old.replyBasis
    t.claim.unit=old.unit
    t.claim.syncAuth=old.syncAuth
    handler.log('build_recover',row,{plan:p.id,key,attempt:t.attempt})
   }
   if(t.peer){
    const {number,answer,source,topic,question,receipt,digest,target}=t.peer
    if(now)t.claim.replyBasis={target,basis:t.peer.basis,from:t.peer.from,to:t.peer.to}
    t.lastPeerAck={digest,target,receipt}
    t.claim.resume={number,answer,source,topic,question,receipt}
    delete t.peer
    handler.log('peer_resume',row,{plan:p.id,key,number,receipt})
   }
  }
  initTechnical(db,s,row,p)
  const ticket=createHmac('sha256',t.claim.nonce).update(proof).digest('base64url')
  t.claim.proof=hash(ticket)
  return {step:'claimed',recovered:!!recovered,ticket,until:t.claim.until,kind:t.kind,attempt:t.attempt,route,focus:t.focus,
   technical:forClaim(p,t),
   showcase:t.kind==='front'&&t.showcase?showcase(db,s,p,row,t):undefined,
   integration:t.kind==='front'?report(db,s,p,row,t,team,who):undefined,
   frontendGuide:t.role==='front'?'按原型核对交互和异常状态，按最新关联 UI 稿核对样式。用 patrol_components 按业务动作检索已有页面，核对复用示例和封装层，复用表单、表格、权限、请求与主题规范。按依赖中的正式契约实现，记录浏览器走查结果与需人工调校项。':undefined,
   detectedInterfaces:t.kind==='contract'?components(db,s).find(r=>r.key===t.route)?.facts?.provides.slice(0,60):undefined,
   syncStamp:link(p,t)?.stamp,checkpoint:t.claim.checkpoint,
   ...(t.claim.resume?{resume:t.claim.resume}:{}),
   requirement:{title:row.title,goal:row.goal,boundary:row.boundary,acceptance:row.acceptance},
   designs:p.designs,contractStamp:contractStamp(p,t),dependencies:p.jobs.filter(j=>t.after.includes(j.key)).map(j=>j.result),lastFailure:t.lastFailure}
 }
 if(op==='tech_save'){
  const [,ticket,base,raw]=rest
  check(t.role==='back'&&t.claim?.actor===actor&&t.claim.proof===hash(ticket)&&current.status==='busy','invalid_lease')
  if(t.claim.guard)verify(t.claim.guard,g&&binding(s,p,t,all,actor,g),true)
  const result=revise(p,t,who,base,raw)
  if(result.step==='saved')handler.log(op,row,{plan:p.id,key,revision:result.revision})
  return result
 }
 const [,ticket,action,commit,summary,source,raw,stamp]=rest
 check(raw==null||action==='contract','invalid_interfaces')
 check(stamp==null||action==='commit','contract_mismatch')
 const digest=hash(args)
 if(current.result&&t.claim?.digest===digest&&t.result.member===who&&t.claim?.actor===actor)return {step:'unchanged',receipt:t.result.receipt}
 if(action==='discard'){
  check(ticket&&interruption(t,who)===ticket,'invalid_lease')
  delete t.claim
  return {step:'released',receipt:handler.log('build_discard',row,{plan:p.id,key})}
 }
 check(t.claim?.actor===actor&&t.claim.proof===hash(ticket)&&current.status==='busy','invalid_lease')
 if(t.claim.guard&&!release){
  check(g,'workspace_required')
  if(action==='commit'){
   check(t.claim.guard.workspace===g.workspace&&t.claim.guard.instance===g.instance&&g.head===commit,'head_changed')
  }else verify(t.claim.guard,binding(s,p,t,all,actor,g),true)
 }
 if(action==='seal'){
  check(t.claim.guard&&['front','back'].includes(t.kind)&&!t.claim.guard.draft&&/^[a-f0-9]{64}$/.test(source),'code_plan_changed')
  t.claim.guard.draft=source
  t.claim.syncAuth=hash([fp,epoch])
  handler.log('build_seal',row,{plan:p.id,key,attempt:t.attempt})
  return {step:'sealed',until:t.claim.until=Date.now()+300000}
 }
 const allowed=j=>{
   const c=j.claim
   if(!c?.guard?.draft||j.result||j.peer||!eligible(team,row,j.role).includes(c.member))return false
   const currentKey=db.prepare('SELECT fp FROM mcp_keys WHERE staff=?').get(c.member)?.fp
   const rev=db.prepare("SELECT 1 FROM sqlite_master WHERE name='role_epochs'").get()
    &&db.prepare('SELECT epoch FROM role_epochs WHERE project=? AND staff=? AND role=?').get(s.scope.projectNo,c.member,j.role)?.epoch
   if(!currentKey||c.syncAuth!==hash([currentKey,rev]))return false
   verify(c.guard,binding(s,p,j,all,c.actor,c.guard))
   return true
  }
 if(action==='sync'){
  check(t.claim.guard?.draft&&g?.draft&&!changed(s,row,p)&&allowed(t),'stale_candidate')
  const info=exchange(p,t,source,allowed,(op,details)=>handler.log(op,row,{plan:p.id,...details}))
  t.claim.until=Date.now()+300000
  return {step:'synced',...info}
 }
 if(action==='unit'){
  check(t.claim.guard?.draft&&g?.draft&&['passed','failed','blocked'].includes(summary)&&/^[a-f0-9]{64}$/.test(source)&&/^\d{1,6}\/\d{1,6}(?:\/(?:api|build|browser|environment)(?:\/[a-f0-9]{64})?)?$/.test(commit),'invalid_evidence')
  const [a,b,layer,version]=commit.split('/')
  if(version){
   const pair=link(p,t)
   check(pair,'stale_candidate')
   const candidate=p.exchanges?.[hash([pair.stamp,pair.front.key,pair.back.key])]
   check(candidate?.version===version&&!changed(s,row,p)&&allowed(t),'stale_candidate')
   const checked=exchange(p,t,JSON.stringify({op:'read',stamp:pair.stamp,base:candidate.base}),allowed)
   check(checked.version===version&&(summary!=='passed'||checked.status==='accepted'),'stale_candidate')
  }
  const passed=Number(a),failed=Number(b)
  if(layer)check(layer==='environment'?summary==='blocked':layer==='api'?summary!=='passed'||t.kind==='back':t.kind==='front'&&(layer==='browser'||summary!=='passed'),'invalid_evidence')
  check(summary==='blocked'||(summary==='passed'?passed>0&&!failed:failed>0),'invalid_evidence')
  const ref=hash([source,passed,failed,summary,...(layer?[layer]:[]),...(version?[version]:[])])
  if(t.claim.unit?.ref!==ref){
   const receipt=handler.log('build_unit',row,{plan:p.id,key,attempt:t.attempt,result:summary,passed,failed,source,...(version?{version}:{}),...(layer?{layer}:{})})
   t.claim.unit={ref,receipt}
  }
  return {step:'recorded',receipt:t.claim.unit.receipt}
 }
 if(action==='checkpoint')return checkpoint(t,summary)
 if(action==='renew')return {step:'renewed',until:t.claim.until=Date.now()+300000}
 if(action==='release'){delete t.claim;return {step:'released'}}
 check(clean(summary,6,240)&&clean(source,2,120),'answer_fields')
 let topic
 if(t.kind==='contract')check(action==='contract'&&commit==='-','invalid_contract')
 else{
  check((stamp??undefined)===contractStamp(p,t),'contract_mismatch')
  const sources=origins(s.book)
  const git=state(s.book,route.repository,route.branch,sources)
  check(action==='commit'&&validHead(commit)&&commit!==t.lastFailure?.commit&&commit!==t.previousCommit&&git.head===commit&&!git.deleted&&!git.mixed,'stale_head')
  topic=git.tracked.find(r=>r.commit===commit&&r.path===source&&!git.pending.some(p=>p.topic===r.topic))?.topic
  check(topic,'invalid_evidence')
 }
 const record={key,plan:p.id,kind:t.kind,route:t.route,inputs:inputs(p,t),member:who,summary,source,commit,topic,attempt:t.attempt}
 if(raw!=null)record.interfaces=interfaces(raw)
 if(stamp)record.contractStamp=stamp
 syncDocument(db,s,p,t,who,record)
 const receipt=handler.log('build_result',row,record)
 t.result={...record,receipt}
 t.claim.digest=digest
 t.claim.until=0
 return {step:'reported',receipt}
}
