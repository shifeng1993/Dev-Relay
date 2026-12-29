// Local, content-addressed sparse index. Raw document text and embeddings never
// leave the process. Only line numbers and typed scalar leads are exposed.
import {hash} from './common.mjs'

const cache=new Map()
let used=0
const limit=2600000
function terms(s){
  const out=[]
  for(const w of s.normalize('NFKC').toLowerCase().match(/[a-z0-9_.-]+|[\p{Script=Han}]+/gu)??[]){
    if(/^[a-z0-9_.-]/.test(w)||w.length===1)out.push(w)
    else for(let i=1;i<w.length;i++)out.push(w.slice(i-1,i+1))
  }
  for(const [pattern,label] of [
    [/页大小|分页|每页|条\/页|page[ _.-]?size/i,'@page'],
    [/下载记录|下载历史|历史下载/,'@history'],
    [/保留期|有效期|过期|保存期限/,'@expiry'],
    [/按钮|button/i,'@button'],
    [/表格|列表|table/i,'@table']
  ])if(pattern.test(s))out.push(label)
  return out
}
const types=[
  ['display.pageSize',/(?:每页|分页大小|pageSize)\s*(?:(?:默认|显示|为|[:=：]|设置为|展示)\s*){0,3}([1-9]\d{0,3})(?:\s*条|(?=\s|[。；，.,;]|$))/i],
  ['business.retention',/(?:文件|下载记录|历史记录).{0,8}?(?:保留|保存|有效期)(?:为|默认|[:：])?\s*([1-9]\d{0,3})\s*天/],
  ['technical.timeout',/(?:请求|接口)超时(?:时间)?(?:为|默认|[:：])?\s*([1-9]\d{0,4})\s*秒/]
]
function extract(raw,line){
  const text=raw.replace(/[*_`]/g,'').trim()
  if(!text||text.length>200||/[?？]|示例|例如|假设|原来|不再|废弃|过往|禁止|最多|不得|不应|上限|最少|建议|可选|仅供|其他|例外|旧版|改为|调整为|修改为|(?:到|至|或|~|～|-)\s*\d/.test(text))return
  const level=/必须|强制|一律/.test(text)?'must':'default'
  const assignment=raw.trim().match(/^(?:[-*]\s+)?(?:(?:强制|默认|必须)[：:\s]+)?`?((?:business|display|technical)\.[A-Za-z][A-Za-z0-9._-]{0,62})`?\s*[:=：]\s*`?(true|false|\d{1,8})`?[。;；]?$/)
  if(assignment)return {topic:assignment[1],value:assignment[2],level,line}
  if((text.match(/\d+/g)??[]).length!==1)return
  for(const [topic,re] of types){
    const m=text.match(re)
    if(m)return {topic,value:m[1],level,line}
  }
}
function parse(body){
  const chunks=[],rules=[],seen=new Set(),content=new Set()
  let part='',heading='',start=1,end=1,fence=''
  function flush(){
    if(part&&!content.has(part)){
      chunks.push({from:start,to:end,words:terms(heading+' '+part)})
      content.add(part)
    }
    part=''
  }
  // Bound storage on files with many very short sections or unusually long lines.
  let line=0
  for(const raw of body.split('\n')){
    line++
    const text=raw.trim()
    if(!text)continue
    const delimiter=text.match(/^(```|~~~)/)?.[1]
    if(delimiter){if(!fence||delimiter===fence)fence=fence?'':delimiter;continue}
    if(!fence&&/^#{1,6}\s/.test(text)){if(chunks.length<1500||part.length>210)flush();heading=text.slice(0,80)}
    if(!fence&&!/^ {4}|^\t/.test(raw)&&rules.length<30&&text.length<=240&&!/^>/.test(text)){
      const rule=extract(text,line)
      const key=rule&&[rule.topic,rule.level,rule.value].join('/')
      if(rule&&!seen.has(key)){rules.push(rule);seen.add(key)}
    }
    for(let pos=0;pos<text.length;pos+=360){
      const piece=text.slice(pos,pos+360)
      if(part.length+piece.length>420)flush()
      if(!part)start=line
      part+=' '+piece
      end=line
    }
  }
  flush()
  return {chunks,rules,signature:hash(body.trim().replace(/\r\n/g,'\n'))}
}
function indexed(body){
  const key=hash(body)
  if(cache.has(key))return cache.get(key)
  const entry=parse(body)
  entry.size=body.length+entry.chunks.length*120
  while(cache.size&&used+entry.size>limit){
    const oldest=cache.keys().next().value
    used-=cache.get(oldest).size
    cache.delete(oldest)
  }
  if(entry.size<=limit){used+=entry.size;cache.set(key,entry)}
  return entry
}

export function analysis(book,pinned){
  const leads=[],duplicates=[],files=new Map()
  let documents=0,chunks=0
  for(const lib of ['norms','implementation']){
    for(const item of book[lib]?.items??[]){
      if(!item.document)continue
      const doc=indexed(item.document)
      documents++
      chunks+=doc.chunks.length
      const ref={library:lib,source:item.source,id:item.topic}
      const prior=files.get(doc.signature)
      if(prior){duplicates.push({...ref,original:prior.source});continue}
      files.set(doc.signature,ref)
      for(const rule of doc.rules)leads.push({...rule,...ref})
    }
  }
  const values=new Map()
  for(const r of [...leads,...pinned,...(book.implementation?.items??[]).filter(r=>!r.document)]){
    if(!values.has(r.topic))values.set(r.topic,new Set())
    values.get(r.topic).add(r.value)
  }
  const suggestions=leads.map(r=>{
    const published=pinned.find(t=>r.topic===t.topic)
    const observed=book.implementation?.items.find(t=>!t.document&&t.topic===r.topic)
    return {...r,conflict:values.get(r.topic).size>1,official:published?.value,observed:observed?.value}
  })
  return {documents,chunks,suggestions,duplicates}
}

// TF-IDF cosine ranking over individual passages, grouped back by source topic.
export function rank(rows,q,brief){
  const docs=[],df=new Map(),documents=new Set()
  for(const row of rows){
    const summary=terms([row.topic,row.text,row.applies,row.value,row.source].join(' '))
    docs.push({row,words:summary})
    if(row.document){
      const doc=indexed(row.document)
      if(!documents.has(doc.signature))for(const chunk of doc.chunks)docs.push({row,...chunk})
      documents.add(doc.signature)
    }
  }
  for(const doc of docs)for(const w of new Set(doc.words))df.set(w,(df.get(w)??0)+1)
  const vector=words=>{
    const map=new Map()
    for(const w of words)map.set(w,(map.get(w)??0)+Math.log(1+(docs.length+1)/(1+(df.get(w)??0))))
    let norm=0
    for(const v of map.values())norm+=v*v
    for(const [k,v] of map)map.set(k,v/Math.sqrt(norm))
    return map
  }
  const query=vector(terms(q)),best=new Map()
  for(const {row,words,from,to} of docs){
    let score=0
    if(words.some(w=>query.has(w)))for(const [k,v] of vector(words))score+=v*(query.get(k)??0)
    if(!from&&row.topic===q)score+=2
    if(score>0&&score>(best.get(row.topic)?.score??0))
      best.set(row.topic,{...brief(row),score,...(from?{passage:{from,to}}:{})})
  }
  const seen=new Set()
  for(const row of rows){
    if(!row.document)continue
    const signature=indexed(row.document).signature
    if(seen.has(signature))continue
    seen.add(signature)
    const idx=row.document.toLowerCase().indexOf(q.toLowerCase())
    if(idx<0)continue
    const from=row.document.slice(0,idx).split('\n').length
    const hit=best.get(row.topic)??{...brief(row),score:0}
    best.set(row.topic,{...hit,score:hit.score+1,passage:{from,to:from}})
  }
  for(const row of rows){
    const hit=best.get(row.topic)
    if(!row.document||!hit?.passage)continue
    const {from,to}=hit.passage
    const leads=indexed(row.document).rules.filter(r=>r.line>=from&&r.line<=to)
    if(leads.length)hit.unconfirmed=leads.slice(0,4)
  }
  return [...best.values()].sort((a,b)=>b.score-a.score).slice(0,5).map(r=>({...r,score:Number(r.score.toFixed(5))}))
}
