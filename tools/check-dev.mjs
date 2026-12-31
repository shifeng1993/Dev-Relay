import {example} from './dev-example.mjs'
import assert from 'node:assert/strict'
import {trial} from './local-trial.mjs'
import {prepare} from './peer-project.mjs'
import {execFileSync,spawn} from 'node:child_process'
import {join} from 'node:path'
import {readFileSync,writeFileSync,mkdirSync,unlinkSync,readdirSync,cpSync,existsSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
if(process.argv.includes('--vue')&&!existsSync(process.env.RELAY_VUE_MODULES??'')){
 console.error('dependencies_missing · --vue 需要 RELAY_VUE_MODULES 指向已安装的测试依赖目录。')
 process.exit(1)
}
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
 const files=example(cwd)
 const vue=process.argv.includes('--vue')
 if(vue){
  cpSync(process.env.RELAY_VUE_MODULES,join(cwd,'node_modules'),{recursive:true,verbatimSymlinks:true})
  writeFileSync(join(cwd,'.gitignore'),'node_modules/\n')
  writeFileSync(join(cwd,'package.json'),JSON.stringify({dependencies:{vue:'^3.5.0'},scripts:{build:'vite build',test:'node --test'}}))
  writeFileSync(join(cwd,'index.html'),'<script type="module" src="/src/main.js"></script>')
  writeFileSync(join(cwd,'vite.config.mjs'),'import vue from "@vitejs/plugin-vue";export default {plugins:[vue()]}')
  writeFileSync(join(cwd,'src/App.vue'),'<template><p>Workspace</p></template>')
  writeFileSync(join(cwd,'src/main.js'),'import App from "./App.vue"; import {createApp} from "vue";createApp(App).mount("#app")')
 }
 const file=join(cwd,'src/filter.mjs')
 const other=join(cwd,'src/export.mjs')
 const test=join(cwd,'test/alerts.test.mjs')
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
  if(vue){
   const detected=await first.send('workspace')
   assert.equal(detected.targets[0].kind,'vue3')
   assert.equal(detected.targets[0].commands.length,2)
   await assert.rejects(first.send('workspace',{command:'untrusted'}),/code_arguments/)
  }
  const {contextId}=await first.send('next',{repository:repos.front,branch:'main',asRole:'front',focus:id})
  const addr={id,key,asRole:'front',contextId}
  const begin={...addr,repository:repos.front,branch:'main',requestId:randomUUID()}
  const {ticket}=await first.send('build_take',begin)
  const mode=action=>execFileSync(process.execPath,[agent,action],{cwd,env:procEnv,encoding:'utf8'}).trim()
  await assert.rejects(first.send('dev_test'),/dev_disabled/)
  mode('allow-dev')
  await assert.rejects(first.send('dev_test',{command:'ignored'}),/code_arguments/)
  await assert.rejects(first.send('code_plan',{key,edits:[]}),/dev_scope/)
  const failed=await first.send('dev_test')
  assert.equal(failed.step,'failed',JSON.stringify(failed))
  assert.equal(failed.failed,4)
  const fix={file:'src/filter.mjs',before:"if (filter === 'mine') return true",after:"if (filter === 'mine') return alert.owner === me\n  if (filter === 'unassigned') return alert.owner == null",revision:failed.revision}
  await assert.rejects(first.send('dev_fix',{...fix,file:'test/alerts.test.mjs'}),/dev_scope/)
  await assert.rejects(first.send('dev_fix',{...fix,file:'../x.mjs'}),/dev_scope/)
  const partial=await first.send('dev_fix',fix)
  assert.equal(partial.failed,2)
  assert.equal(partial.repairs,1)
  await assert.rejects(first.send('dev_fix',fix),/dev_stale/)
  await first.stop()
  console.log('PASS · 自动发现测试，真实失败，修改后复测，测试文件禁写及旧修改拒绝')
  await restart()
  assert.equal(startup(),'dev_pending')
  const second=session(true)
  const found=await second.send('recover')
  assert.equal(found.step,'recover')
  const resumed=await second.send('build_take',found.args)
  assert.equal(resumed.code.repairs,1)
  await assert.rejects(second.send('code_continue'),/dev_scope|resume_only/)
  const next=await second.send('dev_test')
  assert.equal(next.failed,2)
  const edit={file:'src/export.mjs',before:'return rows',after:'return rows.filter(row => selected?.length ? selected.includes(row.id) : matches(row,filter,me))',revision:next.revision}
  writeFileSync(other,'private edits')
  await assert.rejects(second.send('dev_fix',edit),/code_conflict/)
  assert.equal(readFileSync(other,'utf8'),'private edits')
  writeFileSync(other,files[edit.file])
  writeFileSync(test,'test changed')
  await assert.rejects(second.send('dev_fix',edit),/dirty_workspace|code_conflict/)
  writeFileSync(test,files['test/alerts.test.mjs'])
  console.log('PASS · 进程与 Hub 重启后自主测试，人工变更和测试变动拦截')
  if(process.argv.includes('--revoke')){
   const change=join(home,'change.json')
   writeFileSync(change,JSON.stringify({product:['001'],back:['004'],front:['003'],ui:['003'],devtest:['005']}))
   env.cli('replace-team','ALERT',change)
   await assert.rejects(second.send('dev_fix',edit),/code_authorization|hub_unavailable/)
   assert.equal(readFileSync(other,'utf8'),files[edit.file])
   await second.stop()
   console.log('PASS · 自测后撤权不会继续修复')
   return
  }
  if(process.argv.includes('--limit')){
   let current=next
   for(let i=0;i<3;i++)current=await second.send('dev_fix',{...edit,before:'return rows',after:' /* 尝试 */ return rows',revision:current.revision})
   assert.equal(current.step,'blocked')
   assert.equal(current.reason,'repair_limit')
   await assert.rejects(second.send('dev_fix',{...edit,revision:current.revision}),/dev_stale|repair_limit/)
   await second.stop()
   assert.equal(startup(),'blocked')
   console.log('PASS · 多次失败停止，重开后不循环修复')
   return
  }
  const passed=await second.send('dev_fix',edit)
  assert.equal(passed.step,'passed',JSON.stringify(passed))
  assert.equal(passed.passed,5)
  if(vue)assert.deepEqual(passed.stages,['test','build'])
  await second.stop()
  assert.equal(startup(),'review')
  assert.equal((await job('front')).status,'busy')
  const doc=await call('product','document')
  assert(doc.document.history.some(e=>e.op==='build_unit'&&e.detail.result==='passed'))
  assert(!JSON.stringify(doc).includes('selected.includes'))
  assert.equal(git('diff','--cached','--name-only'),'')
  console.log('PASS · 自测 5/5，脱敏回执，原任务保持待复核，无自动提交')
 }finally{for(const p of children)p.kill()}
})
