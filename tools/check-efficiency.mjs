// Measure UTF-8 response sizes on a real loopback Hub without any model calls.
import assert from 'node:assert/strict'
import {trial} from './local-trial.mjs'
import {prepare} from './peer-project.mjs'
const bytes=value=>Buffer.byteLength(JSON.stringify(value))

await trial(async env=>{
 const {call,mcp,keys,expire}=env
 const list=await (await fetch(mcp,{method:'POST',headers:{authorization:'Bearer '+keys.front,'content-type':'application/json'},
  body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})})).json()
 assert(list.result.tools.find(t=>t.name==='patrol_today').inputSchema.properties.since)
 const {id}=await prepare(env)
 for(let i=2;i<=12;i++){
  const next='REQ-'+i
  await call('product','compose',{id:next,stamp:'new',product:'工作台',title:'列表查询条件'+i,method:'fallback',
   goal:'快速定位对应的记录',boundary:'只影响列表查询，不影响其他业务',acceptance:'清空条件后显示本人全部记录'})
  await prepare(env,next)
 }
 const front=args=>call('front','today',args)
 const first=await front()
 const all=await call('front','delivery')
 console.log('bytes',{tools:bytes(list.result),today:bytes(first),delivery:bytes(all)})
 const one=await call('front','delivery',{id})
 assert.deepEqual(one.plans,[all.plans.find(p=>p.id===id)])
 assert(bytes(one)<bytes(all)/4)
 await assert.rejects(call('front','delivery',{id:''}),/id/)
 const full=await front({view:'full'})
 assert.equal(first.total,12)
 assert.equal(first.items.length,8)
 assert.deepEqual(first.items.concat((await front({page:first.nextPage})).items),full.items)
 assert.equal(first.focus.id,full.focus.id)
 assert.deepEqual(first.focus.draft,full.focus.draft)
 assert(bytes(first)<bytes(full))
 assert.match(first.snapshot,/^[a-f0-9]{32}$/)
 const since=first.snapshot
 const same=await front({since})
 assert.equal(same.status,'unchanged')
 assert(!same.action&&!same.focus)
 assert(bytes(same)<bytes(first)/4)
 console.log('bytes',{full:bytes(full),unchanged:bytes(same),singlePlan:bytes(one)})
 assert.notEqual((await front({since,view:'full'})).status,'unchanged')
 assert.notEqual((await call('back','today',{since})).status,'unchanged')
 assert.equal((await front({since,code:'DR-0000000000000000'})).status,'notice_unavailable')
 await assert.rejects(front({page:'-1'}),/page/)
 await assert.rejects(front({view:'bad'}),/view/)
 await assert.rejects(front({since:'bad'}),/since/)
 assert.equal(first.action.tool,'patrol_build_take')
 const {key}=first.action.args
 const {ticket}=await call('front','build_take',first.action.args)
 const update=(action,fields)=>call('front','build_update',{id:first.focus.id,key,ticket,action,...fields})
 const held=await front({since})
 assert.equal(held.items[0].kind,'continue')
 await assert.rejects(update('check_point'),/action.*checkpoint/)
 await assert.rejects(update('renew',{context_id:'never-repeat'}),e=>/核对 contextId/.test(e.message)&&!e.message.includes('never-repeat'))
 await assert.rejects(update('reserve'),/files/)
 await assert.rejects(update('checkpoint'),/summary/)
 await assert.rejects(update('commit'),/commit.*summary.*source/)
 await assert.rejects(update('renew',{ticket:'invalid'}))
 assert.equal((await update('renew')).step,'renewed')
 const summary='已核实列表入口，下一步检查展示条件'
 await update('checkpoint',{summary})
 const changed=await front({since:held.snapshot})
 assert.equal(changed.focus.checkpoint,summary)
 await expire(key)
 const expired=await front({since:changed.snapshot})
 assert.equal(expired.items[0].kind,'reclaim')
 assert.equal(expired.focus.checkpoint,summary)
 assert.equal((await front({since:expired.snapshot})).status,'unchanged')
})
