import {Worker} from 'node:worker_threads'
let worker,count=0
const jobs=new Map(),filling=new Set()
function start(){
 const w=new Worker(new URL('./semantic-worker.mjs',import.meta.url),{execArgv:[]})
 w.on('message',m=>jobs.get(m.id)?.(m))
 w.on('error',()=>console.warn('本地语义索引不可用，继续关键词检索'))
 w.on('exit',()=>{
  if(worker!==w)return
  worker=null
  for(const resolve of jobs.values())resolve({failed:true})
 })
 w.unref()
 return w
}
function run(request){
 if(jobs.size>=12)return Promise.resolve({failed:true})
 return new Promise(resolve=>{
  const id=++count
  worker??=start()
  const timeout=setTimeout(()=>jobs.get(id)?.({failed:true}),8000)
  jobs.set(id,msg=>{clearTimeout(timeout);jobs.delete(id);if(!jobs.size)worker?.unref();resolve(msg)})
  worker.ref();worker.postMessage({id,request})
 })
}
export async function semantic({projectNo,projectVersion,query,knowledge,hits}){
 if(process.env.PATROL_SEMANTIC==='off'||!knowledge||!projectNo)return null
 const req={projectNo,projectVersion,query,knowledge:{norms:knowledge.norms,implementation:knowledge.implementation},priority:Object.values(hits).flat().map(r=>r.topic)}
 const reply=await run(req)
 if(reply.failed)return {fallback:true}
 const key=projectNo+'/'+projectVersion
 if(reply.missing&&!filling.has(key)){
  filling.add(key)
  const more=async()=>{
   if((await run(req)).missing)setTimeout(more,200).unref()
   else filling.delete(key)
  }
  setTimeout(more,200).unref()
 }
 return reply.hits
}
