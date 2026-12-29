import {randomUUID} from 'node:crypto'
export async function prepare({call,repos},id='REQ-1',summary='列表支持按处理人状态筛选，具体取值待核实',paired=false){
 const focus=role=>call(role,'next',{focus:id})
 const plan=async()=> (await call('product','delivery')).plans.find(t=>t.id===id)
 await call('product','approve',{id,stamp:(await focus('product')).stamp})
 const draft=await plan()
 await call('product','schedule',{id,stamp:draft.stamp,...draft.candidates})
 const job=async kind=>(await plan()).jobs.find(j=>j.kind===kind)
 const take=async kind=>{
  const {key,role}=await job(kind)
  const args={id,key,repository:repos[role],branch:'main',requestId:randomUUID()}
  return {args,...await call(role,'build_take',args)}
 }
 if(paired==='agent')return {focus,id,plan,job,take}
 const contract=await take('contract')
 await call('back','build_update',{id,key:contract.args.key,ticket:contract.ticket,action:'contract',commit:'-',
  summary,source:'docs/api.md',
  interfaces:JSON.stringify([{method:'GET',path:'/alerts',request:{assignee:'string?'}},...(paired?[{method:'POST',path:'/exports',request:{assignee:'string?'}}]:[])])})
 return {focus,id,plan,job,take}
}
