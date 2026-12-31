import assert from 'node:assert/strict'
import {selfTestPlan, reconcile} from '../pilot/live/acceptance.mjs'
const row={id:'R1',confirmed:'approval1',title:'记录查询',acceptance:'1. 查询返回本人记录；2. 无权限时禁止导出。3. 超过 1.5 MB 时提示错误；查询返回本人记录'}
const p={id:'P1',product:'产品甲'}
const plan=selfTestPlan(p,row,'RD-1')
assert.deepEqual(plan.cases.map(c=>c.kind),['normal','permission','boundary'])
assert.equal(plan.cases[2].expected,'超过 1.5 MB 时提示错误')
assert.equal(selfTestPlan(p,row,'RD-2').cases[0].caseId,plan.cases[0].caseId)
const assertions=plan.cases.map(({caseId},i)=>({caseId,result:'passed',ref:'ui.spec.ts#case'+i,actual:['仅本人一行','无导出按钮','已显示超限提示'][i]}))
const submit=(cases,stamp=plan.stamp)=>reconcile(plan,{stamp,assertions:cases})
assert.deepEqual(submit(assertions.slice(1)).missing,[assertions[0].caseId])
assert.equal(submit(assertions).complete,true)
for(const bad of [{result:'failed'},{result:'blocked'}])assert(!submit([{...assertions[0],...bad},...assertions.slice(1)]).complete)
for(const bad of [{actual:'通过'},{actual:'Bearer abc1234'},{ref:'https://invalid'},{caseId:'unknown'},{token:'x'}])
 assert.throws(()=>submit([{...assertions[0],...bad}]),/invalid_assertions/)
assert.throws(()=>submit([...assertions,assertions[0]]),/invalid_assertions/)
for(const other of [selfTestPlan(p,row,'RD-2'),selfTestPlan(p,{...row,confirmed:'approval2'},'RD-1'),selfTestPlan({...p,product:'产品乙'},row,'RD-1')])
 assert.throws(()=>submit(assertions,other.stamp),/stale_assertions/)
console.log('PASS · 验收拆分、去重、缺证、失败、敏感内容、旧构建、跨产品和需求变更')
const limits=selfTestPlan(p,{...row,acceptance:'超过 1000 条异步；查询后显示 7 条；接口返回 HTTP 403'},'RD-3')
assert.deepEqual(limits.cases[0].inputs,[999,1000,1001])
assert.equal(limits.cases[1].equals,7)
assert.equal(limits.cases[2].equals,403)
const numeric=limits.cases.map(({caseId,equals},i)=>({caseId,result:'passed',ref:'case-'+i,actual:'验证观测值 '+i,...(equals===undefined?{}:{observed:equals})}))
assert(reconcile(limits,{stamp:limits.stamp,assertions:numeric}).complete)
numeric[1].observed=3
assert.deepEqual(reconcile(limits,{stamp:limits.stamp,assertions:numeric}).failed,[numeric[1].caseId])
delete numeric[2].observed
assert.deepEqual(reconcile(limits,{stamp:limits.stamp,assertions:numeric}).missing,[numeric[2].caseId])
