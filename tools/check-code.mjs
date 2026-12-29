import assert from 'node:assert/strict'
import {trial} from './local-trial.mjs'
import {prepare} from './peer-project.mjs'
import {execFileSync,spawn} from 'node:child_process'
import {join} from 'node:path'
import {readFileSync,writeFileSync,mkdirSync,unlinkSync,readdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
await trial(async env=>{
 const {repos,keys,home,base,mcp,call,restart}=env
 const {id,job}=await prepare(env)
 const key=(await job('front')).key
 const cwd=join(home,'sample repo'),agent=join(base,'tools/patrol-agent.mjs')
 mkdirSync(cwd)
 const local=join(home,'local')
 const procEnv={PATROL_STATE_DIR:local,PATH:process.env.PATH,HOME:home,USERPROFILE:home,PATROL_MCP_URL:mcp,PATROL_MCP_KEY:keys.front,GIT_CONFIG_GLOBAL:join(home,'none'),GIT_CONFIG_NOSYSTEM:'1'}
 const git=(...args)=>execFileSync('git',args,{cwd,env:procEnv,encoding:'utf8'})
 git('init','-q','-b','main')
 git('remote','add','origin','https://'+repos.front+'.git')
 const file=join(cwd,'work.mjs')
 const start='export const value = 0\n'
 const other=join(cwd,'second.mjs')
 writeFileSync(file,start)
 writeFileSync(other,start)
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
  const {contextId}=await first.send('next',{repository:repos.front,branch:'main',asRole:'front',focus:id})
  const addr={id,key,asRole:'front',contextId}
  const begin={...addr,repository:repos.front,branch:'main',requestId:randomUUID()}
  const {ticket}=await first.send('build_take',begin)
  const edit=(file,before,after)=>({file,before,after})
  const edits=[edit('work.mjs','value = 0','value = 1'),edit('work.mjs','value = 1','value = 2'),edit('second.mjs','value = 0','value = 3')]
  const plan=(items=edits)=>first.send('code_plan',{key,edits:items})
  const mode=action=>execFileSync(process.execPath,[agent,action],{cwd,env:procEnv,encoding:'utf8'}).trim()
  await assert.rejects(plan(),/code_disabled/)
  mode('allow-code')
  for(const p of ['../work.mjs','.git/config','./work.mjs','missing.mjs','C:/outside.js','file.env']){
   await assert.rejects(plan([edit(p,'1','2')]),/code_path/)
  }
  await assert.rejects(plan([edit('work.mjs','absent','x')]),/code_anchor/)
  assert.equal((await plan()).next,1)
  await assert.rejects(first.send('code_step',{step:2}),/code_order/)
  assert.equal((await first.send('code_step',{step:1})).next,2)
  assert.equal((await first.send('code_step',{step:1})).next,2)
  assert.equal(readFileSync(file,'utf8'),start.replace('0','1'))
  await first.stop()
  assert.equal(startup(),'code_pending')
  console.log('PASS · 工作区显式启用、路径和锚点、单步顺序、重试不重复写')
  await restart()
  const trees=join(local,'worktrees')
  const journal=join(trees,readdirSync(trees)[0],'code.json')
  const raw=readFileSync(journal,'utf8')
  assert(!raw.includes(ticket)&&!raw.includes(keys.front))
  const before=JSON.parse(raw)
  before.plan.steps[1].after='unexpected'
  writeFileSync(journal,JSON.stringify(before))
  assert.equal(startup(),'code_invalid')
  writeFileSync(journal,raw)
  const saved=readFileSync(file,'utf8')
  for(const [path,input] of [[file,start],[file,'human edit'],[other,'human edit']]){
   const old=readFileSync(path)
   writeFileSync(path,input)
   assert.equal(startup(),'code_conflict')
   assert.equal(readFileSync(path,'utf8'),input)
   writeFileSync(path,old)
  }
  git('add','work.mjs')
  assert.equal(startup(),'dirty_workspace')
  git('restore','--staged','work.mjs')
  const stray=join(cwd,'notes.txt')
  writeFileSync(stray,'unrelated')
  assert.equal(startup(),'dirty_workspace')
  unlinkSync(stray)
  mode('deny-code')
  assert.equal(startup(),'code_disabled')
  mode('allow-code')
  console.log('PASS · 人工编辑、手动还原、暂存、未跟踪、关闭授权全部停下')
  // Emulate a crash between publishing file one and persisting its cursor.
  writeFileSync(journal,JSON.stringify({...JSON.parse(raw),done:0,intent:true}))
  assert.equal(startup(),'code_pending')
  const second=session(true)
  await assert.rejects(second.send('code_continue'),/code_claim/)
  const found=await second.send('recover')
  assert.equal(found.step,'recover')
  const resumed=await second.send('build_take',found.args)
  assert.equal(resumed.code.next,2)
  await assert.rejects(second.send('code_plan',{key,edits}),/resume_only/)
  await assert.rejects(second.send('code_continue',{edits}),/code_arguments/)
  writeFileSync(other,'manual change after recovery')
  await assert.rejects(second.send('code_continue'),/code_conflict/)
  assert.equal(readFileSync(file,'utf8'),saved)
  assert.equal(readFileSync(other,'utf8'),'manual change after recovery')
  writeFileSync(other,start)
  if(process.argv.includes('--revoke')){
   const change=join(home,'change.json')
   writeFileSync(change,JSON.stringify({product:['001'],back:['004'],front:['003'],ui:['003'],devtest:['005']}))
   env.cli('replace-team','ALERT',change)
   await assert.rejects(second.send('code_continue'),/code_authorization|hub_unavailable/)
   assert.equal(readFileSync(file,'utf8'),saved)
   assert.equal(readFileSync(other,'utf8'),start)
   await second.stop()
   console.log('PASS · 接回任务之后、实际写入之前撤权，保持两个文件原样')
   return
  }
  const done=await second.send('code_continue')
  assert.equal(done.step,'review')
  assert.equal((await second.send('code_continue')).step,'review')
  await second.stop()
  assert.equal(startup(),'review')
  assert(!readFileSync(journal,'utf8').includes('value = 2'),'review state must not retain edit text')
  assert.equal(readFileSync(file,'utf8'),start.replace('0','2'))
  assert.equal(readFileSync(other,'utf8'),start.replace('0','3'))
  assert.equal(git('diff','--cached','--name-only'),'')
  assert.equal((await job('front')).status,'busy')
  assert.equal((await job('front')).attempt,1)
  const doc=JSON.stringify(await call('product','document'))
  assert(!doc.includes('value = 1')&&!doc.includes('work.mjs'))
  console.log('PASS · Hub 和端侧重开，继续同文件与跨文件修改，人工插入改动时停下，无自动提交或业务回填')
 }finally{for(const p of children)p.kill()}
})
