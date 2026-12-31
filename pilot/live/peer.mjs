import {dependency} from './interfaces.mjs'
// Questions live on the originating implementation, inside the same transaction
// as its claim. Only the matched Git contexts get question and answer text.
import {check,hash,secret} from './common.mjs'
import {topicOK,clean,privateText} from './knowledge.mjs'
import {gitSource} from './routing.mjs'
import {trackKey} from './git-context.mjs'

const routeOf=(all,t)=>all.find(r=>r.key===t.route)
const onRoute=(source,r)=>r&&source===gitSource(r.repository,r.branch)
const implementation=t=>t.kind!=='contract'
const members=(row,team,t)=>{
 const people=team[t.role]??[]
 return row.assignments[t.role]?.length?row.assignments[t.role].filter(v=>people.includes(v)):people
}
function recipient(p,row,team,t){
 const people=members(row,team,t)
 // An existing implementer or contract author is stronger evidence than a role.
 const contract=p.jobs.find(j=>j.route===t.route&&j.kind==='contract')
 const assigned=t.result?.member??(t.claim?.until>Date.now()?t.claim.member:null)??contract?.result?.member
 if(assigned&&people.includes(assigned))return assigned
 check(people.length===1,people.length?'peer_ambiguous':'peer_unassigned')
 return people[0]
}
function basis(s,p,row,all,a,b){
 const tracked=t=>{
  const r=routeOf(all,t)
  const v=s.book.gitTracks?.[trackKey(r.repository,r.branch)]
  return [t.key,t.attempt,t.after.map(k=>dependency(p,k)),v?.head,v?.deleted,v?.gap]
 }
 return hash([p.origin??row.confirmed,tracked(a),tracked(b),p.designs])
}
export function validReply(s,p,row,all,team,a,q){
 const b=p.jobs.find(j=>j.key===q.target)
 return b&&members(row,team,a).includes(q.from)&&members(row,team,b).includes(q.to)&&
  q.basis===basis(s,p,row,all,a,b)
}
const brief=q=>({number:q.number,topic:q.topic,question:q.question,target:q.target})
const response=q=>({...brief(q),answer:q.answer,source:q.source,receipt:q.receipt})
export function peerViews(s,p,row,all,team,jobs,who,source){
 for(const a of p.jobs){
  const q=a.peer
  if(!q)continue
  const job=jobs.find(j=>j.key===a.key),target=jobs.find(j=>j.key===q.target)
  const ok=validReply(s,p,row,all,team,a,q)&&!job.waiting&&!job.reason&&job.status!=='design_changed'&&target.status!=='design_changed'
  job.status=ok?q.status:'peer_stale'
  if((q.from===who||!members(row,team,a).includes(q.from))&&job.mine&&onRoute(source,routeOf(all,a))){
   job.peer={number:q.number,topic:q.topic}
   if(ok&&q.answer)job.resume=response(q)
  }
  if(ok&&q.status!=='resumable'&&who===q.to&&target.mine&&onRoute(source,routeOf(all,target))){
   ;(target.inbox??=[]).push({...brief(q),from:a.key,role:a.role,status:q.status,
    ...(q.status==='gap'?{previous:q.answer}:{})})
  }
 }
}
export function peerAsk(s,p,row,all,team,t,who,actor,current,rest,handler){
 const [,ticket,target,topic,question]=rest
 check(!privateText.test(question),"private_data")
 const retry=hash([actor,...rest])
 if(t.peer){
  check(t.peer.retry===retry,'peer_pending')
  return {step:'unchanged',number:t.peer.number,target:t.peer.target}
 }
 check(t.claim?.actor===actor&&t.claim.proof===hash(ticket)&&current.status==='busy','invalid_lease')
 check(topicOK(topic)&&topic.startsWith('technical.')&&clean(question,6,240),'peer_fields')
 const related=p.technical?.docs.find(d=>d.route===t.route)?.related??[]
 const candidates=p.jobs.filter(j=>j.key!==t.key&&(implementation(t)?implementation(j):
   j.kind==='contract'&&related.includes(j.route)))
 const linked=candidates.filter(j=>t.after.some(k=>p.jobs.some(u=>u.key===k&&u.route===j.route)))
 const choice=target==='auto'?(linked.length?linked:candidates):candidates.filter(j=>j.key===target)
 check(choice.length===1,choice.length?'peer_ambiguous':'peer_unassigned')
 const b=choice[0],to=recipient(p,row,team,b)
 const q={number:secret().slice(0,22),topic,question,from:who,to,target:b.key,status:'asking',
  basis:basis(s,p,row,all,t,b),retry,guard:t.claim.guard,checkpoint:t.claim.checkpoint,resources:t.claim.resources,started:t.claim.started,handoff:t.claim.handoff}
 t.peer=q
 handler.log('peer_ask',row,{plan:p.id,key:t.key,number:q.number,target:q.target,topic,claimedAt:t.claim.claimedAt})
 delete t.claim
 return {step:'asking',number:q.number,target:q.target,next:'不转发。用 patrol_watch 等待，查看本需求 focus 引导。其他任务可继续。'}
}
export function peerReply(p,row,all,team,who,role,source,rest,handler,views){
 const [number,result,answer,ref]=rest
 check(!privateText.test(answer)&&!privateText.test(ref),"private_data")
 const digest=hash([who,role,source,...rest])
 const a=p.jobs.find(t=>t.peer?.number===number)
 if(!a){
  // A successful transport retry after the sender already resumed is read-only.
  const ack=p.jobs.find(t=>t.lastPeerAck?.digest===digest)?.lastPeerAck
  const target=ack&&p.jobs.find(t=>t.key===ack.target)
  if(target&&members(row,team,target).includes(who)&&onRoute(source,routeOf(all,target)))
   return {step:'unchanged',receipt:ack.receipt}
 }
 check(a,'stale_peer')
 const q=a.peer,b=p.jobs.find(t=>t.key===q.target)
 check(b?.role===role&&who===q.to&&members(row,team,b).includes(who),'not_assigned')
 check(onRoute(source,routeOf(all,b)),'unmapped_source')
 check(views.find(j=>j.key===a.key)?.status===q.status,'stale_peer')
 check(['fact','gap'].includes(result)&&clean(answer,6,240)&&clean(ref,2,120),'answer_fields')
 const status=result==='fact'?'resumable':'gap'
 if(q.status===status&&q.answer===answer&&q.source===ref)return {step:'unchanged',receipt:q.receipt}
 check(q.status==='asking'||q.status==='gap'&&status==='resumable','peer_conflict')
 const receipt=handler.log('peer_reply',row,{plan:p.id,key:a.key,number,result})
 Object.assign(q,{answer,source:ref,status,receipt,digest})
 return {step:status,receipt}
}
export function peerCancel(row,team,p,t,who,number,handler){
 const q=t.peer
 check(q?.number===number,'stale_peer')
 check(q.from===who||!members(row,team,t).includes(q.from),'not_assigned')
 delete t.peer
 return {step:'cancelled',receipt:handler.log('peer_cancel',row,{plan:p.id,key:t.key,number})}
}
