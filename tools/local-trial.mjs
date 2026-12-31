// Isolated loopback Hub with synthetic identities. No installed Hub or directory login.
import {execFileSync} from 'node:child_process'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
export async function trial(run,{dualRole=false,secondFront=false,requirement={},ciHooks,channels,tempRoot=tmpdir()}={}){
 const base=fileURLToPath(new URL('..',import.meta.url))
 const home=mkdtempSync(join(tempRoot,'patrol-agents-'))
 process.env.PATROL21_HOME=home
 const {root,hash}=await import('../pilot/live/common.mjs')
 const {accounts}=await import('../pilot/live/accounts.mjs')
 const {keyAction}=await import('../pilot/live/remote.mjs')
 const env={PATH:process.env.PATH,HOME:home,PATROL21_HOME:home,NODE_NO_WARNINGS:'1'}
 if(channels){
   env.PATROL_CHANNELS=join(home,'channels.json')
   writeFileSync(env.PATROL_CHANNELS,JSON.stringify(channels))
 }
 if(ciHooks){
   env.PATROL_CI_HOOKS=join(home,'ci.json')
   writeFileSync(env.PATROL_CI_HOOKS,JSON.stringify(ciHooks))
 }
 const cli=(...args)=>JSON.parse(execFileSync(process.execPath,[join(base,'run.mjs'),...args],{cwd:home,encoding:'utf8',env}))
 const probe=createServer()
 probe.listen(0,'127.0.0.1')
 await once(probe,'listening')
 const port=probe.address().port
 await new Promise(done=>probe.close(done))
 const waitFor=async ready=>{
  for(let i=0;i<100;i++){
   try{
    const response=await fetch('http://127.0.0.1:'+port+'/healthz',{headers:{connection:'close'},signal:AbortSignal.timeout(500)})
    if(ready&&response.ok&&(await response.json()).status==='Hub READY')return
    await response.body?.cancel()
   }catch(e){if(!ready&&e.cause?.code==='ECONNREFUSED')return}
   await delay(50)
  }
  throw Error(ready?'trial_start_timeout':'trial_stop_timeout')
 }
 const stop=async()=>{cli('down');await waitFor(false)}
 try{
  const {url}=cli('init','127.0.0.1',String(port))
  cli('directory',join(base,'directory.example.json'))
  cli('up');await waitFor(true)
  const projectNo='ALERT',projectVersion='R1'
  cli('book',projectNo,projectVersion,'巡检告警演练')
  const ids={product:'001',front:'002',back:'004',ui:'003',devtest:'005'}
  const save=(name,data)=>{const path=join(home,name);writeFileSync(path,JSON.stringify(data));return path}
  const roster=Object.fromEntries(Object.entries(ids).map(([role,id])=>[role,[id]]))
  if(secondFront)roster.front.push(ids.ui)
  if(dualRole)roster.back.push(ids.front)
  cli('team',projectNo,save('team.json',roster))
  const repos={front:'git.example/alert/web',back:'git.example/alert/service'}
  cli('routes',projectNo,save('routes.json',Object.entries(repos).map(([role,repository])=>({repository,projectVersion,branch:'main',alias:role==='front'?'告警前端':'告警后端'}))))
  const keys=accounts(root,db=>Object.fromEntries(Object.entries(ids).map(([role,id])=>[role,keyAction(db,'key_issue',id).key])))
  const mcp=url+'/mcp'
  const ctx={}
  const call=async(role,op,args={})=>{
   const hints=repos[role]?{repository:repos[role],branch:'main'}:{projectNo,projectVersion}
   const input={asRole:role,...(['next','today'].includes(op)?hints:{contextId:ctx[role]}),...args}
   const res=await fetch(mcp,{method:'POST',headers:{connection:'close',authorization:'Bearer '+keys[role],'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'patrol_'+op,arguments:input}})})
   const msg=await res.json()
   if(!msg.result||msg.result.isError)throw Error(op+' '+(msg.error?.message??msg.result?.content[0].text??res.status))
   const data=JSON.parse(msg.result.content[0].text)
   if(op==='next'){assert(data.contextId);ctx[role]=data.contextId}
   return data
  }
  for(const r of Object.keys(ids))await call(r,'next')
  await call('product','compose',{id:'REQ-1',stamp:'new',product:'告警中心',title:'处理人筛选',method:'fallback',goal:'快速查看我负责和无人接单的告警',boundary:'列表和筛选全部导出使用同一条件，勾选只按编号',acceptance:'未接单只包含处理人为空的记录，我负责的只返回本人，清空恢复全部',...requirement})
  const {transact}=await import('../pilot/live/core.mjs')
  const {designAction}=await import('../pilot/live/designs.mjs')
  const scope={projectNo,projectVersion}
  const putDesign=data=>transact(join(root,'projects',hash(scope)),scope,(db,s)=>
    designAction(db,s,ids.ui,true,{action:'put',requirement:'REQ-1',name:'告警中心.png',revision:0,data}))
  const expire=key=>transact(join(root,'projects',hash(scope)),scope,(_db,s)=>{
   const job=Object.values(s.delivery).flatMap(p=>p.jobs).find(j=>j.key===key)
   job.claim.until=Date.now()-1
  })
  await run({expire,call,cli,base,home,mcp,keys,repos,ids,putDesign,restart:async()=>{await stop();cli('up');await waitFor(true)}})
 }finally{
  try{await stop()}finally{rmSync(home,{recursive:true,force:true})}
 }
}
