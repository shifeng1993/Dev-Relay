// Real loopback HTTP MCP, isolated identities, and a disposable group robot.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {trial} from './local-trial.mjs'
import {prepare} from './peer-project.mjs'

const messages=[]
const robot=createServer(async(req,res)=>{
 let body=''
 for await(const part of req)body+=part
 messages.push(JSON.parse(body))
 res.end(JSON.stringify({errcode:0}))
})
robot.listen(0,'127.0.0.1')
await once(robot,'listening')
try{
 await trial(async env=>{
  const {call,mcp,keys,restart,repos,expire,cli}=env
  const rpc=async(role,method,params={})=>{
   const res=await fetch(mcp,{method:'POST',headers:{authorization:'Bearer '+keys[role],'content-type':'application/json',connection:'close'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})
   const {result,error}=await res.json()
   assert(!error,JSON.stringify(error))
   return result
  }
  const today=async(role,hints={})=>{
   const out=await rpc(role,'tools/call',{name:'patrol_today',arguments:hints})
   assert(!out.isError,out.content[0].text)
   return JSON.parse(out.content[0].text)
  }
  const git=role=>({repository:repos[role],branch:'main'})
  const list=await rpc('front','tools/list')
  assert(list.tools.some(t=>t.name==='patrol_today'),'missing patrol_today')
  const init=await rpc('front','initialize')
  assert.match(init.instructions,/patrol_today/)
  assert.equal((await today('front')).status,'idle')
  const catalog=await today('front')
  assert.equal(catalog.requirements[0].id,'REQ-1')
  const {id,take,job}=await prepare(env)
  const get=async(role,extra={})=>today(role,{...git(role),...extra})
  const first=await get('front')
  assert.equal(first.items.length,1)
  assert.equal(first.items[0].kind,'front')
  assert.equal(first.focus.draft.goal,'快速查看我负责和无人接单的告警')
  assert.equal(first.action.tool,'patrol_build_take')
  assert.equal((await job('front')).status,'ready')
  assert.equal((await today('front',{...git('front'),branch:'unknown'})).status,'needs_choice')
  assert.equal((await today('front')).neededHint,'repository_and_branch')
  console.log('PASS · 发现本人任务与 PRD，不代领，不误用未映射分支')
  async function notice(pattern,after=0){
   for(let i=0;i<180;i++){
    const msg=messages.slice(after).find(x=>pattern.test(x.text.content))
    if(msg){
     assert.equal(msg.msgtype,'text')
     assert(!msg.at.isAtAll)
     assert.match(msg.text.content,/patrol_today/)
     assert.doesNotMatch(JSON.stringify(msg),/git.example|未接单|处理人|REQ-1|unassigned|Bearer|ticket/)
     return msg.text.content.match(/DR-[A-F0-9]{16}/)[0]
    }
    await wait(100)
   }
   assert.fail('缺少群通知 '+pattern+' '+JSON.stringify(messages))
  }
  const code=await notice(/前端/)
  assert.equal((await get('back',{code})).items[0].kind,'back')
  assert.equal((await get('front',{code,projectVersion:'wrong'})).status,'notice_unavailable')
  assert.equal((await get('front',{code,asRole:'back'})).status,'notice_unavailable')
  assert.equal((await get('front',{code})).focus.id,id)
  assert.equal((await today('ui',{code})).status,'notice_unavailable')
  assert.equal((await get('front',{code:'DR-0000000000000000'})).status,'notice_unavailable')
  const {accounts}=await import('../pilot/live/accounts.mjs')
  const {root,hash}=await import('../pilot/live/common.mjs')
  const setExpiry=time=>accounts(root,db=>db.prepare('UPDATE ding_refs SET expires=? WHERE digest=?').run(time,hash(code)))
  setExpiry(1)
  assert.equal((await get('front',{code})).status,'notice_unavailable')
  setExpiry(Date.now()+86400000)
  // Let the relay see the unconfirmed draft. Only the revised front
  // should be notified when the very same backend work becomes visible.
  const row=async()=> (await call('product','next')).document.sections.find(t=>t.id===id)
  const {product,title,goal,boundary,acceptance,method,stamp}=await row()
  const previous=messages.length
  await call('product','compose',{id,stamp,product,title,goal,acceptance,method,boundary:boundary+'。按钮文案改为查看详情'})
  await restart()
  await notice(/产品/,previous)
  await call('product','approve',{id,stamp:(await row()).stamp})
  const nextCode=await notice(/前端/,previous)
  assert.equal((await get('front',{code})).status,'notice_unavailable')
  assert.equal((await get('back',{code})).items[0].kind,'back')
  assert.equal((await get('back',{code:nextCode})).status,'notice_unavailable')
  assert.equal((await get('front',{code:nextCode})).focus.incremental.delta[0].text,'按钮文案改为查看详情')
  assert(!messages.slice(previous).some(m=>m.text.content.includes('后端')))
  console.log('PASS · 草稿跨重启，原后端短码仍有效，只提醒新前端任务一次')
  const claim=await take('front')
  const checkpoint='已核对路由，下一步检查列表空状态'
  const save=summary=>call('front','build_update',{id,key:claim.args.key,ticket:claim.ticket,action:'checkpoint',commit:'-',source:'-',summary})
  await assert.rejects(save('password=do-not-store'))
  assert.equal((await save(checkpoint)).step,'saved')
  await restart()
  const again=await get('front')
  assert.equal(again.items[0].kind,'continue')
  assert.equal(again.action.tool,'patrol_build_take')
  assert(!JSON.stringify(again).includes(claim.ticket))
  const resumed=await call('front','build_take',again.action.args)
  assert.equal(again.focus.checkpoint,checkpoint)
  assert.equal(resumed.checkpoint,checkpoint)
  assert(resumed.recovered)
  assert.equal(resumed.ticket,claim.ticket)
  assert.equal((await get('front',{code})).status,'notice_unavailable')
  assert.equal((await get('back',{code})).items.length,1)
  assert.equal((await today('front',{...git('back'),code})).status,'notice_unavailable')
  const after=messages.length
  const question='未接单筛选时，处理人参数的确切取值是什么？'
  const key=claim.args.key
  const ask=await call('front','peer_ask',{id,key,ticket:claim.ticket,target:'auto',topic:'technical.assignee',question})
  const back=await get('back')
  assert.equal(back.items[0].kind,'peer_question')
  assert.deepEqual(back.requiredInput,['result','answer','source'])
  assert.equal(back.focus.guide.question.question,question)
  assert.equal(back.items.length,2)
  assert(!JSON.stringify(await today('back')).includes(question))
  const askCode=await notice(/待答复/,after)
  assert.equal((await get('back',{code:askCode})).items.length,1)
  assert.equal((await get('front',{code:askCode})).status,'notice_unavailable')
  await call('back','peer_reply',{id,number:ask.number,result:'fact',answer:'assignee 使用 unassigned',source:'src/alerts.mjs#filter'})
  assert.equal((await get('back',{code:askCode})).status,'notice_unavailable')
  const answered=await notice(/答复已到/)
  const original=await get('front',{code:answered})
  assert.equal(original.action.args.resume,ask.number)
  assert.equal(original.focus.guide.resume.answer,'assignee 使用 unassigned')
  assert.equal((await get('front',{code:answered})).action.args.requestId,original.action.args.requestId)
  const resumedPeer=await call('front','build_take',original.action.args)
  assert.equal(resumedPeer.resume.number,ask.number)
  assert.equal((await get('front',{code:answered})).status,'notice_unavailable')
  await expire(key)
  await assert.rejects(call('front','build_take',again.action.args))
  const expired=await get('front')
  assert.equal(expired.items[0].kind,'reclaim')
  assert.equal(expired.focus.checkpoint,checkpoint)
  assert.equal((await call('front','build_take',expired.action.args)).checkpoint,checkpoint)
  await restart()
  await wait(3400)
  assert.equal(messages.filter(x=>x.text.content.includes('待答复')).length,1)
  assert.equal(messages.filter(x=>x.text.content.includes('答复已到')).length,1)
  console.log('PASS · 群消息不含正文，转发隔离，重启去重，旧通知失效，答复接回本人原任务')
  cli('book','ALERT','R2','第二版本')
  const all=await today('front')
  assert.equal(all.items[0].projectVersion,'R1')
  assert.equal((await get('front')).projectVersion,'R1')
  console.log('PASS · 无仓库聚合与分支识别')
  const {writeFileSync}=await import('node:fs')
  const file=env.home+'/team-new.json'
  writeFileSync(file,JSON.stringify({product:['001'],back:['004'],front:['002','003'],ui:['003'],devtest:['005']}))
  cli('replace-team','ALERT',file)
  const other=await today('ui',git('front'))
  assert.equal(other.items.length,0)
  assert.equal((await today('ui',{...git('front'),code})).status,'notice_unavailable')
  console.log('PASS · 同岗成员不能接手有效租约或读取转发的旧通知')
 },{channels:{groups:[{projectNo:'ALERT',webhook:'http://127.0.0.1:'+robot.address().port+'/bot'}]}})
}finally{robot.close()}
