// Local static analysis only. Output is structural: no source, defaults, headers or examples.
import {scanRequests} from './request-scan.mjs'
import {mkdirSync,readFileSync,renameSync,writeFileSync,rmSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {indexFiles} from './workspace.mjs'
const types={int:'integer',long:'integer',float:'number',double:'number',bool:'boolean',date:'date',localdate:'date',localdatetime:'datetime'}
const primitive=t=>types[t.toLowerCase()]||(['string','boolean','integer','number','object','array'].includes(t.toLowerCase())?t.toLowerCase():'object')
const cleanPath=p=>('/'+p).replace(/\/+/g,'/').replace(/\/$/,'')||'/'
const service=/^[a-zA-Z][\w.-]{0,79}$/
const field=k=>/^[a-zA-Z]\w{0,63}$/.test(k)&&!['constructor','prototype','valueOf','toString'].includes(k)
const pathOK=p=>/^\/(?:[a-zA-Z0-9_-]+|:\w+|\{\w+\})(?:\/(?:[a-zA-Z0-9_-]+|:\w+|\{\w+\}))*$/.test(p)&&p.length<=200
const methods=['GET','POST','PUT','PATCH','DELETE']
function openapi(doc,provide){
 const ref=o=>o?.$ref?.startsWith?.('#/')?o.$ref.slice(2).split('/').reduce((a,k)=>a?.[k],doc):o
 const fields=s=>{
  s=ref(s)
  return Object.fromEntries(Object.entries(s?.properties??{}).filter(([k])=>field(k)).map(([k,v])=>[k,primitive(String(v?.type))+(Array.isArray(s.required)&&s.required.includes(k)?'':'?')]))
 }
 for(const [path,item] of Object.entries(doc.paths??{}))for(const method of methods){
  const op=item?.[method.toLowerCase()]
  if(!op)continue
  const json=body=>ref(body)?.content?.['application/json']?.schema
  const params=[item.parameters,op.parameters].filter(Array.isArray).flat().map(ref)
  const request=fields(json(op.requestBody)||params.find(p=>p?.in==='body')?.schema)
  for(const p of params)if(['query','path'].includes(p?.in)&&field(p.name))request[p.name]=primitive(String(p.schema?.type??p.type))+(p.required?'':'?')
  const reply=op.responses?.['200']??op.responses?.['201']
  provide(method,path,request,fields(json(reply)??reply?.schema))
 }
}
const sourceFile=file=>/\.(?:java|go|[cm]?[jt]sx?|vue|ya?ml|json|properties)$/i.test(file)&&
 !/(^|\/)(?:test[s]?|__tests__|fixtures|vendor|mocks?)\/|(?:_test\.go|Test\.java|lock\.json)$|\.(test|spec)\./i.test(file)
function collect(){
 const names=new Set(),routes=new Map(),calls=new Map(),provides=new Map()
 const add=name=>{if(name&&service.test(name))names.add(name)}
 function route(prefix,to,strip=0){
  if(typeof prefix!=='string'||typeof to!=='string')return
  const target=to.replace(/^lb:\/\//i,'')
  prefix=prefix.replace(/^Path=/i,'').replace(/\/\*\*$/,'')
  if(!service.test(target)||!pathOK(prefix)||!Number.isInteger(strip)||strip<0||strip>15)return
  const row={prefix,target,strip}
  routes.set(JSON.stringify(row),row)
 }
 function endpoint(store,method,path,extra){
  method=method.toUpperCase()
  path=cleanPath(path)
  if(!methods.includes(method)||!pathOK(path))return
  const key=JSON.stringify([method,path,extra.target])
  const old=store.get(key)
  if(old?.request)extra={request:{...old.request,...extra.request},response:{...old.response,...extra.response}}
  store.set(key,{method,path,...extra})
 }
 const provide=(m,p,request={},response={})=>endpoint(provides,m,p,{request,response})
 const call=(m,p,target)=>endpoint(calls,m,p,target?{target}:{})
 function merge(facts){
  for(const n of facts.names)add(n)
  for(const r of facts.routes)route(r.prefix,r.target,r.strip)
  for(const c of facts.calls)call(c.method,c.path,c.target)
  for(const p of facts.provides)provide(p.method,p.path,p.request,p.response)
 }
 function parse(file,bytes,diagnostics){
  if(!sourceFile(file)||bytes.length>2097152)return
  const text=bytes.toString('utf8').replace(/^\uFEFF/,'')
  if(/\.json$/i.test(file)){
   let obj
   try{obj=JSON.parse(text)}catch{return}
   if(obj?.openapi||obj?.swagger)openapi(obj,provide)
   const rows=Array.isArray(obj)?obj:obj?.routes??obj?.spring?.cloud?.gateway?.routes
   if(Array.isArray(rows))for(const r of rows){
    const prefix=r?.path??r?.prefix??r?.predicates?.find?.(p=>typeof p==='string'&&p.startsWith('Path='))
    const strip=String(r?.filters??'').match(/StripPrefix=(\d+)/i)?.[1]
    route(prefix,r?.uri??r?.serviceId,Number(strip??r?.stripPrefix??0))
   }
  }else if(/\.ya?ml$|\.properties$/.test(file)){
   const y=text.replace(/^\s*#.*$/gm,'')
   add(y.match(/^\s*spring\.application\.name\s*[:=]\s*["']?([\w.-]+)/m)?.[1]??
     y.match(/^\s*spring:\s*\n\s*application:\s*\n\s*name:\s*["']?([\w.-]+)/m)?.[1])
   for(const part of y.split(/(?=^\s*-\s*(?:id|uri):)/m)){
    const uri=part.match(/uri:\s*["']?(lb:\/\/[\w.-]+)/i)?.[1]
    if(uri)for(const m of part.matchAll(/Path=(\/[\w/-]+)(?:\*\*)?/g))route(m[1].replace(/\/$/,''),uri,Number(part.match(/StripPrefix=(\d+)/i)?.[1]??0))
   }
  }else{
   const src=text.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'')
   if(file.endsWith('.java')){
    const head=src.split(/\b(?:class|interface)\s+\w+/)[0]
    const client=head.match(/@FeignClient\s*\(([^)]*)\)/)?.[1]
    const target=client?.match(/(?:^|(?:name|value)\s*=)\s*"([\w.-]+)"/)?.[1]
    const base=head.match(/@RequestMapping\s*\(\s*(?:(?:path|value)\s*=\s*)?"([^"]*)"/)?.[1]??client?.match(/\bpath\s*=\s*"([^"]+)"/)?.[1]??''
    for(const m of src.slice(head.length).matchAll(/@(Get|Post|Put|Patch|Delete|Request)Mapping\b(?:\s*\(([^)]*)\))?([^{;]{0,1800})/g)){
     const params=m[2]??'',method=m[1]==='Request'?params.match(/RequestMethod\.(\w+)/)?.[1]:m[1]
     if(!method)continue
     const part=params.match(/"([^"]*)"/)?.[1]??''
     const path=base+'/'+part
     if(client){if(target)call(method,path,target);continue}
     const req={}
     for(const x of m[3].matchAll(/@(RequestParam|PathVariable)(?:\(([^)]*)\))?\s+(?:final\s+)?(\w+)\s+(\w+)/g)){
      const k=x[2]?.match(/(?:^|(?:name|value)\s*=)\s*"(\w+)"/)?.[1]??x[4]
      if(field(k))req[k]=primitive(x[3])+(/required\s*=\s*false|defaultValue/.test(x[2])?'?':'')
     }
     provide(method,path,req)
    }
   }else if(file.endsWith('.go')){
    for(const m of src.matchAll(/\bg\.Meta\s+\x60([^\x60]+)\x60/g)){
     const path=m[1].match(/path:"([^"]+)"/)?.[1],method=m[1].match(/method:"(\w+)"/)?.[1]
     if(path&&method)provide(method,path)
    }
    for(const m of src.matchAll(/\.(GET|POST|PUT|PATCH|DELETE)\(\s*"([^"]+)"/gi))provide(m[1],m[2])
   }else{
    try{scanRequests(file,text,call)}catch(e){
     if(!(e instanceof SyntaxError||e instanceof RangeError))throw e
     diagnostics.parseErrors=(diagnostics.parseErrors??0)+1
    }
   }
  }
 }
 const sort=map=>[...map.values()].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
 return {parse,merge,result:()=>({names:[...names].sort(),routes:sort(routes),calls:sort(calls),provides:sort(provides)})}
}
export function scanServices(files,diagnostics={}){
 const out=collect()
 for(const [file,bytes] of Object.entries(files))out.parse(file,bytes,diagnostics)
 return out.result()
}

const limit=32*1024*1024
const checksum=entries=>createHash('sha256').update(JSON.stringify(entries)).digest('hex')
function readCache(path){
 if(!path)return {}
 try{
  if(statSync(path).size>limit)return {}
  const {entries,digest}=JSON.parse(readFileSync(path,'utf8'))
  return entries&&digest===checksum(entries)?entries:{}
 }catch{return {}}
}
function saveCache(dir,path,entries,stats){
 const tmp=path+'.'+randomUUID()
 try{
  const data=JSON.stringify({entries,digest:checksum(entries)})
  if(Buffer.byteLength(data)>limit){stats.cache='over_limit';return}
  mkdirSync(dir,{recursive:true,mode:0o700})
  writeFileSync(tmp,data,{flag:'wx',mode:0o600})
  renameSync(tmp,path)
 }catch{
  stats.cache='unavailable'
  try{rmSync(tmp,{force:true})}catch{}
 }
}
// Cache only structural facts, never source, request arguments or paths to files.
// Rebuild the union from the current Git listing so removed files disappear.
export function scanGit(git,{cacheDir,stats={},target}={}){
 const path=cacheDir&&join(cacheDir,'services-v1'+(target?'-'+target.id:'')+'.json')
 const prior=readCache(path),next=Object.create(null),out=collect()
 Object.assign(stats,{parsed:0,reused:0,skipped:{}})
 for(const row of indexFiles(git,stats,sourceFile,2097152,target)){
  let facts=prior[row.key]
  if(facts&&['names','routes','calls','provides'].every(k=>Array.isArray(facts[k]))){
   stats.reused++
  }else{
   const data=row.load()
   if(data.includes(0)){stats.skipped.binary=(stats.skipped.binary??0)+1;continue}
   const info={}
   facts=scanServices({[row.file]:data},info)
   stats.parsed++
   if(info.parseErrors){stats.skipped.syntax=(stats.skipped.syntax??0)+1;continue}
  }
  next[row.key]=facts
  out.merge(facts)
 }
 if(path&&(stats.parsed||stats.reused!==Object.keys(prior).length))saveCache(cacheDir,path,next,stats)
 return out.result()
}
