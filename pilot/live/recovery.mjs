import {dependency} from './interfaces.mjs'
// A Git-bound claim is opt-in. Neither an account nor a repository alone is a
// workspace. Keep only digests on the Hub; never store paths or uncommitted text.
import {hash,check} from './common.mjs'
import {validHead,trackKey} from './git-context.mjs'
import {gitSource} from './routing.mjs'
import {clean,privateText} from './knowledge.mjs'

export function parseGuard(raw,source,allowDirty=false){
 check(typeof raw==='string'&&raw.length<=1600,'workspace_required')
 let g
 try{g=JSON.parse(raw)}catch{throw Error('workspace_required')}
 check(g&&(g.draft===undefined||typeof g.draft==='string'&&/^[a-f0-9]{64}$/.test(g.draft))&&
  Object.keys(g).filter(k=>k!=='draft').sort().join(',')==='branch,clean,head,instance,repository,workspace'&&
  typeof g.workspace==='string'&&/^[a-f0-9]{64}$/.test(g.workspace)&&
  typeof g.instance==='string'&&/^[a-f0-9-]{36}$/.test(g.instance)&&validHead(g.head)&&typeof g.clean==='boolean','workspace_required')
 check(typeof g.repository==='string'&&typeof g.branch==='string'&&g.branch&&
  source===gitSource(g.repository,g.branch),'unmapped_source')
 check(allowDirty||g.clean||g.draft,'dirty_workspace')
 return {draft:g.draft,workspace:hash(g.workspace),instance:g.instance,head:g.head}
}
export function binding(s,p,t,all,actor,g){
 const linked=new Set([t.route,...t.after.map(k=>p.jobs.find(j=>j.key===k).route)])
 const tracks=[...linked].map(k=>{
  const r=all.find(r=>r.key===k)
  const v=s.book.gitTracks?.[trackKey(r.repository,r.branch)]
  check(!v?.deleted&&!v?.gap,'stale_recovery')
  return [k,v?.head]
 })
 const remote=tracks[0][1]
 check(!remote||remote===g.head,'head_changed')
 return {...g,actor,basis:hash([p.id,t.key,t.attempt,tracks,t.after.map(k=>dependency(p,k))])}
}
export function verify(saved,now,live=false){
 check(now,'workspace_required')
 check(saved.workspace===now.workspace&&saved.actor===now.actor,'workspace_mismatch')
 check(saved.draft===now.draft,'code_plan_changed')
 check(saved.head===now.head,'head_changed')
 check(saved.basis===now.basis&&(!live||saved.instance===now.instance),'stale_recovery')
}
export const recoveryKey=(claim,g)=>hash([claim.nonce,g.instance,g.basis]).slice(0,32)
export function checkpoint(t,text){
 // Text-only progress on an authorized live claim. File recovery still requires a guard.
 check(clean(text,2,240)&&!privateText.test(text),'invalid_checkpoint')
 t.claim.checkpoint=text
 return {step:'saved',until:t.claim.until=Date.now()+300000}
}
export function inspectRecovery(s,view,who,role,actor,g,key){
 const found=[]
 let mismatch=false
 for(const plan of view.plans){
  if(!plan.jobs)continue
  const p=Object.values(s.delivery).find(p=>p.id===plan.plan)
  for(const j of plan.jobs){
   if(!j.mine||j.role!==role||key!==undefined&&j.key!==key)continue
   const t=p.jobs.find(t=>t.key===j.key)
   const saved=t.peer??t.claim
   if(!saved?.guard||t.result||(t.peer?t.peer.from:t.claim.member)!==who)continue
   if(g.draft&&g.draft!==saved.guard.draft)continue
   if(saved.guard.workspace!==g.workspace||saved.guard.actor!==actor){mismatch=true;continue}
   const now=binding(s,p,t,view.routes,actor,g)
   verify(saved.guard,now)
   check(!j.waiting&&!j.reason&& !['design_changed','peer_stale'].includes(j.status),'stale_recovery')
   const route=view.routes.find(r=>r.key===t.route)
   const common={id:plan.id,key:t.key,role,title:plan.title,attempt:t.attempt,checkpoint:saved.checkpoint}
   const args={id:plan.id,key:t.key,repository:route.repository,branch:route.branch,asRole:role}
   if(t.peer){
    if(j.status!=='resumable'){found.push({...common,step:j.status});continue}
    args.resume=t.peer.number
   }else{
    if(saved.guard.instance===g.instance&&saved.until>Date.now()){found.push({...common,step:'active'});continue}
    check(['busy','ready'].includes(j.status),'stale_recovery')
    args.restore=recoveryKey(saved,now)
   }
   args.requestId=hash([args,g.instance]).slice(0,32)
   found.push({...common,step:t.peer?'resume':'recover',tool:'patrol_build_take',args,
    message:'重新核对 Git 与本地改动后仅接续原任务。核实已做的工作，先只读检查，禁止重复执行、擅自提交或推送。'})
  }
 }
 check(found.length||!mismatch,'workspace_mismatch')
 if(found.length>1)return {step:'ambiguous',count:found.length,
  candidates:found.map(({id,key,role,title,step})=>({id,key,role,title,step}))}
 return found[0]??{step:'idle'}
}
