// Called within the existing workspace transaction. Persist resource fingerprints,
// never a checkout path, uncommitted content, or another member's ticket.
import {hash,check} from './common.mjs'
const fileKey=file=>{
 if(typeof file==='string'&&/^sha256:[a-f0-9]{64}$/.test(file))return file.slice(7)
 check(typeof file==='string'&&file.length<=400&&!/[\x00-\x1f:\\]/.test(file)&&
  file.split('/').every(s=>s&&s!=='.'&&s!=='..'&&!/[. ]$/.test(s)&&s.toLowerCase()!=='.git'),'invalid_scope_files')
 return hash(file.normalize('NFC').toLowerCase())
}
export function fileKeys(raw){
 let files
 try{files=JSON.parse(raw)}catch{throw Error('invalid_scope_files')}
 check(typeof raw==='string'&&raw.length<=32768&&Array.isArray(files)&&files.length>0&&files.length<=128,'invalid_scope_files')
 return [...new Set(files.map(fileKey))]
}
export const contractKeys=items=>items.map(({method,path})=>hash([method,path.replace(/:[A-Za-z]\w*|\{[A-Za-z]\w*\}/g,':')]))
export function blockers(owners,t,keys){
 if(!keys?.length)return []
 const proposed=new Set(keys)
 const blocked=[]
 for(const {id,job} of owners()){
  if(job===t||job.route!==t.route||(job.kind==='contract')!==(t.kind==='contract'))continue
  const {resources,published,until}=job.claim
  if(!resources?.some(resource=>proposed.has(resource)))continue
  if(published && published<=(t.claim.started??0))continue
  blocked.push({id,key:job.key,kind:t.kind==='contract'?'interface':'file',
   reason:published?'published':'in_use',...(published?{}:{until})})
 }
 return blocked
}
export function reserve(owners,t,keys,preview=false){
 const resources=[...new Set([...(t.kind==='contract'?[]:t.claim.resources??[]),...keys])]
 check(resources.length<=128,'invalid_scope_files')
 const conflicts=blockers(owners,t,resources)
 if(conflicts.length){
  check(preview,'work_conflict')
  t.claim.pending=resources
  return {step:'conflict',blockers:conflicts,
   guide:'保留本地改动，先做无关工作。占用解除后重试。若已交付，先核对新版本和差异，释放并重新领取。禁止覆盖或强推。'}
 }
 delete t.claim.pending
 t.claim.resources=resources
 return {step:'reserved',count:resources.length,until:t.claim.until=Date.now()+300000}
}
