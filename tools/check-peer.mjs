// Isolated Hub, actual MCP calls, synthetic accounts. No network outside loopback.
import assert from 'node:assert/strict'
import {trial} from './local-trial.mjs'
import {randomUUID} from 'node:crypto'
import {prepare} from './peer-project.mjs'
async function check(env){
 const {call,restart,repos}=env
 const {id,focus,job,take}=await prepare(env)
 const front=await take('front'),key=front.args.key
 const query={id,key,ticket:front.ticket,target:'auto',topic:'technical.assignee',question:'未接单筛选时，处理人参数的确切取值是什么？'}
 const ask=(edit={})=>call('front','peer_ask',{...query,...edit})
 const watch=(role,cursor='-')=>call(role,'watch',{cursor})
 const start=await watch('back')
 await assert.rejects(ask({question:'多余的机密示例 password=fixture'}),/private_data/)
 const pending=await ask()
 assert.equal(pending.step,'asking')
 assert.equal(pending.target,(await job('back')).key)
 assert.equal((await ask()).number,pending.number)
 await assert.rejects(ask({question:'换个问题试试看？'}),/peer_pending/)
 assert.equal((await job('front')).status,'asking')
 assert.equal((await job('back')).status,'ready')
 await assert.rejects(take('front'),/task_unavailable|peer_pending/)
 const inbox=await watch('back',start.cursor)
 assert.equal(inbox.development[0].jobs.find(j=>j.kind==='back').inbox[0].question,query.question)
 assert(!JSON.stringify(inbox).includes(front.ticket))
 assert.equal((await focus('back')).guide.tool,'patrol_peer_reply')
 assert.equal((await focus('front')).guide.tool,'patrol_watch')
 console.log('PASS · 开发任务直接问另一端，watch 可见，重发不重投，当前端等待时后端任务可领')
 const back=await take('back')
 const reverse=await call('back','peer_ask',{id,key:back.args.key,ticket:back.ticket,target:'auto',topic:'technical.label',question:'未接单在页面上用什么显示文字？'})
 const mutual=(await focus('front')).guide
 assert.equal(mutual.tool,'patrol_peer_reply')
 assert.equal(mutual.args.number,reverse.number)
 await call('front','peer_reply',{...mutual.args,result:'fact',answer:'当前选项文案为未接单',source:'main.jsx#Panel'})
 assert.equal((await focus('back')).guide.step,'peer_question')
 const answer={id,number:pending.number,result:'fact',answer:'assignee 使用 unassigned',source:'src/alerts.mjs#filter'}
 await assert.rejects(call('front','peer_reply',answer),/not_assigned/)
 await assert.rejects(call('ui','peer_reply',answer),/未获授权|未授权/)
 await restart()
 const cursor=(await watch('front')).cursor
 await assert.rejects(call('back','peer_reply',{...answer,source:'/home/fixture/project/index.js'}),/private_data/)
 const reply=await call('back','peer_reply',answer)
 assert.equal((await call('back','peer_reply',answer)).receipt,reply.receipt)
 await assert.rejects(call('back','peer_reply',{...answer,answer:'其他参数值也可以'}),/peer_conflict/)
 const received=await watch('front',cursor)
 assert.equal(received.development[0].jobs[0].resume.answer,answer.answer)
 const guide=(await focus('front')).guide
 assert.equal(guide.step,'resume')
 assert.equal(guide.args.key,key)
 await assert.rejects(call('front','build_take',{...guide.args,branch:'dev'}),/unmapped_source/)
 const resume=await call('front','build_take',guide.args)
 assert.equal(resume.resume.source,answer.source)
 assert.equal((await call('back','peer_reply',answer)).receipt,reply.receipt)
 assert.equal(resume.contractStamp,front.contractStamp)
 assert.equal(resume.attempt,front.attempt)
 assert.notEqual(resume.ticket,front.ticket)
 assert.equal((await call('front','build_take',guide.args)).ticket,resume.ticket)
 await assert.rejects(call('front','build_take',{...guide.args,requestId:randomUUID()}),/task_unavailable|stale_peer/)
 const resumeBack=(await focus('back')).guide
 assert.equal(resumeBack.args.resume,reverse.number)
 await call('back','build_take',resumeBack.args)
 assert.equal((await job('back')).status,'busy')
 console.log('PASS · 双端同时互问，等待期间可独立查证和作答，两个原任务各自恢复')
 assert.equal((await focus('front')).guide.step,'busy')
 console.log('PASS · 重启后定向答复，身份、分支、幂等校验，原任务凭新票据接续且不影响另一端')
 const next=await ask({ticket:resume.ticket,topic:'technical.empty',question:'清空时传什么条件？'})
 const gap={...answer,number:next.number,result:'gap',answer:'现有资料缺失，需要查实现'}
 await call('back','peer_reply',gap)
 assert.equal((await focus('front')).guide.step,'gap')
 await assert.rejects(take('front'),/task_unavailable|peer_pending/)
 await call('back','peer_reply',{...gap,result:'fact',answer:'清空后省略处理人字段'})
 const old=(await focus('front')).guide.args
 await call('front','peer_cancel',{id,key,number:next.number})
 await assert.rejects(call('front','build_take',old),/stale_peer/)
 await assert.rejects(call('back','peer_reply',gap),/stale_peer/)
 const fresh=await take('front')
 assert(!fresh.resume)
 console.log('PASS · 缺依据不续做，可补证；取消后旧答、旧接续均失效')
 const final=await ask({ticket:fresh.ticket})
 await call('product','decide',{id,stamp:(await focus('product')).stamp,topic:'business.scope',status:'proposed',value:'增加主管查询',source:'fixture'})
 await assert.rejects(call('back','peer_reply',{...answer,number:final.number}),/unconfirmed_section|stale_plan/)
 assert(!(await watch('front')).development)
 console.log('PASS · 需求变更后旧问题不能带回原任务')
}
if(!process.argv.includes("--stale"))await trial(check)
else
await trial(async env=>{
 const {call,repos,cli,home}=env
 const {id,take,focus,job}=await prepare(env)
 const front=await take('front')
 const key=front.args.key
 const send=ticket=>call('front','peer_ask',{id,key,ticket,target:'auto',topic:'technical.type',question:'请核实处理人参数类型。'})
 const answer=number=>call('back','peer_reply',{id,number,result:'fact',answer:'可选的字符串参数',source:'alerts.mjs#filter'})
 const initial=await send(front.ticket)
 await answer(initial.number)
 const stale=(await focus('front')).guide.args
 await call('back','sync',{repository:repos.back,branch:'main',baseRevision:'0',before:'',commit:'a'.repeat(40),changedTopics:'[]'})
 assert.equal((await job('front')).status,'peer_stale')
 await assert.rejects(call('front','build_take',stale),/stale_peer/)
 await call('front','peer_cancel',{id,key,number:initial.number})
 const again=await take('front')
 const pending=await send(again.ticket)
 const {join}=await import('node:path')
 const {writeFileSync}=await import('node:fs')
 const path=join(home,'team-change.json')
 writeFileSync(path,JSON.stringify({product:['001'],back:['003'],front:['002'],ui:['003'],devtest:['005']}))
 cli('replace-team','ALERT',path)
 await assert.rejects(answer(pending.number))
 assert.equal((await job('front')).status,'peer_stale')
 console.log('PASS · 目标仓库已同步的提交变化、撤权均阻止旧任务接续')
})
