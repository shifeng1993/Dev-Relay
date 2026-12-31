import assert from 'node:assert/strict'
import {trial} from './local-trial.mjs'
import {prepare} from './peer-project.mjs'
import {execFileSync,spawn} from 'node:child_process'
import {join} from 'node:path'
import {readFileSync,writeFileSync,mkdirSync,unlinkSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
await trial(async env=>{
 const {repos,keys,home,base,mcp,call,restart}=env
 const {id,job}=await prepare(env)
 const key=(await job('front')).key
 const cwd=join(home,'sample repo'),agent=join(base,'tools/patrol-agent.mjs')
 mkdirSync(cwd)
 const procEnv={PATH:process.env.PATH,HOME:home,USERPROFILE:home,PATROL_MCP_URL:mcp,PATROL_MCP_KEY:keys.front,GIT_CONFIG_GLOBAL:join(home,'none'),GIT_CONFIG_NOSYSTEM:'1'}
 const git=(...args)=>execFileSync('git',args,{cwd,env:procEnv,encoding:'utf8'})
 git('init','-q','-b','main')
 git('remote','add','origin','https://'+repos.front+'.git')
 const file=join(cwd,'work.txt')
 writeFileSync(file,'tracked')
 writeFileSync(join(cwd,'CLAUDE.md'),'所有列表使用分页封装')
 git('add','.')
 git('-c','user.name=Fixture','-c','user.email=dev@example.invalid','commit','-qm','fixture')
 const children=new Set()
 const startup=()=>execFileSync(process.execPath,[agent,'status'],{cwd,env:procEnv,encoding:'utf8'}).trim()
 function session(restricted=false){
  const p=spawn(process.execPath,[agent,'stdio'],{cwd,env:restricted?{...procEnv,PATROL_RECOVER_ONLY:'1'}:procEnv,stdio:['pipe','pipe','inherit']})
  children.add(p)
  const lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
  let n=0
  async function send(name,args={}){
   p.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++n,method:'tools/call',params:{name:'patrol_'+name,arguments:args}})+'\n')
   const line=(await lines.next()).value
   assert(line,'adapter stopped')
   assert(!line.includes(keys.front)&&!line.includes(cwd))
   const {result,error}=JSON.parse(line)
   if(error||result?.isError)throw Error(error?.message??result?.content[0].text)
   return JSON.parse(result.content[0].text)
  }
  return {send,stop:async()=>{p.stdin.end();await once(p,'exit');children.delete(p)}}
 }
 try{
  assert.equal(startup(),'idle')
  const first=session()
  const today=await first.send('today')
  assert.equal(today.action.tool,'patrol_build_take')
  assert.equal((await first.send('today',{since:today.snapshot})).status,'unchanged')
  assert.equal(today.action.args.repository,repos.front)
  await assert.rejects(first.send('today',{repository:repos.back,branch:'main'}),/workspace_mismatch/)
  const {contextId}=await first.send('next',{repository:repos.front,branch:'main',asRole:'front',focus:id})
  const addr={id,key,asRole:'front',contextId}
  const begin={...addr,repository:repos.front,branch:'main',requestId:randomUUID()}
  await assert.rejects(first.send('build_take',{...begin,key:'invalid'}))
  assert.equal(startup(),'idle')
  const {ticket,localKnowledge}=await first.send('build_take',begin)
  assert.equal(localKnowledge.items[0].text,'所有列表使用分页封装')
  const other=session()
  await assert.rejects(other.send('recover'),/workspace_busy/)
  await other.stop()
  const pending=await first.send('peer_ask',{...addr,ticket,target:'auto',topic:'technical.assignee',question:'未接单筛选该传什么值？'})
  await first.stop()
  assert.equal(startup(),'pending')
  await restart()
  await call('back','peer_reply',{id,number:pending.number,result:'fact',answer:'未接单用 unassigned',source:'alerts.mjs#filter'})
  git('switch','-q','-c','other')
  assert.equal(startup(),'branch_changed')
  const wrong=session()
  await assert.rejects(wrong.send('recover'),/branch_changed/)
  await wrong.stop()
  git('switch','-q','main')
  assert.equal(startup(),'pending')
  const second=session(true)
  await assert.rejects(second.send('build_take',begin),/resume_only/)
  writeFileSync(file,'private changes')
  assert.equal(startup(),'dirty_workspace')
  await assert.rejects(second.send('recover'),/dirty_workspace/)
  assert.equal(readFileSync(file,'utf8'),'private changes')
  writeFileSync(file,'tracked')
  const data=await second.send('recover')
  assert.equal(data.step,'resume')
  assert.equal(data.args.key,key)
  await assert.rejects(second.send('build_take',{...data.args,key:'other'}),/resume_only/)
  await assert.rejects(second.send('build_update',{...addr,action:'release'}),/resume_only/)
  writeFileSync(join(cwd,'pending'),'untracked')
  await assert.rejects(second.send('build_take',data.args),/dirty_workspace/)
  unlinkSync(join(cwd,'pending'))
  const done=await second.send('build_take',data.args)
  assert.equal(done.localKnowledge,undefined)
  assert.equal(done.resume.answer,'未接单用 unassigned')
  await second.stop()
  console.log('PASS · 真实 Git 和 stdio 进程，跨重启补收、同目录互斥、切分支、未跟踪及中途修改保护')
  const third=session()
  const active=await third.send('recover')
  assert.equal(active.step,'recover')
  const res=await third.send('build_take',active.args)
  assert.equal(res.localKnowledge.items[0].file,'CLAUDE.md')
  assert.notEqual(done.ticket,res.ticket)
  await third.send('build_update',{...addr,ticket:res.ticket,action:'release',commit:'-',summary:'-',source:'-'})
  await third.stop()
  assert.equal(startup(),'idle')
  console.log('PASS · 无原会话参数、无手工票据，原任务安全重领，释放后启动静默')
 }finally{for(const p of children)p.kill()}
})
