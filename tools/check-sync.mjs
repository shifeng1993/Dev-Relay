// Exercise actual network RPCs and persistent Hub state without touching user accounts.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {trial} from './local-trial.mjs'
import {prepare} from './peer-project.mjs'
import {join} from 'node:path'
import {writeFileSync} from 'node:fs'
await trial(async env=>{
 const {call,repos,restart}=env
 const {id,job}=await prepare(env,'REQ-1','告警列表与导出使用相同处理人条件',true)
 async function connect(role){
  const {key}=await job(role)
  const guard={repository:repos[role],branch:'main',head:'a'.repeat(40),workspace:(role==='front'?'b':'c').repeat(64),clean:true,instance:randomUUID()}
  const take=args=>call(role,'build_take',{...args,guard:JSON.stringify(guard)})
  let {ticket,syncStamp}=await take({id,key,branch:'main',repository:repos[role],requestId:randomUUID()})
  assert(syncStamp)
  const update=(action,source)=>call(role,'build_update',{id,key,action,ticket,source,summary:'-',commit:'-',guard:JSON.stringify(guard)})
  await update('seal','e'.repeat(64))
  guard.draft='e'.repeat(64)
  return {
   async reopen(){
    guard.instance=randomUUID()
    const {args}=await call(role,'recover',{guard:JSON.stringify(guard)})
    const next=await take(args)
    assert.equal(next.syncStamp,syncStamp)
    ticket=next.ticket
   },
   passed:version=>call(role,'build_update',{id,key,action:'unit',ticket,source:'f'.repeat(64),commit:'8/0/'+(role==='back'?'api':'browser')+'/'+version,summary:'passed',guard:JSON.stringify(guard)}),
   sync:(op,extra={})=>update('sync',JSON.stringify({op,base:'d'.repeat(64),stamp:syncStamp,...extra}))
  }
 }
 const back=await connect('back'),front=await connect('front')
 assert.equal((await front.sync('read')).status,'waiting')
 const pub={rules:{others:'self'},prev:''}
 await assert.rejects(front.sync('publish',pub))
 const {version}=await back.sync('publish',pub)
 assert(version)
 assert.equal((await front.sync('read')).version,version)
 await assert.rejects(front.sync('read',{base:'a'.repeat(64)}))
 await assert.rejects(front.sync('read',{stamp:'a'.repeat(24)}))
 await assert.rejects(front.passed(version))
 await front.sync('reject',{version,reason:'assignee.others'})
 await restart()
 await back.reopen()
 assert.equal((await back.sync('read')).status,'repair')
 const next=await back.sync('publish',{rules:{others:'peers'},prev:version})
 await assert.rejects(front.sync('accept',{version}))
 await front.reopen()
 await front.sync('accept',{version:next.version})
 assert.equal((await back.sync('read')).status,'accepted')
 await assert.rejects(front.passed(version))
 assert.equal((await back.passed(next.version)).step,'recorded')
 const {document}=await call('product','document')
 assert(!JSON.stringify(document).includes('"others":"peers"'))
 assert.equal(document.history.filter(e=>e.op==='sync_repair').length,1)
 const log=(await call('product','document',{stage:'log',id})).markdown
 assert.match(log,/提供联调版本.*第 1 轮/)
 assert.match(log,/退回联调版本.*待修复/)
 assert.match(log,/接受联调版本.*第 2 轮.*已确认/)
 assert(!log.includes(next.version))
 console.log('PASS · 真实 MCP 跨 Hub 重启保留定向修复请求，双端换票、旧候选失效、工作区基线隔离')
 const change=join(env.home,'changed.json')
 writeFileSync(change,JSON.stringify({product:['001'],front:['002'],back:['003'],ui:['003'],devtest:['005']}))
 env.cli('replace-team','ALERT',change)
 await assert.rejects(front.sync('read'))
 await assert.rejects(front.passed(next.version))
 console.log('PASS · 发布人撤权后，原前端会话不能继续获取该候选')
})
