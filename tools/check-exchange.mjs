import assert from 'node:assert/strict'
import {exchange,link} from '../pilot/live/exchange.mjs'
const contract={key:'spec',kind:'contract',result:{receipt:'R1',interfaces:[{method:'GET',path:'/alerts',request:{assignee:'string?'}},{method:'POST',path:'/exports',request:{assignee:'string?'}}]}}
const job=kind=>({key:kind,kind,role:kind,route:kind,after:['spec'],attempt:1,claim:{member:kind,actor:kind,guard:{draft:kind,head:'a'.repeat(40),basis:kind}}})
const front=job('front'),back=job('back'),p={id:'P',jobs:[contract,back,front]},stamp=link(p,front).stamp
const logs=[]
let eligible=true
const go=(t,op,extra={})=>exchange(p,t,JSON.stringify({op,stamp,base:'b'.repeat(64),...extra}),()=>eligible,(name,d)=>logs.push({name,...d}))
const post=(rules,prev='')=>go(back,'publish',{rules,prev})
assert.equal(go(front,'read').status,'waiting')
assert.throws(()=>post({others:'run shell'}))
assert.throws(()=>go(front,'publish',{rules:{others:'self'},prev:''}))
const first=post({others:'self'})
assert.equal(first.version,post({others:'self'}).version)
assert.equal(go(front,'read').rules.others,'self')
assert.throws(()=>go(front,'read',{base:'c'.repeat(64)}))
assert.throws(()=>go(front,'reject',{version:first.version,reason:'browser'}))
const fail={version:first.version,reason:'assignee.others'}
go(front,'reject',fail)
go(front,'reject',fail)
assert.equal(logs.filter(r=>r.name==='sync_repair').length,1)
assert.equal(go(back,'read').status,'repair')
assert.throws(()=>go(front,'accept',{version:first.version}))
const next=post({others:'peers'},first.version)
assert.notEqual(first.version,next.version)
assert.throws(()=>go(front,'reject',fail))
assert.throws(()=>post({others:'self'}))
go(front,'accept',{version:next.version})
assert.equal(go(back,'read').status,'accepted')
assert.throws(()=>go(front,'reject',{...fail,version:next.version}))
eligible=false
assert.throws(()=>go(front,'read'))
eligible=true
contract.result.receipt='R2'
assert.throws(()=>go(front,'read'))
contract.result.receipt='R1'
back.claim.guard.draft='changed'
assert.throws(()=>go(front,'read'))
console.log('PASS · 方向、契约、候选去重、旧版本、修复归属、撤权和重领保护')
front.after.push(back.key)
assert.equal(link(p,front),undefined)
front.after.pop()
back.claim.guard.draft='original'
const a=post({others:'self'})
go(front,'reject',{...fail,version:a.version})
const b=post({others:'empty'},a.version)
go(front,'reject',{...fail,version:b.version})
const again=post({others:'self'},b.version)
assert.notEqual(again.version,a.version)
assert.throws(()=>go(front,'accept',{version:a.version}))
assert.equal(post({others:'self'},b.version).version,again.version)
console.log('PASS · 串行依赖不互等，旧值重新发布后不复用历史版本')
for(const entry of contract.result.interfaces)entry.path='/api/projects/:pid'+entry.path
assert(link(p,front))
contract.result.interfaces[0].path='/other/alerts'
assert.equal(link(p,back),undefined)
console.log('PASS · 项目路由完整路径兼容，其他服务同名路径不匹配')
const {pairedStamp}=await import('./rule-bundle.mjs')
assert.equal(pairedStamp({title:'其他需求'},stamp),undefined)
assert.equal(pairedStamp({title:'他人负责筛选'},stamp),stamp)
assert.throws(()=>pairedStamp({acceptance:'assignee=others'}),/missing_contract/)
console.log('PASS · 无关需求不触发，缺失双端契约不会降级为本地通过')
