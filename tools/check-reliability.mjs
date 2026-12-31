// Real stdio client, Git worktree and loopback Hub. Lose a response after
// the Hub committed, then verify that the same operation is not applied twice.
import assert from 'node:assert/strict'
import {execFileSync,spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdirSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {trial} from './local-trial.mjs'
import {prepare} from './peer-project.mjs'

await trial(async env=>{
 const {call,home,mcp,base,repos,keys,restart,expire}=env
 const {id,job}=await prepare(env)
 const {key}=await job('front')
 const cwd=join(home,'work')
 mkdirSync(cwd)
 const git=(...args)=>execFileSync('git',args,{cwd})
 git('init','-q','-b','main')
 git('remote','add','origin','https://'+repos.front+'.git')
 writeFileSync(join(cwd,'app.txt'),'tracked')
 git('add','.')
 git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','test')
 const sent=[],dropped=[]
 let fault
 const proxy=createServer(async(req,res)=>{
  let body=''
  for await(const chunk of req)body+=chunk
  const msg=JSON.parse(body)
  const mode=fault
  fault=null
  sent.push({body,connection:req.headers.connection})
  if(mode==='before')return req.socket.destroy()
  if(mode==='busy'){res.writeHead(503);return res.end()}
  if(mode==='denied'){res.writeHead(403);return res.end()}
  if(mode==='legacy')return res.end(JSON.stringify({jsonrpc:'2.0',id:msg.id,
   error:{code:-32602,message:'参数不匹配，允许字段为 id、key、ticket、action、commit、summary、source、contextId'}}))
  const reply=await fetch(mcp,{method:'POST',headers:{authorization:req.headers.authorization,'content-type':'application/json',connection:'close'},body})
  const text=await reply.text()
  if(mode==='lost'||mode==='partial'){
   dropped.push(JSON.parse(JSON.parse(text).result.content[0].text))
   if(mode==='lost')return req.socket.destroy()
   return res.end(text.slice(0,30))
  }
  res.writeHead(reply.status)
  res.end(text)
 })
 proxy.listen(0,'127.0.0.1')
 await once(proxy,'listening')
 const proc=spawn(process.execPath,[join(base,'tools/patrol-agent.mjs'),'stdio'],{cwd,env:{
  PATH:process.env.PATH,HOME:home,USERPROFILE:home,PATROL_STATE_DIR:join(home,'state'),PATROL_MCP_KEY:keys.front,
  PATROL_MCP_URL:'http://127.0.0.1:'+proxy.address().port+'/mcp'}})
 const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]()
 let seq=0
 async function send(name,args){
  proc.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++seq,method:'tools/call',params:{name:'patrol_'+name,arguments:args}})+'\n')
  const response=JSON.parse((await lines.next()).value)
  if(response.error||response.result?.isError)throw Error(response.error?.message??response.result.content[0].text)
  return JSON.parse(response.result.content[0].text)
 }
 try{
  const gitArgs={repository:repos.front,branch:'main',asRole:'front'}
  const {contextId}=await send('next',{...gitArgs,focus:id})
  const addr={id,key,contextId,asRole:'front'}
  fault='lost'
  const held=await send('build_take',{...addr,...gitArgs,requestId:randomUUID()})
  assert(held.recovered)
  assert.equal(held.ticket,dropped[0].ticket)
  assert.equal(sent.at(-1).body,sent.at(-2).body)
  assert.equal(sent.at(-2).connection,'close')
  const update=(action,fields={})=>send('build_update',{...addr,ticket:held.ticket,action,...fields})
  fault='before'
  assert.equal((await update('renew')).step,'renewed')
  fault='busy'
  assert.equal((await update('renew')).step,'renewed')
  fault='denied'
  const before=sent.length
  await assert.rejects(update('renew'),/hub_unauthorized/)
  assert.equal(sent.length,before+1)
  fault='legacy'
  assert.equal((await update('renew')).step,'renewed')
  assert(!JSON.parse(sent.at(-1).body).params.arguments.requestId)
  fault='partial'
  const saved=await update('checkpoint',{summary:'完成列表入口检查，准备核实筛选条件'})
  assert.equal(saved.step,'saved')
  assert.deepEqual(saved,dropped[1])
  assert.equal(sent.at(-1).body,sent.at(-2).body)
  assert.match(JSON.parse(sent.at(-1).body).params.arguments.requestId,/^[a-z0-9-]{36}$/)
  fault='lost'
  const released=await update('release')
  assert.equal(released.step,'released')
  assert.deepEqual(released,dropped[2])
  console.log('PASS · 丢失领取回执、送达前断线、进度回执截断及释放回执丢失')
 }finally{
  proc.stdin.end()
  await once(proc,'exit')
  proxy.close()
  proxy.closeAllConnections()
 }
 const claim=await call('front','build_take',{id,key,repository:repos.front,branch:'main',requestId:randomUUID()})
 const requestId=randomUUID()
 const args={id,key,action:'checkpoint',ticket:claim.ticket,summary:'核实筛选结果，等待联调',requestId}
 const store=fields=>call('front','build_update',{...args,...fields})
 const first=await store()
 await restart()
 assert.deepEqual(await store(),first)
 await assert.rejects(store({summary:'覆盖已有摘要，准备其他工作'}),/write_id_conflict/)
 await store({requestId:randomUUID(),summary:'保存新进度，继续检查列表'})
 await assert.rejects(store(),/stale_write_receipt/)
 assert.equal((await call('front','today')).focus.checkpoint,'保存新进度，继续检查列表')
 const renew={requestId:randomUUID(),action:'renew',summary:'-'}
 await store(renew)
 await expire(key)
 await assert.rejects(store(renew),/stale_write_receipt|invalid_lease/)
 console.log('PASS · 重启后原回执、同号异参拒绝、旧进度和过期租约均不可重放')
})
