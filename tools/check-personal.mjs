import {mkdtempSync,rmSync,realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
// Use only disposable random credentials against a loopback stub. No user configuration.
export async function checkPersonal(base){
  const {writeFileSync,mkdirSync}=await import('node:fs')
  const {once}=await import('node:events')
  const {createServer}=await import('node:http')
  const {default:assert}=await import('node:assert/strict')
  const {setTimeout:delay}=await import('node:timers/promises')
  const {secret,transact,scopeOf}=await import('../pilot/live/core.mjs')
  const {accounts,team}=await import('../pilot/live/accounts.mjs')
  const {prepare}=await import('../pilot/live/directory.mjs')
  const {configure,loadCatalog,profile,personal}=await import('../pilot/live/personal.mjs')
  const {coordinator}=await import('../pilot/live/coordinator.mjs')
  const {planVoice}=await import('../pilot/live/split.mjs')
  const {mode}=await import('../pilot/live/auto-edit.mjs')
  const scope=scopeOf('DEMO','R1'),marks=[0,1,2].map(i=>({event:'mark',ms:i*3000}))
  assert.deepEqual(planVoice('第二处 权限核对。第一处 改名。第三处 调整字号。',marks).map(t=>t.text),['改名。','权限核对。','调整字号。'])
  assert.deepEqual(planVoice('说得不完整',marks).map(t=>t.text),['','',''])
  assert.equal(planVoice('请核对权限。调整字号。',[]).length,2)
  const keys=[secret(),secret()],models=['sandbox-A','sandbox-B'],observed=[]
  let notifySent,notifyClosed
  const sent=new Promise(resolve=>{notifySent=resolve})
  const closed=new Promise(resolve=>{notifyClosed=resolve})
  const mock=createServer(async(req,res)=>{
    let body=''
    for await(const part of req)body+=part
    const {model,messages}=JSON.parse(body)
    const {text,prototype}=JSON.parse(messages[1].content)
    if(prototype){
      assert.equal(req.headers.authorization,'Bearer '+keys[0])
      if(prototype.pages)prototype.title='新流程'
      else{prototype.title='新标题';prototype.actions=[]}
      res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(prototype)}}]}))
      return
    }
    const i=models.indexOf(model)
    observed.push({i,ok:i>=0&&req.headers.authorization==='Bearer '+keys[i],text})
    if(text==='in-flight'){
      res.once('close',()=>notifyClosed())
      notifySent()
      return
    }
    if(text==='slow')await delay(260)
    if(text==='busy')res.writeHead(429)
    const reply=text==='bad'?{role:'front',member:'forced'}:{role:i?'back':'front'}
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(reply)}}]}))
  })
  mock.listen(0,'127.0.0.1');await once(mock,'listening')
  const root=join(base,'coordinator'),space=()=>root,catalog=join(root,'catalog.json')
  mkdirSync(root)
  const prev=process.env.PATROL_MODEL_CATALOG
  let worker
  try{
    writeFileSync(catalog,JSON.stringify(models.map(model=>({model,endpoint:'http://127.0.0.1:'+mock.address().port,scopes:['DEMO/R1','DEMO/R2']}))))
    process.env.PATROL_MODEL_CATALOG=catalog
    loadCatalog(root)
    const people=['001','002','003'],ids=people.map(()=>secret())
    accounts(root,db=>{
      db.exec("INSERT INTO versions VALUES ('DEMO','R1')")
      team(db,'DEMO',{product:people,front:['F'],back:['B']})
      people.forEach((id,i)=>db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(ids[i],id,Date.now()+60000))
    },true)
    prepare(root,false)
    for(const [i,model] of models.entries()){
      const value=configure(scope,people[i],{model,token:keys[i]})
      assert.equal(value.selected,model)
      assert(!JSON.stringify(value).includes(keys[i]))
    }
    assert.throws(()=>configure(scope,people[0],{model:models[0],owner:people[1],token:keys[0]}))
    assert.equal(mode(scope,'003'),'local')
    assert.equal(personal(scopeOf('DEMO','R2'),'001'),undefined)
    const {studioAction}=await import('../pilot/live/studio-server.mjs')
    const {hash}=await import('../pilot/live/core.mjs')
    const sample={title:'流程',note:'测试',pages:[{id:'one',type:'result',title:'首页',hint:'演示',actions:[{op:'restart',label:'返回'}]}]}
    const one={prototype:sample}
    const generate=page=>studioAction({book:{}},null,one,null,people[0],scope,
      {studio:'generate',page,stamp:hash(one).slice(0,20),blocks:['heading'],brief:'重新设计'})()
    const local=await generate('one')
    assert.equal(local.spec.pages[0].title,'新标题')
    assert.deepEqual(local.spec.pages[0].actions,sample.pages[0].actions)
    assert.equal((await generate('*')).spec.title,'新流程')
    assert.equal(sample.title,'流程')
    console.log('PASS · 个人模型局部与整体候选，生成不落版（仅本地模拟接口）')
    worker=coordinator(root,space)
    const create=(s,i,text)=>{
      const n={number:1,text,title:'走查',anchor:'选择',work:{state:'ready',seq:1,thread:[]}}
      const row={id:text,owner:people[i],prototype:{version:1,comments:[n]}}
      s.book.boards.push(row);worker.schedule(s,row,ids[i],n)
    }
    transact(root,scope,(_,s)=>{
      s.book={boards:[],sections:[]}
      create(s,0,'slow');create(s,1,'quick');create(s,2,'no-profile');create(s,1,'bad');create(s,1,'busy')
    },true)
    worker.stop()
    worker=coordinator(root,space);worker.recover()
    const status=()=>transact(root,scope,(_,s)=>s.book.boards.map(b=>b.prototype.comments[0].work))
    const until=async predicate=>{
      for(let i=0;i<200;i++){if(predicate())return;await delay(20)}
      throw Error('personal_test_timeout')
    }
    await until(()=>status()[1].state==='waiting')
    assert.equal(status()[0].state,'routing')
    await until(()=>!status().some(n=>n.state==='routing'))
    assert.deepEqual(status().map(t=>t.member??t.state),['F','B','ready','ready','ready'])
    assert.equal(observed.length,4)
    assert(observed.every(t=>t.ok&&t.i===(t.text==='slow'?0:1)))
    for(const queued of [false,true]){
      if(queued){
        configure(scope,'001',{model:models[0],token:keys[0]})
        accounts(root,db=>db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(ids[1],people[1],Date.now()+60000))
      }
      const suffix=queued?'-queued':''
      transact(root,scope,(_,s)=>{create(s,0,'removed'+suffix);create(s,1,'logged-out'+suffix)})
      // Test both immediate revocation and the boundary after dequeue.
      if(queued)await new Promise(resolve=>setImmediate(resolve))
      configure(scope,'001',{remove:true})
      accounts(root,db=>db.prepare('DELETE FROM sessions WHERE fingerprint=?').run(ids[1]))
      await until(()=>!status().some(n=>n.state==='routing'))
      assert.equal(observed.length,4,JSON.stringify(observed.map(v=>v.text)))
      assert.deepEqual(status().slice(-2).map(n=>n.state),['ready','ready'])
      assert.equal(profile(scope,'001').selected,null)
    }
    // A dispatched request cannot be unsent. Cancel the waiting transport
    // on revocation and leave the point with the product owner.
    configure(scope,'001',{model:models[0],token:keys[0]})
    transact(root,scope,(_,s)=>create(s,0,'in-flight'))
    const timeout=AbortSignal.timeout(4000)
    const deadline=new Promise((_,reject)=>timeout.addEventListener('abort',()=>reject(Error('cancellation_timeout'))))
    await Promise.race([sent,deadline])
    configure(scope,'001',{remove:true})
    worker.recheck()
    await Promise.race([closed,deadline])
    assert.equal(status().at(-1).state,'ready')
    assert.equal(observed.filter(v=>v.text==='in-flight').length,1)
    const stored=transact(root,scope,(_,s)=>JSON.stringify(s))
    assert(keys.every(k=>!stored.includes(k)))
    console.log('PASS · 语音拆分、双工号独立模型与凭据、慢请求并行、恢复、限流与撤销（仅本地模拟接口）')
  }finally{
    worker?.stop();mock.close();mock.closeAllConnections()
    if(prev===undefined)delete process.env.PATROL_MODEL_CATALOG
    else process.env.PATROL_MODEL_CATALOG=prev
  }
}

if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
  const base=mkdtempSync(join(tmpdir(),'巡检 Agent 个人配置 '))
  try{await checkPersonal(base)}finally{rmSync(base,{recursive:true,force:true})}
}
