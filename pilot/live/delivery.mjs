import {repositoryGuide} from '../../tools/knowledge-files.mjs'
import {assess,invalidateJobs,snapshot,compatible,partition} from './incremental.mjs'
import {combination,tracked} from './ci.mjs'
import {fileKeys,contractKeys,reserve,blockers} from './concurrency.mjs'
import {selfTestPlan,reconcile} from './acceptance.mjs'
import {browserPlan,browserResult} from './browser.mjs'
import {integration,providers} from './integration.mjs'
import {showcase,reviseScope,initTechnical,documents,forClaim,revise,syncDocument} from './technical.mjs'
import {components,products,forProduct} from './baseline.mjs'
import {link,exchange} from './exchange.mjs'
import {diagnose,parseChecks} from './diagnostics.mjs'
import {interfaces,contractStamp,dependency} from './interfaces.mjs'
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
// Called inside the approval transaction. A new approval cannot expand the
// authorized route set or revive work from before a restore or a skipped plan.
export function propagate(db,s,id,handler){
 const row=s.book.sections.find(r=>r.id===id)
 const prev=s.book.journal.findLast(e=>e.id===id&&e.receipt!==row.confirmed&&['approve','remove_requirement','restore_requirement'].includes(e.op))
 if(prev?.op!=='approve')return
 const old=uid(s,{id,confirmed:prev.receipt}),p=s.delivery?.[old]
 if(!p)return
 const all=targets(db,s)
 const impact=assess(p,row,forProduct(all,p.product||row.product))
 const valid=[...p.jobs.map(t=>t.route),...p.verifyOnly??[]].every(k=>all.some(v=>v.key===k))
 if(!impact||!valid){
  const review={mode:'review',reason:valid?'scope_uncertain':'mapping_changed',plan:p.id}
  handler.log('incremental',row,review)
  return review
 }
 const {selected,delta,retained}=impact
 const changed=invalidateJobs(p,selected,{revision:row.revision,delta})
 p.origin??=prev.receipt
 p.baseline=snapshot(row)
 const update={mode:'incremental',plan:p.id,revision:row.revision,delta,retained,...partition(p,changed)}
 reviseScope(p,row,changed,delta)
 p.incremental=update
 delete s.delivery[old]
 s.delivery[uid(s,row)]=p
 handler.log('incremental',row,update)
 return update
}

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
const inputs=(p,t)=>short(t.after.map(key=>dependency(p,key)))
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
  awaitingContract:waiting.length?p.incremental?.pending?.includes(t.key):undefined,
  mine:members.includes(who),showcaseAt:t.showcase?.at,attempt:t.attempt,lastFailure:t.lastFailure,
  status:stale?'design_changed':waiting.length?'waiting':result?'reported':!members.length?'no_member':current?'busy':'ready',
  ...(current&&!stale?{member:t.claim.member,until:t.claim.until}:{}),result,
  ...(waiting.length?{waiting}:{}),
  ...(!valid?{reason:'source_changed'}:!matches(t.result)||!matches(t.claim)?{reason:'dependency_changed'}:{})}
 memo.set(t.key,item)
 return item
}
// Re-evaluate grants, plan revisions and lease expiry on every transaction.
function ownersOf(s,team,all){
 let entries
 return ()=>{
  if(entries)return entries
  entries=[]
  const sources=origins(s.book)
  for(const row of s.book.sections){
   const p=active(s,team,row,all)
   if(!p)continue
   const memo=new Map()
   for(const job of p.jobs){
    if(!job.claim?.resources?.length)continue
    if(job.claim.published||stage(s,p,job,team,row,null,sources,memo).status==='busy')
     entries.push({id:row.id,job})
   }
  }
  return entries
 }
}
function targets(db,s){
 return components(db,s).map(({facts,digest,stale,commit,availability,...r})=>r)
}
const build=(p,ci)=>'RD-'+short([...p.jobs.map(t=>t.result?.receipt),...(ci?[ci.stamp]:[])])
const verified=(p,ci,plan)=>p.test?.deployment?.stamp===ci?.stamp&&
 (p.test?.result!=='passed'||p.test.audit?.complete&&p.test.audit.stamp===plan.stamp)?p.test:undefined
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
 const owners=ownersOf(s,team,all)
 let indexed
 const sources=s.delivery?origins(s.book):null
 for(const row of s.book.sections){
  if(id&&row.id!==id)continue
  if(!row.confirmed||sectionView(row,team).state!=='已确认')continue
  const p=active(s,team,row,all)
  const info={id:row.id,title:row.title,stamp:hash(row).slice(0,20),owner:row.owner,designs:refs(s.book,row.id)}
  if(!p){
   const roles=lanes.filter(r=>row.assignments[r]?.length||row.consults?.some(q=>q.role===r&&!q.paused))
   const event=s.book.journal.findLast(e=>e.id===row.id&&e.op==='incremental'&&e.revision===row.revision)
   const incremental=event?.record.mode==='review'?event.record:undefined
   plans.push({...info,incremental,status:s.delivery?.[uid(s,row)]?'mapping_changed':'proposed',roles,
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
    if(!local.ready&&local.recheck){
     const drift=local.recheck.changed.filter(r=>['unverified','mismatch','failed'].includes(r.reason))
     if(drift.length)job.pause={stamp:local.stamp,routes:drift}
    }
    if(local.ready)job.start={tool:'patrol_integration',args:job.integration.args,stamp:local.stamp,environment:local.environment}
   }
  }
  for(const job of jobs){
   const t=p.jobs.find(j=>j.key===job.key)
   if(job.mine&&job.status==='ready'&&t.handoff)job.handoff=t.handoff.receipt
   if(job.mine&&job.status==='ready'&&t.claim&&!t.result&&t.claim.member!==who&&t.claim.until<=Date.now())
    job.expired=short(t.claim.nonce)
   if(job.status==='busy'&&job.member===who&&t.claim.pending)
    job.blockers=blockers(owners,t,t.claim.pending)
  }
  peerViews(s,p,row,all,team,jobs,who,source)
  const ready=jobs.every(t=>t.status==='reported')
  const selfTest=selfTestPlan(p,row,ready?build(p,deployment):undefined)
  const test=ready?verified(p,deployment,selfTest):undefined
  plans.push({...info,selfTest,plan:p.id,incremental:p.incremental,jobs,product:p.product,verifyOnly:p.verifyOnly,basis:p.basis,...(changed(s,row,p)?{previousDesigns:p.designs,designStamp:short(refs(s.book,row.id))}:{}),
    deployment,status:ready?(deployment&&!deployment.ready?deployment.step:test?.result==='passed'?'tested':!team.devtest.length?'missing_devtest':'selftest'):'development',
    ...(ready?{build:build(p,deployment),test}:{} )})
 }
 return {plans,routes:all}
}

function roleEpoch(db,s,who,role){
 return db.prepare("SELECT 1 FROM sqlite_master WHERE name='role_epochs'").get()
  &&db.prepare('SELECT epoch FROM role_epochs WHERE project=? AND staff=? AND role=?').get(s.scope.projectNo,who,role)?.epoch
}
export function buildActor(db,s,fp,context,who,role,epoch=roleEpoch(db,s,who,role)){
 return hash(epoch?[fp,context,who,role,epoch]:[fp,context,who,role])
}
export const continuationId=claim=>'again_'+short([claim.nonce,claim.request])
// The receipt and workspace state commit in the same SQLite transaction.
// Keep only fingerprints and bounded update acknowledgments, never a ticket,
// guard, source, checkpoint text or a build_take response.
function recordUpdateOnce(storage,fp,actor,args,options,basis,execute){
 const id=options.writeId
 if(id===undefined)return execute()
 check(typeof id==='string'&&/^[a-zA-Z0-9_-]{12,80}$/.test(id),'invalid_request_id')
 const key=hash([fp,id]),digest=hash([actor,args,options.guard,options.files])
 storage.exec(`CREATE TABLE IF NOT EXISTS build_receipts(
   id TEXT PRIMARY KEY, digest TEXT NOT NULL, basis TEXT NOT NULL, ack TEXT NOT NULL, expires INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS receipt_expiry ON build_receipts(expires)`)
 const prev=storage.prepare('SELECT * FROM build_receipts WHERE id=?').get(key)
 if(prev){
  check(prev.digest===digest,'write_id_conflict')
  check(prev.expires>Date.now()&&prev.basis===basis(),'stale_write_receipt')
  return JSON.parse(prev.ack)
 }
 const result=execute()
 const now=Date.now()
 storage.prepare('DELETE FROM build_receipts WHERE expires<=?').run(now)
 storage.prepare('INSERT INTO build_receipts VALUES(?,?,?,?,?)')
   .run(key,digest,basis(),JSON.stringify(result),now+86400000)
 return result
}

export function work(db,s,team,who,role,context,fp,args,handler,storage){
 const options=args.at(-1)?.constructor===Object?args.at(-1):{}
 if(options===args.at(-1))args=args.slice(0,-1)
 const [op,id,...rest]=args
 const all=targets(db,s)
 const epoch=roleEpoch(db,s,who,role)
 const actor=buildActor(db,s,fp,context,who,role,epoch)
 const ctx=db.prepare('SELECT source FROM mcp_contexts WHERE id=? AND fp=?').get(context,fp)
 if(op==='recover'){
  const g=parseGuard(id,ctx?.source)
  return inspectRecovery(s,delivery(db,s,team,who,undefined,ctx.source),who,role,actor,g,rest[0])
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
  plan.baseline=snapshot(row)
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
  plan.baseline=snapshot(row)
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
  if(decision==='visual'){
   const delta=[{topic:'display.design',text:'高保真设计稿已更新'}]
   const changed=invalidateJobs(p,fronts.map(t=>t.key),{revision:row.revision,delta})
   p.incremental={mode:'incremental',plan:p.id,revision:row.revision,delta,
    ...partition(p,changed)}
  }
  p.designs=images
  return {step:'reviewed',receipt:handler.log(op,row,{plan,revision,decision,reference})}
 }
 if(op==='build_test'||op==='browser'){
  check(role==='devtest'&&team.devtest.includes(who),'wrong_role')
  const ci=tracked(s,p)?combination(s,p,p.jobs,components(db,s)):undefined
  const selfTest=selfTestPlan(p,row,build(p,ci))
  const activeTest=verified(p,ci,selfTest)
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
  const request=requestHash??hash([who,options.evidence,checks?[...args.slice(0,-1),checks]:args])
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
  const audit=reconcile(selfTest,browser?{stamp:selfTest.stamp,assertions:browser.assertions}:options.evidence)
  if(outcome==='passed'&&!audit.complete)return {step:'needs_evidence',build:version,selfTest,audit,
   guide:'按 caseId 补齐缺失断言或复测未通过项，再一次提交全部证据。实测失败按 auto 提交 checks，环境问题填 blocked。'}
  const out=handler.act(['verify',id,hash(row).slice(0,20),version,'integration',fix?'failed':outcome,summary,source])
  p.test={result:outcome,summary,source,receipt:out.receipt,member:who,audit}
  out.audit=audit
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
 const owners=ownersOf(s,team,all)
 const current=stage(s,p,t,team,row,who)
 check(current.status!=='design_changed','design_review_required')
 const old=t.peer??t.claim
 const release=op==='build_update'&&['release','discard'].includes(rest[2])
 if(!release&&!t.result&&old?.member===who&&old.replyBasis)
  check(validReply(s,p,row,all,team,t,old.replyBasis),'stale_recovery')
 const g=options.guard!==undefined?parseGuard(options.guard,ctx.source,release):undefined
 if(g?.draft)check(old?.guard?.draft===g.draft&&(op==='build_take'||op==='build_update'&&['renew','checkpoint','unit','sync','reserve'].includes(rest[2])),'code_plan_changed')
 if(op==='peer_ask'&&t.claim?.guard)verify(t.claim.guard,g&&binding(s,p,t,all,actor,g),true)
 if(op==='peer_ask')return peerAsk(s,p,row,all,team,t,who,actor,current,rest,handler)
 if(op==='build_take'){
  const [,repo,ref,request,resume]=rest
  check(repository(repo)===route.repository&&branch(ref)===route.branch,'unmapped_source')
  check(/^[a-zA-Z0-9_-]{12,80}$/.test(request),'invalid_request_id')
  // Only re-issue the existing HTTP receipt for this actor and this live
  // lease. A stale continuation must never turn into a fresh claim.
  const again=/^again_[a-f0-9]{24}$/.test(request)
  if(again)check(!g&&!t.peer&&current.status==='busy'&&!t.claim.guard&&t.claim.actor===actor&&
    t.claim.member===who&&request===continuationId(t.claim),'stale_recovery')
  const proof=again?t.claim.request:hash([actor,request])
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
   t.claim={actor,contractStamp:contractStamp(p,t),inputs:inputs(p,t),member:who,request:proof,nonce:secret(),until:Date.now()+300000}
   t.claim.claimedAt=Date.now()
   t.claim.started=s.workOrder??0
   if(t.handoff){
    t.claim.handoff={summary:t.handoff.summary,receipt:t.handoff.receipt}
    delete t.handoff
   }
   if(old&&!old.published&&!t.peer&&old.member!==who&&!current.reason){
    t.claim.reassigned=true
    handler.log('build_reassigned',row,{plan:p.id,key,attempt:t.attempt})
   }
   if(now)t.claim.guard=binding(s,p,t,all,actor,g)
   const sameHttp=!old?.published&&!old?.guard&&old?.actor===actor&&old.member===who&&!current.reason&&!g
   if(old?.checkpoint&&(restore||t.peer||sameHttp))t.claim.checkpoint=old.checkpoint
   if(sameHttp&&old.resume)t.claim.resume=old.resume
   if((sameHttp||restore||t.peer)&&!current.reason){
    for(const key of ['started','handoff','reassigned','pending'])if(old[key]!=null)t.claim[key]=old[key]
    if(old.resources?.length){
     const pending=t.claim.pending
     reserve(owners,t,old.resources)
     if(pending)t.claim.pending=pending
    }
   }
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
  const indexedRepo=components(db,s).find(r=>r.key===t.route)
  return {step:'claimed',repositoryKnowledge:repositoryGuide(indexedRepo,[row.title,t.focus].join(' ')),recovered:!!recovered,ticket,until:t.claim.until,kind:t.kind,attempt:t.attempt,route,focus:t.focus,
   incremental:p.incremental,jobChange:t.jobChange,priorReceipt:t.priorReceipt,previousInterfaces:t.priorContract?.interfaces,
   coordination:t.kind==='contract'?'保存设计与发布接口时自动核对同仓库其他需求。':'改动前由 Agent 用 reserve 和 files 检查范围，遇到冲突保留改动。交接只参考进度，先核对本地和远端差异。',
   technical:forClaim(p,t),handoff:t.claim.handoff,reassigned:t.claim.reassigned,testCases:selfTestPlan(p,row).cases,product:p.product,
   showcase:t.kind==='front'&&t.showcase?showcase(db,s,p,row,t):undefined,
   integration:t.kind==='front'?report(db,s,p,row,t,team,who):undefined,
   frontendGuide:t.role==='front'?'按原型核对交互和异常状态，按最新关联 UI 稿核对样式。用 patrol_components 按业务动作检索已有页面，核对复用示例和封装层，复用表单、表格、权限、请求与主题规范。按依赖中的正式契约实现，记录浏览器走查结果与需人工调校项。':undefined,
   detectedInterfaces:t.kind==='contract'?indexedRepo?.facts?.provides.slice(0,60):undefined,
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
  if(t.kind==='contract')reserve(owners,t,contractKeys(forClaim(p,t).interfaces??[]))
  if(result.step==='saved')handler.log(op,row,{plan:p.id,key,revision:result.revision})
  return result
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
 const basis=()=>{
  const state=stage(s,p,t,team,row,who)
  if(state.status==='busy'&&t.claim.guard)verify(t.claim.guard,binding(s,p,t,all,actor,t.claim.guard),true)
  const pair=rest[2]==='sync'&&link(p,t)
  const peers=pair?[pair.front,pair.back].map(j=>[j.key,j.claim?.syncAuth,!!allowed(j)]):undefined
  return hash([p.id,t,inputs(p,t),state.status,state.reason,peers,peers&&p.exchanges])
 }
 return recordUpdateOnce(storage,fp,actor,args,options,basis,()=>{
  const [,ticket,action,commit,summary,source,raw,stamp]=rest
  check(raw==null||action==='contract','invalid_interfaces')
  check(stamp==null||action==='commit','contract_mismatch')
  const digest=hash(options.files===undefined?args:[args,options.files])
  if(action==='handoff'&&t.handoff?.digest===digest&&t.handoff.actor===actor)return {step:'released',receipt:t.handoff.receipt}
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
  if(options.files!==undefined)check(t.kind!=='contract'&&['reserve','renew','checkpoint','commit'].includes(action),'invalid_scope_files')
  if(action==='reserve')return reserve(owners,t,fileKeys(options.files),true)
  if(options.files!==undefined)reserve(owners,t,fileKeys(options.files))
  if(action==='handoff'){
   check(!t.claim.guard?.draft,'code_plan_changed')
   checkpoint(t,summary)
   const receipt=handler.log('build_handoff',row,{plan:p.id,key,attempt:t.attempt,claimedAt:t.claim.claimedAt})
   t.handoff={summary,actor,digest,receipt}
   delete t.claim
   return {step:'released',receipt}
  }
  if(action==='seal'){
   check(t.claim.guard&&['front','back'].includes(t.kind)&&!t.claim.guard.draft&&/^[a-f0-9]{64}$/.test(source),'code_plan_changed')
   t.claim.guard.draft=source
   t.claim.syncAuth=hash([fp,epoch])
   handler.log('build_seal',row,{plan:p.id,key,attempt:t.attempt})
   return {step:'sealed',until:t.claim.until=Date.now()+300000}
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
   // A live claim with the same dependency fingerprint may finish against
   // its original compatible schema. New claims must always use the latest.
   check((stamp??undefined)===contractStamp(p,t)||stamp&&stamp===t.claim.contractStamp&&t.claim.inputs===inputs(p,t),'contract_mismatch')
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
  reserve(owners,t,t.kind==='contract'?contractKeys(record.interfaces??[]):fileKeys(JSON.stringify([source.split('#')[0]])))
  t.claim.published=s.workOrder=(s.workOrder??0)+1
  const receipt=handler.log('build_result',row,{...record,claimedAt:t.claim.claimedAt})
  t.result={...record,receipt}
  if(t.priorContract){
   const previous=t.priorContract
   const safe=compatible(previous.interfaces,record.interfaces)
   const clients=p.jobs.filter(j=>j.route!==t.route&&j.after.includes(t.key))
   delete t.priorContract
   if(safe)t.result.inputReceipt=previous.inputReceipt??previous.receipt
   const delta=[{topic:'technical.contract',text:'上游契约变化，请核对依赖字段和兼容性',provider:t.route}]
   const impacted=safe?[]:invalidateJobs(p,clients.map(j=>j.key),{revision:row.revision,delta})
   const update=p.incremental
   Object.assign(update,partition(p,[...new Set([...update.changed,...impacted])]))
   const event={key:t.key,compatible:safe,impacted}
   ;(update.contracts??=[]).push(event)
   reviseScope(p,row,impacted,delta)
   handler.log('contract_impact',row,{plan:p.id,...event})
  }
  t.claim.digest=digest
  t.claim.until=0
  return {step:'reported',receipt}
 })
}
