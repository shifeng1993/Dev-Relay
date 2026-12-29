// Project state contains only previously authorized topic references, never a Git diff.
import {hash,check} from './common.mjs'
export const validHead=id=>typeof id==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(id)&&!/^0+$/.test(id)
export const trackKey=(repo,branch)=>hash([repo,branch])
const matches=(r,repo,ref)=>r.repository===repo&&r.branch===ref

// Older releases recorded the branch in the journal, not the editable source string.
// Match the exact captured source. Never retire a hand-written row just by prefix.
export function origins(book){
  const items=new Map((book.implementation?.items??[]).map(r=>[r.topic,r]))
  const result=new Map()
  for(const entry of book.journal){
    const capture=entry.record?.capture
    if(entry.op!=='knowledge'||entry.id!=='implementation')continue
    for(const topic of entry.record.changed??[])result.delete(topic)
    if(!capture)continue
    const {repository,branch,commit,updates}=capture
    for(const {topic,path} of updates){
      const item=items.get(topic)
      if(item?.source===repository+'@'+commit+' '+path)
        result.set(topic,{topic,path,repository,branch,commit})
    }
  }
  return result
}
export function state(book,repo,ref,refs=origins(book)){
  const tracked=[...refs.values()].filter(r=>matches(r,repo,ref))
  const pending=(book.recheck??[]).filter(r=>matches(r,repo,ref))
  const saved=book.gitTracks?.[trackKey(repo,ref)]
  const commits=new Set(tracked.map(r=>r.commit))
  const head=saved?.head??(commits.size===1?tracked[0].commit:'')
  return {head,tracked,pending,mixed:!saved&&commits.size>1,deleted:saved?.deleted??false}
}
export function move(book,repo,ref,head,via,deleted=false){
  const key=trackKey(repo,ref)
  const all=book.gitTracks??={}
  const last=all[key]
  const history=[...new Set([...(last?.history??[]),last?.head].filter(Boolean))].slice(-64)
  all[key]={repository:repo,branch:ref,head,history,via,deleted,at:new Date().toISOString()}
}
export function syncPlan(book,sources){
  const refs=origins(book)
  return sources.map(source=>{
    const {head,mixed,tracked,pending,deleted}=state(book,source.repository,source.branch,refs)
    const hint=({topic,path,commit})=>({topic,path,commit})
    return {...source,head,mixed,deleted,gap:!!book.gitTracks?.[trackKey(source.repository,source.branch)]?.gap,tracked:tracked.map(hint),pending:pending.map(hint)}
  })
}
export function advance(s,repo,ref,event,write){
  const b=s.book,{head,tracked,pending,mixed,deleted}=state(b,repo,ref)
  const {before,after,via,paths,topics}=event
  const hook=via==='push'
  const base=b.implementation?.revision??0
  const same=()=>({step:'unchanged',revision:base,head,pending:pending.map(r=>r.topic)})
  check(validHead(after)||hook&&event.deleted,'invalid_evidence')
  const cursor=b.gitTracks?.[trackKey(repo,ref)]
  if(head===after&&!mixed&&!!event.deleted===deleted){
    if(!hook&&cursor?.gap){
      check(before===head&&String(base)===event.base&&Array.isArray(topics)&&!topics.length,'stale_head')
      delete cursor.gap
    }
    return same()
  }
  const history=b.gitTracks?.[trackKey(repo,ref)]?.history??[]
  if(!hook){
    check(!deleted&&before===head&&!history.includes(after),'stale_head')
    check(String(base)===event.base,'stale_library')
    check(Array.isArray(topics)&&topics.length<=200&&topics.every(t=>tracked.some(r=>r.topic===t)),'invalid_evidence')
  }else if(history.includes(after)&&before!==head)return same()
  // Missing commits, a truncated push or an unknown migration baseline cannot prove
  // which files survived. Recheck only this repository and this branch.
  const incomplete=mixed||hook&&(!paths||before!==head||event.deleted||/^0+$/.test(before))
  // A file may supply multiple rules. Even if the host reported just one
  // matching topic, never leave siblings from the same changed file active.
  const files=paths??new Set(tracked.filter(r=>topics?.includes(r.topic)).map(r=>r.path.split('#')[0]))
  const changed=new Set(tracked.filter(r=>incomplete||files.has(r.path.split('#')[0])).map(r=>r.topic))
  const recheck=tracked.filter(r=>changed.has(r.topic))
  b.recheck=[...(b.recheck??[]),...recheck]
  let result={step:'advanced',revision:base,touched:[]}
  if(changed.size){
    result=write(base,b.implementation.items.filter(r=>!changed.has(r.topic)))
    b.journal.at(-1).record.invalidated={repository:repo,branch:ref,before,after,via,incomplete,topics:[...changed]}
  }
  // A gap may be an older push delivered late. Pause the evidence but do
  // not regress a known cursor. An authorized host reconciles the remote head.
  if(hook&&head&&before!==head){
    if(!cursor)move(b,repo,ref,head,via,deleted)
    b.gitTracks[trackKey(repo,ref)].gap=true
    return {...result,step:'reconcile',head,pending:[...pending,...recheck].map(r=>r.topic)}
  }
  move(b,repo,ref,after,via,!!event.deleted)
  return {...result,head:after,pending:[...pending,...recheck].map(r=>r.topic)}
}
