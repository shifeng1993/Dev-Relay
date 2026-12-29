import {check,hash} from './core.mjs'
import {clean} from './knowledge.mjs'
import {recordComment} from './journey.mjs'
import {beginPoint} from './points.mjs'
import {publishPost,attach,withDiscussion} from './discussion.mjs'
import {routeVoice} from './split.mjs'

// Called only for a deliberate handoff by the owning product member.
// One immutable recording, many separately versioned and answerable points.
export function splitVoice(s,row,input,author,roles,log,schedule){
  const p=row.prototype
  check(!p.accepted&&input.context?.voice===true&&!input.context.region&&Array.isArray(input.steps)&&
    Array.isArray(input.parts)&&input.parts.length>=2&&input.parts.length<=120,'invalid_split')
  const parent=publishPost(s,row,input,author)
  const marks=parent.trace.steps.filter(f=>f.event==='mark')
  const parts=input.parts
  check(marks.length<2||parts.length===marks.length,'invalid_split')
  const digest=hash(parts)
  const existing=p.comments?.filter(n=>n.origin?.parent===parent.number)??[]
  if(existing.length){
    check(existing.length===parts.length&&existing.every(n=>n.origin.digest===digest),'retry_conflict')
    return [parent,...withDiscussion(s,row).comments.filter(n=>n.origin?.parent===parent.number)]
  }
  const notes=parts.map((part,i)=>{
    check(part&&Object.keys(part).every(k=>['text','mark','to'].includes(k))&&
      part.mark===(marks.length>1?i+1:marks.length)&&['auto','product','front','back','ui'].includes(part.to)&&
      (clean(part.text,1,12000)||part.text===''&&marks.length>1),'invalid_split')
    const f=marks[part.mark-1]??parent.trace.steps[0]
    const pg=p.pages.find(t=>t.id===f.page)
    const region=f.region
    const text=part.text.trim()
    const title=text||'请结合完整讲解核对标注 #'+part.mark+' 的意图'
    const origin={parent:parent.number,part:i+1,total:parts.length,mark:part.mark,ms:f.ms,unmatched:!text,digest}
    const {note}=recordComment(p,pg.id,region?.targets[0]??pg.title,input.path,title,
      JSON.stringify({voice:true,region}),origin)
    const target=!text?'product':part.to==='auto'?routeVoice(text):part.to
    beginPoint(note,row,roles,target??'product')
    if(!target)schedule(note)
    log('route',row,{number:note.number,origin,...note.work})
    return attach(s,row,note,author)
  })
  return [parent,...notes]
}
