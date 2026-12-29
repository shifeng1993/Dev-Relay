// v5.0 trial observations. Synthetic users and inputs, isolated loopback only.
import assert from 'node:assert/strict'
import {trial} from './local-trial.mjs'
import {methods} from '../pilot/live/catalog.mjs'

await trial(async ({call, restart, ids}) => {
  const focus = (role, id) => call(role, 'next', {focus:id})
  const question = {role:'back', member:ids.back, topic:'technical.refresh', page:'-', question:'告警刷新接口返回哪个字段？'}
  const id = 'REQ-1'
  const ask = await call('product','consult',{id,stamp:(await focus('product',id)).stamp,...question})
  const reply = {id,number:String(ask.question.number),state:'fact',answer:'演练接口返回刷新时间字段。',source:'fixture-interface-v1'}
  const send = async () => call('back','respond',{...reply,stamp:(await focus('back',id)).stamp})
  await send()
  await restart()
  assert.equal((await send()).step,'unchanged')
  const result = await focus('product',id)
  assert.equal(result.consults?.[0]?.answer,reply.answer)
  assert.equal(result.consults[0].source,reply.source)
  assert.equal((await focus('ui',id)).consults,undefined)
  console.log('PASS · 后端答复、来源在产品单条视图可见，重启与重发保持一致，无关角色无该视图')
  console.log('OBS C1 · 前端共创工具含 consult =',methods('front',true).includes('consult'),'，研发实现任务另由 check-peer 检查')
  const second='REQ-REFRESH'
  const product=(op,data)=>call('product',op,{id:second,...data})
  const view=()=>focus('product',second)
  await product('compose',{stamp:'new',method:'fallback',title:'刷新告警',product:'告警中心',goal:'新告警尽快显示',
    boundary:'告警前端展示新数据，告警后端提供更新。',acceptance:'新增告警后能及时看到。'})
  assert.deepEqual((await view()).consults,[])
  const value='可支持五秒轮询'
  const decide=async (text,status='confirmed',source='user-fixture')=>product('decide',{
    stamp:(await view()).stamp,topic:question.topic,status,value:text,source})
  const approve=async()=>product('approve',{stamp:(await view()).stamp})
  await assert.rejects(decide(value),/technical_evidence_required/)
  await assert.rejects(decide(value,'linked',id),/technical_evidence_required|invalid_link/)
  await decide(value,'proposed')
  await assert.rejects(approve(),/reviews_pending/)
  const {question:q}=await product('consult',{stamp:(await view()).stamp,...question,question:'当前告警服务能否支持五秒轮询？'})
  const answer=async (text,state='fact')=>call('back','respond',{id:second,stamp:(await focus('back',second)).stamp,
    number:String(q.number),state,answer:text,source:'fixture-load-test'})
  await answer('压测结果尚未取得','gap')
  await assert.rejects(decide(value),/technical_evidence_required/)
  await answer(value)
  await assert.rejects(decide('可支持一秒轮询'),/technical_evidence_required/)
  await decide(value)
  assert.equal((await view()).guide.step,'confirm_prd')
  await approve()
  const {guide}=await view()
  assert.equal(guide.args.apply,'preview')
  await call('product','plan',guide.args)
  console.log('PASS · 无依据、跨章、gap、超范围均拦截，同章同值研发事实可复用至计划预览')
  await answer('改为支持十秒轮询')
  await assert.rejects(approve(),/reviews_pending/)
  assert.equal((await view()).guide.step,'resolve')
  assert.equal((await view()).decisions[0].status,'check')
  await decide('改为支持十秒轮询')
  assert.equal((await view()).guide.step,'confirm_prd')
  console.log('PASS · 答复变化后旧技术决定不能继续批准，重新匹配后恢复，未授权开发')
  const extra=await product('consult',{stamp:(await view()).stamp,...question,
    role:'front',member:ids.front,question:'当前页面能否按相同条件刷新？'})
  const front=async text=>call('front','respond',{id:second,stamp:(await focus('front',second)).stamp,
    number:String(extra.question.number),state:'fact',answer:text,source:'fixture-client'})
  await front(value)
  await assert.rejects(approve(),/reviews_pending/)
  await assert.rejects(decide(value),/technical_evidence_required/)
  await assert.rejects(decide('改为支持十秒轮询'),/technical_evidence_required/)
  await front('改为支持十秒轮询')
  assert.equal((await view()).guide.step,'confirm_prd')
  console.log('PASS · 同一主题两名研发答复不一致时双方候选均不可确认，一致时解除阻塞')
})
