// Stored outside the PRD revision and work queues. A post is never an approval.
import {check,hash} from './core.mjs'
import {clean} from './knowledge.mjs'
import {recordComment,checkedRegion} from './journey.mjs'

function channel(state,row){
  return state.discussions?.find(t=>t.id===row.id)
}
function topic(c,p,number){
  return [...(p.comments??[]),...c.posts].find(n=>!n.removedAt&&n.number===number)
}
function present(c,n){
  const thread=c?.threads.find(t=>t.number===n.number)
  return thread?{...n,...thread}:n
}
export function withDiscussion(state,row){
  const p=row.prototype,c=channel(state,row)
  if(!p||!c)return p
  return {...p,comments:[...(p.comments??[]),...c.posts.filter(n=>!n.removedAt)].map(n=>present(c,n))}
}
// Keep post numbers stable. Never withdraw a routed point or its source recording.
export function changePostVisibility(state,row,input,author){
  const c=channel(state,row)
  const n=c?.posts.find(post=>post.number===input.post)
  check(n&&n.author.id===author.id&&n.version===input.origin,'unauthorized')
  const full=present(c,n)
  check(!full.replies?.length&&!full.trace&&!row.prototype.comments?.some(t=>t.origin?.parent===n.number),'stale_section')
  if(input.restoreAt!==undefined){
    check(n.removedAt&&n.removedAt===input.restoreAt&&Date.now()-n.removedAt<=15000,'stale_section')
    delete n.removedAt
    return {note:present(c,n)}
  }
  n.removedAt??=Date.now()
  return {removedAt:n.removedAt}
}
function thread(state,row,number){
  const c=channel(state,row)
  let t=c.threads.find(t=>t.number===number)
  if(!t){t={number,replies:[]};c.threads.push(t)}
  return t
}
function ensure(state,row){
  if(!channel(state,row))(state.discussions??=[]).push({id:row.id,posts:[],threads:[]})
  return channel(state,row)
}
export function respond(state,row,input,author){
  const c=ensure(state,row),n=topic(c,row.prototype,input.parent)
  check(n&&n.version===input.origin&&clean(input.text,1,240),'invalid_reply')
  const t=thread(state,row,n.number)
  const prior=t.replies.find(r=>r.author.id===author.id&&r.key===input.key)
  check(typeof input.key==='string'&&/^[\w-]{8,64}$/.test(input.key),'invalid_reply')
  if(prior)check(input.text===prior.text,'retry_conflict')
  else{
    check(t.replies.length<120,'reply_limit')
    t.replies.push({author,text:input.text,key:input.key,at:Date.now()})
  }
  return {note:present(c,n)}
}
export function publishPost(state,row,item,author){
  const c=ensure(state,row),p=row.prototype
  const {note}=recordComment({...p,accepted:false,comments:[]},item.page,item.anchor,item.path,item.text,
    item.context===undefined?undefined:JSON.stringify(item.context))
  const image=note.region?.image
  if(image)check(row.visuals?.some(v=>v.slot===image.slot&&v.version===image.version),'stale_visual')
  const prior=c.posts.find(n=>!n.removedAt&&n.author.id===author.id&&n.version===p.version&&n.page===note.page&&
    n.text===note.text&&n.anchor===note.anchor&&n.path===note.path&&!!n.voice===!!note.voice&&hash(n.region??null)===hash(note.region??null)&&
    hash(present(c,n).trace?.steps??null)===hash(item.steps??null))
  if(prior)return present(c,prior)
  check(c.posts.length<240,'comment_limit')
  Object.assign(note,{number:'T'+(c.posts.length+1),author,at:Date.now(),discussion:true})
  c.posts.push(note)
  return attach(state,row,note,author,item.steps)
}
export function attach(state,row,note,author,steps){
  const c=ensure(state,row)
  const t=thread(state,row,note.number)
  if(!t.author)Object.assign(t,{author,at:Date.now()})
  if(steps!==undefined){
    check(note.voice,'product_only')
    const trace=validateTrace(row.prototype,steps,note.page)
    check(!t.trace||hash(t.trace.steps)===hash(steps),'retry_conflict')
    t.trace??=trace
  }
  return present(c,note)
}
// Allow only bounded state indexes and counters. Labels come from the original prototype.
export function validateTrace(p,steps,start){
  const keys=['page','ms','event','selected','visible','choices','phase','attempt','files','downloads','action','error','region','scroll','device']
  const inputs=p.pages.flatMap(pg=>pg.inputs??[]).filter(f=>f.options)
  const uint=(v,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=0&&v<=max
  const rows=(v,n)=>Array.isArray(v)&&v.length<=n&&new Set(v).size===v.length&&v.every(i=>uint(i,n-1))
  check(Array.isArray(steps)&&steps.length>=2&&steps[0]?.event==='start'&&steps.at(-1)?.event==='end'&&steps[0]?.page===start&&steps[0]?.ms===0,'invalid_trace')
  let prev
  for(const f of steps){
    const pg=p.pages.find(t=>t.id===f?.page)
    check(pg&&(f.device===undefined||f.device==='mobile')&&f.device===steps[0].device&&Object.keys(f).every(k=>keys.includes(k))&&uint(f.ms)&&(!prev||f.ms>=prev.ms)&&
      ['start','choose','filter','input','click','jump','reset','mark','end'].includes(f.event)&&
      ['','处理中','失败','成功'].includes(f.phase)&&[f.attempt,f.files,f.downloads].every(v=>uint(v))&&
      typeof f.error==='boolean'&&rows(f.visible,pg.rows?.length??0)&&Array.isArray(f.selected)&&
      f.selected.length===p.pages.length&&f.selected.every((arr,i)=>rows(arr,p.pages[i].rows?.length??0))&&
      Array.isArray(f.choices)&&inputs.length===f.choices.length&&f.choices.every((v,i)=>uint(v,inputs[i].options.length-1))&&
      (f.event==='click'?prev&&uint(f.action,prev.actions.length-1):f.action===undefined),'invalid_trace')
    if(f.event==='mark'){
      check(f.region&&f.region.device===f.device&&!f.region.image&&(f.scroll===undefined||uint(f.scroll,100000)),'invalid_trace')
      checkedRegion(pg,f.region.targets?.[0]??pg.title,f.region)
    }else check(f.region===undefined&&f.scroll===undefined,'invalid_trace')
    prev={actions:pg.actions,ms:f.ms}
  }
  return {steps,pages:p.pages}
}

// Only explicitly routed work gets replay context. Never feed forum replies to an agent as commands.
export function walkthrough(state,row,number){
  const t=channel(state,row)?.threads.find(t=>t.number===number)?.trace
  if(!t)return
  let index=0
  return t.steps.map((step,i)=>{
    const prev=t.pages.find(pg=>pg.id===t.steps[i-1]?.page)
    return {ms:step.ms,...(step.device?{device:step.device}:{}),page:step.page,event:step.event,action:prev?.actions[step.action]?.label,
      ...(step.region?{mark:++index,region:step.region}:{}),
      selected:step.selected.flat().length,phase:step.phase,attempt:step.attempt,downloads:step.downloads,error:step.error}
  })
}
