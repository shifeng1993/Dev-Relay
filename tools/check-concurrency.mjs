// Real HTTP MCP clients and a disposable Hub. No token or business fixture is persisted.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {trial} from './local-trial.mjs'
import {prepare} from './peer-project.mjs'
await trial(async env=>{
 const {call,repos,expire,restart}=env
 const first=await prepare(env)
 const next=async id=>{
  await call('product','compose',{id,stamp:'new',product:'控制台',title:'查询展示调整',method:'fallback',
   goal:'改善查询体验',boundary:'仅调整查询展示',acceptance:'查询返回本人数据'})
  return prepare(env,id,undefined,'agent')
 }
 const second=await next('REQ-2')
 const third=await next('REQ-3')
 const contract=await second.take('contract')
 const other=await third.take('contract')
 const publish=(c,type,path)=>call('back','build_update',{id:c.args.id,key:c.args.key,ticket:c.ticket,action:'contract',
  commit:'-',summary:'查询服务增加分页字段',source:'docs/api.md',interfaces:JSON.stringify([{method:'GET',path,response:{size:type}}])})
 const save=async(c,type,path)=>call('back','tech_save',{id:c.args.id,key:c.args.key,ticket:c.ticket,base:String(c.technical.revision),
  patch:JSON.stringify({interfaces:[{method:'GET',path,response:{size:type}}]})})
 await save(contract,'integer','/items/{id}')
 await assert.rejects(save(other,'string','/items/:item'),/work_conflict/)
 await publish(contract,'integer','/items/{id}')
 await assert.rejects(publish(other,'string','/items/:item'),/work_conflict/)
 await publish(other,'string','/orders/:item')
 console.log('PASS · 同一服务动态路由冲突、旧基线保护、独立接口并行')
 const member=(name,op,args)=>call(name,op,{...args,asRole:'front'})
 await member('ui','next',{repository:repos.front,branch:'main'})
 const key=(await first.job('front')).key
 const claim=(name,id,k)=>member(name,'build_take',{id,key:k,requestId:randomUUID(),repository:repos.front,branch:'main'})
 const users=['front','ui']
 const race=await Promise.allSettled(users.map(u=>claim(u,first.id,key)))
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
 const winner=race.findIndex(r=>r.status==='fulfilled')
 const a=users[winner],b=users[1-winner],ticket=race[winner].value.ticket
 const work=(user,id,key,ticket,action,fields={})=>member(user,'build_update',{id,key,ticket,action,source:'-',summary:'-',commit:'-',...fields})
 const one=(...args)=>work(a,first.id,key,ticket,...args)
 const key2=(await second.job('front')).key
 const another=await claim(b,second.id,key2)
 const two=(...args)=>work(b,second.id,key2,another.ticket,...args)
 const shared={files:JSON.stringify(['src/Shared.vue'])}
 await assert.rejects(one('reserve',{files:'["../escape"]'}),/invalid_scope_files/)
 assert.equal((await one('reserve',shared)).step,'reserved')
 assert.equal((await two('reserve',{files:'["src/Other.vue"]'})).step,'reserved')
 const conflict=await two('reserve',{files:'["src/shared.vue"]'})
 assert.equal(conflict.step,'conflict')
 assert.equal(conflict.blockers[0].id,first.id)
 assert(!JSON.stringify(conflict).includes('Shared.vue'))
 const todo=()=>member(b,'today',{repository:repos.front,branch:'main'})
 assert((await todo()).items.some(t=>t.key===key2&&t.kind==='conflict'))
 await restart()
 assert.equal((await two('reserve',shared)).step,'conflict')
 const summary='已核对查询条件，下一步检查空数据'
 const handed=await one('handoff',{summary})
 assert.equal(handed.step,'released')
 assert.equal((await one('handoff',{summary})).receipt,handed.receipt)
 assert((await todo()).items.some(t=>t.key===key2&&t.kind==='continue'))
 assert.equal((await two('reserve',shared)).step,'reserved')
 const takeover=await claim(b,first.id,key)
 assert.equal(takeover.handoff.summary,summary)
 assert.notEqual(takeover.ticket,ticket)
 await assert.rejects(one('renew'),/invalid_lease/)
 await expire(key2)
 assert.equal((await work(b,first.id,key,takeover.ticket,'reserve',shared)).step,'reserved')
 const fresh=await claim(a,second.id,key2)
 assert.equal(fresh.reassigned,true)
 await assert.rejects(two('renew'),/invalid_lease/)
 assert.equal((await work(a,second.id,key2,fresh.ticket,'reserve',shared)).step,'conflict')
 console.log('PASS · 双账号并发唯一领取、同文件互斥、重启、交接重试、过期接管及旧票失效')
},{secondFront:true})
