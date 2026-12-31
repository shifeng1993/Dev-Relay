import {validateCatalog} from '../../tools/knowledge-files.mjs'
import {check,hash} from './common.mjs'
import {state,origins,trackKey,validHead} from './git-context.mjs'
import {schema} from './interfaces.mjs'
import {routes,gitSource} from './routing.mjs'

export const keyOf=(scope,r)=>hash([scope,r.repository,r.branch,...(r.products?[r.products]:[])]).slice(0,24)
const ref=r=>trackKey(r.repository,r.branch)
const signature=(m,p)=>m+' '+p.replace(/:\w+|\{\w+\}/g,':')
const label=r=>r.alias||r.repository.split('/').at(-1)
const list=(v,max)=>{check(Array.isArray(v)&&v.length<=max,'invalid_inventory');return v}
const name=v=>{check(typeof v==='string'&&/^[a-zA-Z][\w.-]{0,79}$/.test(v),'invalid_inventory');return v}
function path(v){
 check(typeof v==='string'&&v.length<=200&&/^\/(?:[\w-]+|:\w+|\{\w+\})(?:\/(?:[\w-]+|:\w+|\{\w+\}))*$/.test(v),'invalid_inventory')
 return v
}
function endpoint(row,server){
 check(row&&['GET','POST','PUT','PATCH','DELETE'].includes(row.method),'invalid_inventory')
 return {method:row.method,path:path(row.path),...(server?{request:schema(row.request??{}),response:schema(row.response??{})}:row.target?{target:name(row.target)}:{})}
}
export function recordInventory(s,source,info,[,repo,branch,commit,raw]){
 check(info.enabled,'capture_denied')
 check(source===gitSource(repo,branch),'unmapped_source')
 const mapped=info.sources.find(r=>r.repository===repo&&r.branch===branch)
 check(mapped,'unmapped_source')
 check(validHead(commit)&&mapped.head===commit&&!mapped.gap&&!mapped.deleted&&!mapped.mixed,'stale_head')
 check(typeof raw==='string'&&raw.length<=350000,'invalid_inventory')
 let data
 try{data=JSON.parse(raw)}catch{throw Error('invalid_inventory')}
 check(data&&Object.keys(data).filter(k=>k!=='knowledge').sort().join(',')==='calls,names,provides,routes','invalid_inventory')
 const catalog=validateCatalog(data.knowledge===undefined?[]:data.knowledge)
 const facts={names:list(data.names,32).map(name),
  routes:list(data.routes,256).map(r=>{
   check(r&&Number.isInteger(r.strip)&&r.strip>=0&&r.strip<=15,'invalid_inventory')
   return {prefix:path(r.prefix),target:name(r.target),strip:r.strip}
  }),
  calls:list(data.calls,2000).map(c=>endpoint(c,false)),
  provides:list(data.provides,2000).map(c=>endpoint(c,true))}
 const id=ref(mapped),old=s.inventory?.[id]
 const digest=hash(facts)
 // Documentation changes must never change a service contract or deployment stamp.
 if(old?.commit===commit&&old.digest===digest&&hash(old.catalog??[])===hash(catalog))return {step:'unchanged',digest,knowledge:catalog.length}
 ;(s.inventory??={})[id]={commit,digest,facts,catalog}
 return {step:'indexed',digest,knowledge:catalog.length,calls:facts.calls.length,provides:facts.provides.length,routes:facts.routes.length}
}
export function components(db,s){
 const refs=origins(s.book)
 return routes(db,s.scope.projectNo).filter(r=>r.projectVersion===s.scope.projectVersion).map(r=>{
  const {head,deleted,mixed}=state(s.book,r.repository,r.branch,refs)
  const id=ref(r),gap=s.book.gitTracks?.[id]?.gap,entry=s.inventory?.[id]
  const commit=validHead(head)&&!deleted&&!mixed&&!gap?head:null
  const current=commit&&entry?.commit===commit
  return {...r,key:keyOf(s.scope,r),commit,availability:deleted?'deleted':mixed||gap?'reconcile':commit?'ready':'unknown',
   ...(current?{facts:entry.facts,digest:entry.digest,catalog:entry.catalog}:entry?{stale:true}:{})}
 })
}
export const products=all=>[...new Set(all.flatMap(r=>r.products??[]))].sort()
export const forProduct=(all,product)=>all.filter(r=>!r.products?.length||r.products.includes(product))
const contractList=facts=>Object.fromEntries((facts?.provides??[]).map(e=>[signature(e.method,e.path),hash(e)]))
function diff(before,next){
 if(!before||!next)return []
 return [...new Set([...Object.keys(before),...Object.keys(next)])].filter(k=>before[k]!==next[k])
  .map(k=>({endpoint:k,change:!before[k]?'added':!next[k]?'removed':'changed'}))
}
// A release records only this product. Observing a new branch head never alters a release.
export function baseline(s,all,product){
 const pin=s.baselines?.[hash(product)]
 const selected=forProduct(all,product)
 const rows=selected.map(r=>{
  const prev=pin?.rows.find(p=>p.repository===r.repository)
  const status=selected.filter(n=>n.repository===r.repository).length>1?'ambiguous':
   !r.commit?r.availability:!prev?'new':prev.commit===r.commit&&prev.branch===r.branch?'reuse':'update'
  return {repository:r.repository,alias:label(r),branch:r.branch,key:r.key,latest:r.commit,
   previous:prev?.commit,previousBranch:prev?.branch,status,indexed:!!r.facts,
   changes:diff(prev?.contracts,r.facts&&contractList(r.facts))}
 })
 const removed=pin?.rows.filter(r=>!selected.some(t=>t.repository===r.repository)).map(({repository,branch,commit})=>({repository,branch,commit}))??[]
 const ready=!!rows.length&&rows.every(r=>['new','reuse','update'].includes(r.status))
 return {product,rows,removed,at:pin?.at,from:pin?.version,ready,
  stamp:hash([s.scope,product,rows,removed,selected.map(r=>r.digest),pin?.at])}
}
export function baselines(s,all){
 const names=products(all)
 return (names.length?names:['']).map(n=>baseline(s,all,n))
}
export function pin(s,all,product,stamp){
 const current=baselines(s,all).find(v=>v.product===product)
 check(current?.ready&&current.stamp===stamp,'stale_baseline')
 const rows=forProduct(all,product).map(({repository,branch,commit,facts})=>({
  repository,branch,commit,...(facts?{contracts:contractList(facts)}:{})}))
 ;(s.baselines??={})[hash(product)]={product,rows,version:s.scope.projectVersion,at:new Date().toISOString()}
 return {step:'recorded',components:rows.length}
}
export function connections(all){
 const endpoints=new Map(),links=[],unresolved=[],gateways=[]
 for(const r of all){
  for(const e of r.facts?.provides??[]){
   const k=signature(e.method,e.path)
   if(!endpoints.has(k))endpoints.set(k,[])
   endpoints.get(k).push({r,e})
  }
  for(const g of r.facts?.routes??[])gateways.push({...g,via:r.key})
 }
 for(const from of all)for(const c of from.facts?.calls??[]){
  const matches=c.target?[]:gateways.filter(g=>c.path===g.prefix||c.path.startsWith(g.prefix+'/'))
  const longest=Math.max(...matches.map(g=>g.prefix.length))
  const options=matches.length?matches.filter(g=>g.prefix.length===longest):[{target:c.target,strip:0}]
  const hits=[]
  for(const g of options){
   const inner='/'+c.path.split('/').slice(g.strip+1).join('/')
   for(const {r,e} of endpoints.get(signature(c.method,inner))??[]){
    if(g.target&&![...(r.facts.names??[]),label(r),r.repository.split('/').at(-1)].some(n=>n.toLowerCase()===g.target.toLowerCase()))continue
    if(from.key!==r.key)hits.push({from:from.key,via:g.via,to:r.key,method:c.method,path:c.path,contract:e})
   }
  }
  if(hits.length===1&&options.length===1)links.push(hits[0])
  else unresolved.push({from:from.key,method:c.method,path:c.path,reason:hits.length||options.length>1?'ambiguous':'unknown'})
 }
 return {links,unresolved}
}
export function overview(s,all){
 return baselines(s,all).map(b=>{
  const selected=forProduct(all,b.product)
  return {...b,...connections(selected),services:selected.filter(r=>r.facts).map(r=>({key:r.key,...r.facts}))}
 })
}
