import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {policyFile,rulesOf} from './rule-bundle.mjs'
import {runStack} from './stack-runner.mjs'

export function baseOf(snapshot){
 const shared=Object.keys(snapshot).filter(f=>f!==policyFile&&/^(api|scripts)\//.test(f)).sort()
 return createHash('sha256').update(JSON.stringify(shared.map(f=>[f,snapshot[f].replaceAll('\r\n','\n')]))).digest('hex')
}
const pending=(version,reason)=>({step:'waiting',version,reason,passed:0,failed:0})
const blocked=(reason,version)=>({step:'blocked',version,reason,passed:0,failed:0})
// A suspended call never launches another model. The original task and bounded
// retry budget survive an offline peer, even after the stdio process exits.
export async function pairedRun(root,snapshot,role,send,changed){
 const base=baseOf(snapshot)
 const call=(op,fields={})=>send({op,base,...fields})
 const until=Date.now()+105000
 async function poll(current,predicate){
  while(!predicate(current)&&Date.now()<until){
   await delay(1500)
   current=await call('read')
  }
  return current
 }
 let item=await call('read')
 if(role==='back'){
  const rules=rulesOf(JSON.parse(snapshot[policyFile]))
  const rerun=item.status==='repair'||item.round>1||changed
  const local=await runStack(root,snapshot,role,rerun)
  if(local.step!=='passed')return {...local,version:item.version}
  if(item.status==='repair'&&item.rules.others===rules.others)return blocked('not_reproduced',item.version)
  item=await call('publish',{rules,prev:item.version??''})
  item=await poll(item,v=>v.status!=='candidate')
  if(item.status==='repair'){
   const replay=await runStack(root,snapshot,role,true)
   if(replay.reason!=='assignee.others')return blocked(replay.reason||'not_reproduced',item.version)
   return {...replay,version:item.version}
  }
  if(item.status!=='accepted')return pending(item.version,'awaiting_front')
  return {...local,version:item.version}
 }
 // Regenerate the single JSON data file from an enum. Nothing from the
 // other worktree can be evaluated as a module or written into this tree.
 for(let n=0;n<2;n++){
  item=await poll(item,v=>v.status==='candidate'||v.status==='accepted')
  const {version,status}=item
  if(!['candidate','accepted'].includes(status))return pending(version,'awaiting_back')
  const overlay={...snapshot,[policyFile]:JSON.stringify(rulesOf(item.rules))}
  const outcome=await runStack(root,overlay,'front',true)
  if(outcome.reason==='assignee.others'){
   item=await call('reject',{version,reason:outcome.reason})
   continue
  }
  if(outcome.stages?.includes('api'))await call('accept',{version})
  else if((await call('read')).version!==version)return blocked('stale_candidate')
  return {...outcome,version}
 }
 return pending(item.version,'awaiting_back')
}
