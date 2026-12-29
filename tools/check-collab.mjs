// Work only with synthetic records. No network, saved credentials or local Hub.
import assert from 'node:assert/strict'
import {tasks,operate} from '../pilot/live/collab.mjs'
import {beginPoint} from '../pilot/live/points.mjs'
const team={product:['p'],front:['a'],back:['a','b'],ui:['u'],devtest:[],qa:[]}
const row={id:'REQ',owner:'p',revision:1,consults:[],prototype:{version:1,comments:[],pages:[]}}
const s={scope:{projectNo:'DEMO',projectVersion:'R1'},book:{sections:[],boards:[row],journal:[],sequence:0}}
const act=(id,role,actor,...args)=>operate(null,s,team,id,role,actor,args)
const a=(...args)=>act('a','front','one',...args)
const p=(...args)=>act('p','product','product',...args)
const b=(...args)=>act('b','back','two',...args)
const add=(role,text)=>{
 const n={number:row.prototype.comments.length+1,version:1,page:'first',text}
 row.prototype.comments.push(n)
 beginPoint(n,row,team,role)
 return n
}
add('front','表格是否支持多选')
add('back','当前接口有哪些字段')
add('front','是否有分页组件')
assert.equal(tasks(s,team,'u').length,0)
const request='trial-request-001'
const first=a('take','0',request),other=a('take','0')
assert.equal(a('take','0',request).ticket,first.ticket)
assert.equal(a('renew',first.task.key,first.ticket).step,'renewed')
assert.throws(()=>act('a','front','other','renew',first.task.key,first.ticket),/invalid_lease/)
assert.notEqual(first.task.key,other.task.key)
assert.equal(a('take','0').step,'waiting')
const assign=p('tasks').items[0]
assert.throws(()=>p('seen',assign.key),/not_assigned/)
assert.throws(()=>p('assign',assign.key,'u'),/not_assigned/)
p('assign',assign.key,'b')
const claim=b('take','0')
const args=q=>['finish',q.task.key,q.ticket,'gap','相关代码目前无法核实','未提供代码']
assert.throws(()=>a(...args(claim)),/invalid_lease/)
assert.throws(()=>act('a','front','another',...args(first)),/invalid_lease/)
s.dispatch[first.task.key].until=1
assert.throws(()=>a(...args(first)),/stale_task/)
assert.throws(()=>a('take','0',request),/stale_task/)
const renewed=a('take','0')
assert.notEqual(renewed.ticket,first.ticket)
assert.throws(()=>a(...args(first)),/invalid_lease/)
team.back=['a']
assert.throws(()=>b(...args(claim)),/stale_task/)
assert.equal(p('tasks').items[0].kind,'assign_point')
const one=a(...args(other))
assert.ok(one.receipt)
assert.deepEqual(a(...args(other)),{step:'unchanged',receipt:one.receipt})
const note=p('tasks').items.find(x=>x.kind==='feedback')
p('seen',note.key)
assert.equal(p('tasks').items.length,1)
assert.equal(row.prototype.comments[2].work.state,'gap')
s.book.norms={revision:2,items:[]}
assert.throws(()=>a(...args(renewed)),/stale_task/)
const newer=a('take','0')
row.prototype.version++
assert.throws(()=>a(...args(newer)),/stale_task/)
console.log('PASS · 独立领取、跨角色隔离、过期重领、撤权、幂等回填、已读保留业务状态、资料和原型改版')
