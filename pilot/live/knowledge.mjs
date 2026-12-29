// Admin-published, project-visible summaries only. Each book has two independent
// snapshots. No credentials, external calls, or executable document directives.
import {analysis,rank} from './knowledge-index.mjs'
import {check,hash} from './common.mjs'
export const clean=(v,n=1,max=500)=>typeof v==='string'&&v.trim().length>=n&&v.length<=max&&!/[<>\x00-\x1f]|sk-[\w-]{12,}|https?:\/\/|BEGIN .*PRIVATE KEY|bearer\s+\S+/i.test(v)
export const topicOK=t=>typeof t==='string'&&/^(display|business|permission|technical)\.[A-Za-z][A-Za-z0-9._-]{0,62}$/.test(t)
const kinds=['norms','implementation']
const fields=(o,names)=>o&&typeof o==='object'&&Object.keys(o).sort().join(' ')===[...names].sort().join(' ')
// Document bodies belong only to the authorized project library view. Model
// contexts, snapshots, external retrieval and references use the reviewed digest.
export function brief(row){
  if(!Object.hasOwn(row,'document'))return row
  const {document,format,...digest}=row
  return digest
}
export const privateText=/(?:password|passwd|token|api[_-]?key|secret|密码|密钥)\s*[:=：]|\b[A-Z]:[\\/]|\/Users\/|\/home\/|-----BEGIN|\bsk-[\w-]{10,}|bearer\s+\S+|https?:\/\/[^\s/]+@/i
export function validate(scope,lib,data){
  check(kinds.includes(lib)&&fields(data,['projectNo','projectVersion','library','revision','baseline','items','sample']),'invalid_library')
  check(data.projectNo===scope.projectNo&&data.projectVersion===scope.projectVersion&&data.library===lib,'scope_mismatch')
  check(Number.isSafeInteger(data.revision)&&data.revision>0&&clean(data.baseline,2,120)&&typeof data.sample==='boolean','invalid_baseline')
  check(Array.isArray(data.items)&&data.items.length<=200,'library_size')
  const seen=new Set()
  let bytes=0
  for(const item of data.items){
    const attached=item&&Object.hasOwn(item,'document')
    check(fields(item,['topic','level','applies','value','text','source',...(attached?['format','document']:[])])&&topicOK(item.topic),'invalid_topic')
    if(attached){
      const content=item.document
      check(['markdown','text','html-text'].includes(item.format)&&typeof content==='string'&&content.trim()&&
        !/[\x00-\x08\x0b\x0c\x0e-\x1f]|\p{Surrogate}/u.test(content),'invalid_document')
      const size=Buffer.byteLength(content)
      bytes+=size
      check(size<=500*1024&&bytes<=1024*1024,'document_size')
      check(!privateText.test(content),'private_data')
    }
    check(!seen.has(item.topic),'duplicate_topic')
    seen.add(item.topic)
    check((lib==='norms'?['must','default','reference']:['code','api','ui','test',...(attached?['doc']:[])]).includes(item.level),'wrong_library')
    check(clean(item.applies,1,80)&&clean(item.source,2,300)&&clean(item.value,1,100)&&clean(item.text,2,240),'invalid_knowledge_text')
  }
  check(JSON.stringify(data.items).length<=2*1024*1024-4096,'document_size')
  if(lib==='norms')check(data.items.filter(r=>r.level!=='reference').length<=30,'too_many_defaults')
}
export function inspect(book,full=false){
  const summary={}
  for(const lib of kinds){
    const pack=book[lib]
    summary[lib]=pack?{revision:pack.revision,baseline:pack.baseline,sample:pack.sample,count:pack.items.length,
      topics:pack.items.map(r=>r.topic)}:null
  }
  const pinned=book.norms?.items.filter(t=>t.level!=='reference').map(brief)??[]
  const differences=[]
  for(const n of pinned){
    const item=book.implementation?.items.find(t=>t.topic===n.topic)
    if(item&&(n.value!==item.value||n.applies!==item.applies))
      differences.push({topic:n.topic,expected:n.value,observed:item.value,normText:n.text,implementationText:item.text,source:item.source,action:'核对适用范围和差异，不自动裁定'})
  }
  const {documents,chunks,suggestions,duplicates}=analysis(book,pinned)
  const leads=suggestions.filter(r=>r.conflict||r.official===undefined)
  const index={documents,chunks,suggestions:full?suggestions:leads.slice(0,12),
    conflicts:suggestions.filter(r=>r.conflict).length,duplicates:full?duplicates:duplicates.length,
    pending:book.recheck?.length??0}
  return {...summary,pinned,differences,index}
}
export function evidence(book,topic){
  return kinds.flatMap(lib=>{
    const data=book[lib],row=data?.items.find(t=>t.topic===topic)
    return row?[{library:lib,revision:data.revision,baseline:data.baseline,sample:data.sample,...brief(row)}]:[]
  })
}
export function lookup(book,q){
  check(clean(q,1,120),'invalid_query')
  return {step:'knowledge',query:q,knowledge:inspect(book),hits:Object.fromEntries(kinds.map(lib=>[lib,rank(book[lib]?.items??[],q,brief)]))}
}
export function publish(s,lib,data){
  check(s.book,'book_required')
  validate(s.scope,lib,data)
  const book=s.book,old=book[lib]
  const peer=book[lib==='norms'?'implementation':'norms']
  check(!peer||!peer.items.length||!data.items.length||peer.sample===data.sample,'mixed_sample')
  if(old&&hash(old)===hash(data))return {step:'unchanged',knowledge:inspect(book)}
  check(data.revision===(old?.revision??0)+1,'stale_library')
  const changed=new Set()
  for(const item of [...(old?.items??[]),...data.items]){
    if(old?.sample!==data.sample||hash(old?.items.find(t=>t.topic===item.topic)??null)!==hash(data.items.find(t=>t.topic===item.topic)??null))
      changed.add(item.topic)
  }
  book[lib]=data
  if(lib==='implementation'&&book.recheck)book.recheck=book.recheck.filter(r=>!data.items.some(i=>i.topic===r.topic))
  const touched=[]
  for(const row of [...book.sections,...(book.boards??[])]){
    const stale=[...(row.decisions??[]),...(row.consults??[]).filter(q=>q.state==='fact')].filter(d=>changed.has(d.topic))
    if(!stale.some(d=>d.state==='fact'||d.status!=='check'))continue
    for(const d of stale){if(d.state==='fact')d.state='check';else d.status='check'}
    if(row.assignments)reopen(row)
    touched.push({id:row.id,revision:row.revision,topics:stale.map(d=>d.topic)})
  }
  book.sequence++
  book.journal.push({op:'knowledge',id:lib,revision:data.revision,role:'admin',time:new Date().toISOString(),
    record:{baseline:data.baseline,sample:data.sample,changed:[...changed],touched}})
  return {step:'published',touched,knowledge:inspect(book)}
}
export function reopen(row){
  row.revision++
  row.notes=[]
  delete row.confirmed
}
