import {hash,check} from './common.mjs'
import {contractStamp} from './interfaces.mjs'
import {rulesOf} from '../../tools/rule-bundle.mjs'

// Never guess a sibling where multiple contracts/jobs share a role.
export function link(plan,task){
 if(!['front','back'].includes(task.kind))return
 const stamp=contractStamp(plan,task)
 if(!stamp)return
 const jobs=plan.jobs.filter(j=>['front','back'].includes(j.kind)&&contractStamp(plan,j)===stamp)
 const api=plan.jobs.filter(j=>task.after.includes(j.key)).flatMap(j=>j.result?.interfaces??[])
 if(!['GET /alerts','POST /exports'].every(key=>api.some(i=>i.method+' '+i.path.replace(/^\/api\/projects\/(?:\:\w+|\{\w+\})(?=\/)/,'')===key&&i.request?.assignee==='string?')))return
 if(jobs.length!==2||jobs[0].kind===jobs[1].kind)return
 if(jobs.some(j=>jobs.some(dep=>j.after.includes(dep.key))))return
 return {stamp,front:jobs.find(j=>j.kind==='front'),back:jobs.find(j=>j.kind==='back')}
}
const owner=j=>hash([j.key,j.route,j.attempt,j.claim?.actor,j.claim?.guard?.basis,j.claim?.guard?.draft,j.claim?.guard?.head])
const valid=(ok)=>check(ok,'stale_candidate')
export function exchange(plan,task,raw,allowed,log){
 const pair=link(plan,task)
 valid(pair&&raw.length<1600)
 const {front,back,stamp}=pair
 const msg=JSON.parse(raw)
 const {op,base}=msg
 valid(msg.stamp===stamp&&typeof base==='string'&&/^[a-f0-9]{64}$/.test(base))
 const key=hash([stamp,front.key,back.key])
 const pool=plan.exchanges??={}
 let c=pool[key]
 const publish=op==='publish'
 if(publish){
  valid(task===back&&allowed(back))
  const rules=rulesOf(msg.rules)
  const reset=c&&owner(back)!==c.owner
  if(!c||reset||c.rules.others!==rules.others){
   const version=hash([plan.id,stamp,base,owner(back),rules,c?.version])
   valid(reset?msg.prev==='':msg.prev===(c?.version??''))
   if(c&&!reset)valid(c.status==='repair'&&base===c.base&&c.round<5)
   c=pool[key]={stamp,base,rules,version,owner:owner(back),round:reset?1:(c?.round??0)+1,status:'candidate'}
   log('sync_offer',{key:back.key,target:front.key,version,round:c.round,stamp})
  }
 }else if(!c||owner(back)!==c.owner){
  valid(op==='read'&&(!c||task===back))
  return {status:'waiting',stamp}
 }
 valid(c.base===base&&allowed(back))
 if(op==='reject'||op==='accept'){
  valid(task===front&&msg.version===c.version&&allowed(front))
  const reject=op==='reject'
  if(reject)valid(msg.reason==='assignee.others')
  const status=reject?'repair':'accepted'
  valid(c.status==='candidate'||(c.status===status&&c.reader===owner(front)))
  if(c.status!==status){
   c.reader=owner(front)
   c.status=status
   log(reject?'sync_repair':'sync_accept',{key:front.key,target:back.key,version:c.version,round:c.round,stamp})
  }
 }else valid(publish||op==='read')
 if(c.reader)valid(owner(front)===c.reader&&allowed(front))
 return {status:c.status,stamp,version:c.version,round:c.round,rules:c.rules}
}
