// Product choices below are fixtures. No model credentials or actual approvals.
import {join} from 'node:path'
import {writeFileSync} from 'node:fs'
import {trial} from './local-trial.mjs'
import {tools} from '../pilot/live/catalog.mjs'
import assert from 'node:assert/strict'
await trial(async({call,restart,cli,home})=>{
 const library=join(home,'norms.json')
 writeFileSync(library,JSON.stringify({projectNo:'ALERT',projectVersion:'R1',library:'norms',revision:1,
  baseline:'本地测试约定',sample:false,items:[{topic:'display.pageSize',level:'default',applies:'普通列表',value:'20',text:'每页二十条',source:'示例规范'}]}))
 cli('knowledge','ALERT','R1','norms',library)
 const id='REQ-FOCUS'
 const product=(op,args)=>call('product',op,{id,...args})
 const focus=(role='product',args={})=>call(role,'next',{focus:id,...args})
 const original='我想按告警发生日期筛选并导出结果。'
 const flow={title:'按日期查询',note:'查询后导出结果。',pages:[
  {id:'query',type:'form',title:'选择日期',hint:'选择起止日期',
   inputs:[{label:'日期范围',options:['今天','昨天']}],actions:[{op:'next',label:'查询',to:'result'}]},
  {id:'result',type:'result',title:'查询结果',hint:'核对告警数量',actions:[{op:'back',label:'返回'}]}]}
 const first=await product('flow',{stamp:'new',json:JSON.stringify(flow)})
 await product('remark',{stamp:first.stamp,page:'query',anchor:'日期范围',path:'查询',text:'再加近7天'})
 const inbox=await product('inbox')
 inbox.flow.pages[0].inputs[0].options.push('近7天')
 const edited=await product('revise',{stamp:inbox.stamp,json:JSON.stringify({flow:inbox.flow,replies:[{number:1,reply:'已增加近7天'}]})})
 assert.equal(edited.step,'revised')
 assert.deepEqual(tools('product',true).find(t=>t.name==='patrol_revise').inputSchema.required,['id','stamp','json'])
 assert.equal(tools('product',false).find(t=>t.name==='patrol_revise').inputSchema.required[0],'revision')
 console.log('PASS · 画布意见按实际 MCP 结构改稿，旧演练改版参数独立')
 const long=original.repeat(65)
 const create={id:'REQ-ORIGINAL',stamp:'new',json:JSON.stringify(flow),original:long}
 await assert.rejects(product('flow',{...create,original:'密码：不要保存'}),/private_data/)
 await product('flow',create)
 await assert.rejects(product('flow',{...create,stamp:(await product('preview',{id:create.id})).stamp}),/original_locked/)
 assert.equal((await call('product','next',{focus:create.id})).original,long)
 await assert.rejects(call('product','next',{focus:'REQ-NO'}),/missing_section/)
 await assert.rejects(focus('product',{requirementId:create.id}),/focus_mismatch/)
 await restart()
 const view=await focus()
 assert(!view.document&&!JSON.stringify(view).includes('REQ-ORIGINAL'))
 assert.equal(view.guide.step,'confirm_prototype')
 assert.equal(view.guide.requiresUser,true)
 assert.equal(view.stamp,edited.stamp)
 assert.equal(view.knowledge.pinned[0].value,'20')
 assert.equal(view.knowledge.normsRevision,1)
 await assert.rejects(product('accept',{stamp:view.stamp}),/缺少.*reference/)
 await assert.rejects(product('accept',{stamp:view.stamp,reference:42}),/reference.*字符串/)
 await assert.rejects(product('accept',{stamp:view.stamp,reference:'user-X',unsafeValue:'do-not-echo'}),e=>
  /允许字段/.test(e.message)&&!e.message.includes('do-not-echo'))
 await assert.rejects(product('accept',{stamp:'known-stale',reference:'user-X'}),/stale_section.*focus/)
 assert.equal((await focus()).stamp,view.stamp)
 const full=await call('product','next')
 assert(full.document)
 console.log('PASS · 按需只读单条需求，保留长原文、拒绝冲突编号，重启后其余需求不混入')
 const draft={method:'fallback',product:'告警管理',title:'按发生日期查询',goal:'按日期复盘并导出',boundary:'告警前端选择时间，告警后端按发生日期查询。',acceptance:'按日期过滤，包含首尾两天。'}
 await assert.rejects(product('compose',{...draft,stamp:view.stamp}),/prototype_pending/)
 await product('accept',{stamp:view.stamp,reference:'user-fixture'})
 const accepted=await focus()
 assert.equal(accepted.guide.tool,'patrol_compose')
 await product('compose',{...draft,stamp:accepted.stamp})
 const prd=await focus()
 assert.equal(prd.guide.step,'confirm_prd')
 assert.equal(prd.guide.requiresUser,true)
 assert.equal(prd.draft.acceptance,draft.acceptance)
 await product('ask',{topic:'business.time',revision:'1',text:'按哪个时区筛选？'})
 const pending=await focus()
 assert.equal(pending.guide.step,'resolve')
 assert.equal(pending.guide.questions[0].wordings[0],'按哪个时区筛选？')
 await assert.rejects(product('approve',{stamp:pending.stamp}),/reviews_pending/)
 await product('decide',{stamp:pending.stamp,topic:'business.time',status:'confirmed',value:'北京时间',source:'user-fixture2'})
 const ready=await focus()
 assert.equal(ready.guide.step,'confirm_prd')
 assert.equal(ready.decisions[0].value,'北京时间')
 const viewByDeveloper=await call('front','today',{requirementId:id})
 assert.equal(viewByDeveloper.status,'reference')
 assert.equal(viewByDeveloper.focus.decisions[0].value,'北京时间')
 assert.equal(viewByDeveloper.focus.preview.args.id,id)
 assert.equal((await call('front','preview',viewByDeveloper.focus.preview.args)).prototype.pages.length,2)
 await product('approve',{stamp:ready.stamp})
 const preview=await focus()
 assert.equal(preview.guide.tool,'patrol_plan')
 assert.equal(preview.guide.args.apply,'preview')
 assert.equal((await focus('back')).guide.step,'wait')
 const proposal=await call('product','plan',preview.guide.args)
 await call('product','plan',{...preview.guide.args,apply:proposal.review})
 assert.equal((await focus('front')).guide.step,'showcase')
 assert.equal((await focus('back',{repository:undefined,branch:undefined,projectNo:'ALERT',projectVersion:'R1'})).guide.step,'match_git')
 const backend=await focus('back')
 assert.equal(backend.guide.tool,'patrol_build_take')
 assert.equal(backend.guide.args.repository,'git.example/alert/service')
 const lease=await call('back','build_take',backend.guide.args)
 assert.equal(lease.kind,'contract')
 assert.equal((await focus('back')).guide.step,'busy')
 console.log('PASS · 原型、PRD 与开发授权分开，未决问题阻止批准，按真实仓库定位可领取任务')

 // Same employee in two roles. Merge decision requests only, never approvals.

 const other='REQ-MULTI'
 await product('section',{...draft,id:other,stamp:'new',front:'002',back:'002',ui:'003'})
 for(const asRole of ['front','back']){
   for(const [topic,text] of [['business.date','按什么日期查？'],['permission.access','可以看别人的告警吗？']]){
     await call('front','ask',{asRole,id:other,revision:'1',topic,text})
   }
 }
 const multi=()=>call('product','next',{focus:other})
 const unresolved=await multi()
 const open=unresolved.guide.questions
 assert.equal(open.length,3)
 assert.equal(open.filter(g=>g.topic==='permission.access').length,2)
 assert.deepEqual(open.find(g=>g.topic==='business.date').roles.sort(),['back','front'])
 await product('decide',{id:other,stamp:unresolved.stamp,topic:'business.date',status:'confirmed',value:'按发生时间',source:'user-confirmed'})
 assert.equal((await multi()).guide.questions.length,2)
 assert.equal((await multi()).guide.pending.length,3)
 console.log('PASS · 一人双岗共用业务答复，权限分开，保留独立评审')
},{dualRole:true})
