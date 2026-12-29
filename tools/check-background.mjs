// Offline access is approved per employee and per project version. All requests
// in this regression test are sent to a disposable loopback receiver.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import nacl from '../pilot/live/vendor/tweetnacl/nacl-fast.min.cjs'
const home=mkdtempSync(join(tmpdir(),'patrol-agents-test-'))
process.env.PATROL21_HOME=home
const file=process.env.PATROL_AGENT_CATALOG=join(home,'agents.json')
let expected,reply,onRequest
const server=createServer(async(req,res)=>{
  assert.equal(req.headers.authorization,'Bearer '+expected)
  let body=''
  for await(const part of req)body+=part
  assert(!body.includes(expected))
  assert(!body.includes('演练样例'))
  onRequest?.()
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(reply)}}]}))
})
try{
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const {root,secret}=await import('../pilot/live/common.mjs')
  const {accounts,team}=await import('../pilot/live/accounts.mjs')
  const {prepare}=await import('../pilot/live/directory.mjs')
  const {profileFor,setAgent,forTest,analyzeTask,online,touch,readyAgent,canvasAgent}=await import('../pilot/live/background.mjs')
  const {operate,lease,tasks,handoffs,finish,attachResearch}=await import('../pilot/live/collab.mjs')
  const scope={projectNo:'P',projectVersion:'R1'},v2={...scope,projectVersion:'R2'}
  const roles={product:['pm'],front:['a'],back:['a','b'],ui:[],devtest:[],qa:[]}
  const target={model:'demo',endpoint:'http://127.0.0.1:'+server.address().port+'/chat',scopes:['P/R1','P/R2']}
  const catalog=(row=target)=>writeFileSync(file,JSON.stringify([row]))
  catalog()
  mkdirSync(root)
  accounts(root,db=>{
    db.exec("INSERT INTO versions VALUES ('P','R1'),('P','R2')")
    team(db,'P',roles)
  },true)
  prepare(root,true)
  const b64=v=>Buffer.from(v).toString('base64')
  function seal(p,token){
    const iv=nacl.randomBytes(24),keys=nacl.box.keyPair(),destination=p.destination??p.models[0].destination
    const input=Buffer.from(JSON.stringify({token,binding:p.binding,destination}))
    const cipher=nacl.box(input,iv,Buffer.from(p.publicKey,'base64'),keys.secretKey)
    return {wait:15,destination,sealed:{cipher:b64(cipher),iv:b64(iv),client:b64(keys.publicKey)}}
  }
  const {asrSettings}=await import('../pilot/live/asr.mjs')
  const asrToken=secret()
  accounts(root,db=>{
    const a=asrSettings(db,'a',{})
    const {sealed}=seal(a,asrToken)
    assert.throws(()=>asrSettings(db,'b',{sealed}))
    assert.throws(()=>asrSettings(db,'a',{token:asrToken}))
    assert.throws(()=>asrSettings(db,'a',{sealed:seal(profileFor(db,scope,'a'),asrToken).sealed}))
    assert.throws(()=>setAgent(db,scope,'a',{...seal(profileFor(db,scope,'a'),asrToken),sealed}))
    assert(asrSettings(db,'a',{sealed}).configured)
    assert(!asrSettings(db,'b',{}).configured)
    assert(!JSON.stringify(asrSettings(db,'a',{})).includes(asrToken))
    assert(!JSON.stringify(db.prepare('SELECT * FROM personal_asr').all()).includes(asrToken))
  })
  accounts(root,db=>{
    assert(asrSettings(db,'a',{}).configured)
    assert(!asrSettings(db,'a',{remove:true}).configured)
    assert.equal(db.prepare('SELECT count(*) n FROM personal_asr').get().n,0)
  })
  console.log('PASS · 个人 ASR 按工号隔离、拒绝明文和跨用途密文、保存不回显、移除后不留配置')
  const token=secret(),other=secret()
  const cfg=accounts(root,db=>{
    const reg=seal(profileFor(db,scope,'a'),token)
    setAgent(db,scope,'a',reg)
    assert.throws(()=>setAgent(db,v2,'a',reg))
    assert.throws(()=>setAgent(db,scope,'b',reg))
    setAgent(db,scope,'b',seal(profileFor(db,scope,'b'),other))
    assert.equal(forTest(db,scope,'b').token,other)
    assert.throws(()=>forTest(db,v2,'a'))
    assert(!JSON.stringify(profileFor(db,scope,'a')).includes(token))
    catalog({...target,endpoint:target.endpoint+'-new'})
    assert.throws(()=>forTest(db,scope,'a'))
    catalog()
    return forTest(db,scope,'a')
  })
  assert(!readFileSync(join(root,'accounts.sqlite')).includes(token))
  expected=token
  const item={text:'现行分页为每页二十条',source:'表格实现说明',topic:'display.page',value:'20',applies:'列表'}
  const req={role:'front',question:'表格如何分页',hits:{implementation:[{...item,sample:true,text:'演练样例'},item],norms:[]}}
  reply={citations:[2]}
  await assert.rejects(analyzeTask(cfg,req),/model_citation/)
  reply={citations:[1],answer:'模型额外返回的文字不应写入'}
  assert.deepEqual(await analyzeTask(cfg,req),[1])
  assert.deepEqual(await analyzeTask(cfg,{...req,hits:{implementation:[],norms:[]}}),[])
  await assert.rejects(analyzeTask(cfg,{...req,notice:true}),/lookup_only/)
  const {selectJob}=await import('../pilot/live/relay.mjs')
  touch(scope,'a','front')
  assert(online(scope,'a','front',15))
  for(const args of [[v2,'a','front'],[scope,'b','front'],[scope,'a','back']])assert(!online(...args,15))
  const q={question:req.question,role:'front',number:1,employeeNo:'a',topic:item.topic,page:'-',state:'open'}
  const s={scope,book:{sections:[{owner:'pm',revision:1,id:'REQ',consults:[q]}],sequence:0,journal:[]}}
  s.book.implementation={sample:false,revision:1,items:[{...item,level:'code'}]}
  const lookupTask=()=>tasks(s,roles,'a')[0]
  const key=lookupTask().key
  const now=Date.now()
  const prefs={offline:true,wait:15}
  s.dispatch={[key]:{born:now-20000}}
  touch(scope,'a','back')
  selectJob(s,roles,'a',prefs,{},now,0)
  assert(!lookupTask().leads)
  const realNow=Date.now
  Date.now=()=>now+20000
  try{
    selectJob(s,roles,'a',prefs,{},Date.now(),now)
    assert.equal(lookupTask().leads[0].text,item.text)
    assert.equal(lookupTask().state,'pending')
    s.book.implementation.revision++
    assert(!lookupTask().leads)
  }finally{Date.now=realNow}
  // Exercise the real polling loop, persistent task state and a loopback model.
  const {transact}=await import('../pilot/live/core.mjs')
  const {agentRunner}=await import('../pilot/live/background.mjs')
  const directory=join(home,'workspace')
  mkdirSync(directory)
  transact(directory,scope,(_,state)=>{state.book=s.book;state.dispatch=s.dispatch},true)
  const read=()=>transact(directory,scope,(_,state)=>({task:tasks(state,roles,'a')[0],book:state.book}))
  const until=async predicate=>{
    for(let i=0;i<110;i++){
      if(predicate())return
      await new Promise(done=>setTimeout(done,60))
    }
    throw Error('runner_timeout')
  }
  const runner=agentRunner(()=>directory)
  try{
    let requests=0
    onRequest=()=>{if(++requests===1)touch(scope,'a','*')}
    Date.now=()=>now+40000
    await until(()=>requests===1&&read().task.state==='pending')
    assert(!read().task.leads)
    Date.now=()=>now+60000
    await until(()=>read().task.leads?.length)
    assert.equal(requests,2)
    assert.equal(read().task.leads[0].text,item.text)
    assert.equal(read().task.state,'pending')
    assert.equal(read().book.journal.length,0)
    assert.equal(read().book.sections[0].consults[0].state,'open')
  }finally{runner.stop();Date.now=realNow;onRequest=null}
  console.log('PASS · 轮询实测，用户返回丢弃迟到结果，再次离线只附知识库依据')
  const job=lease(s,tasks(s,roles,'a')[0],'personal')
  const current=operate(null,s,roles,'a','front','session',['take','0'])
  assert.equal(current.step,'claimed')
  assert.throws(()=>attachResearch(s,roles,'a',job,'personal',[1]),/stale_task/)
  operate(null,s,roles,'a','front','session',['release',current.task.key,current.ticket])
  for(const actor of ['personal','offline']){
    const retry=lease(s,lookupTask(),actor)
    assert.throws(()=>finish(null,s,roles,'a','front',actor,['finish',key,retry.ticket,'fact',item.text,item.source],actor),/lookup_only/)
    assert.throws(()=>attachResearch(s,roles,'b',retry,actor,[1]),/stale_task/)
    assert.throws(()=>attachResearch(s,roles,'a',retry,actor,[3]),/model_citation/)
    attachResearch(s,roles,'a',retry,actor,[1])
    assert.equal(lookupTask().leads[0].source,item.source)
    assert.equal(lookupTask().state,'pending')
    assert.equal(q.state,'open')
    assert.deepEqual(handoffs(s,roles,'a'),[])
    assert.deepEqual(tasks(s,roles,'pm'),[])
    assert.equal(s.book.journal.length,0)
  }
  const host=operate(null,s,roles,'a','front','session',['take','0'])
  assert.equal(host.task.leads[0].text,item.text)
  operate(null,s,roles,'a','front','session',['finish',key,host.ticket,'fact',item.text,item.source])
  assert.equal(tasks(s,roles,'pm')[0].offline,false)
  accounts(root,db=>{
    const old=db.prepare("SELECT generation FROM personal_agents WHERE staff='a'").get().generation
    const ref=canvasAgent(db,scope,'a').ref
    setAgent(db,scope,'a',{manualOnly:true})
    assert(!profileFor(db,scope,'a').active)
    assert(!readyAgent(db,scope,'a',old))
    assert.equal(canvasAgent(db,scope,'a',ref).token,token)
    setAgent(db,scope,'a',{pause:true})
    assert(!canvasAgent(db,scope,'a',ref))
    assert(!readyAgent(db,scope,'a',old))
    setAgent(db,scope,'b',{remove:true})
    assert(!profileFor(db,scope,'b').configured)
    team(db,'P',{...roles,front:[]},true)
    assert(!profileFor(db,scope,'a').configured)
  })
  console.log('PASS · 个人密钥隔离、改址停用、资料引用、跨角色在线抑制、在线抢回、离线只附资料、仅在线回填、暂停撤权')
}finally{
  server.close()
  rmSync(home,{recursive:true,force:true})
}
