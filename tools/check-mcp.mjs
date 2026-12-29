// Standalone regression suite. Never read the operator's installation.
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'node:http'
const home=mkdtempSync(join(tmpdir(),'patrol-mcp-'))
process.env.PATROL21_HOME=home
const {root,hash}=await import('../pilot/live/common.mjs')
const {accounts,team}=await import('../pilot/live/accounts.mjs')
const {prepare}=await import('../pilot/live/directory.mjs')
const {remote,keyAction}=await import('../pilot/live/remote.mjs')
const {routes}=await import('../pilot/live/routing.mjs')
const server=createServer()
try{
  mkdirSync(root)
  const roster={product:['001'],front:['002'],back:[]}
  const dbRun=fn=>accounts(root,fn)
  accounts(root,db=>{
    db.exec(`INSERT INTO versions VALUES ('P','R1'),('P','R2'),('Q','R1');
      CREATE TABLE mcp_keys(fp TEXT PRIMARY KEY,staff TEXT,project TEXT,version TEXT,issued INTEGER,nonce TEXT);
      INSERT INTO mcp_keys VALUES ('old','001','P','R1',1,'old');
      INSERT INTO sessions VALUES ('old','001',9007199254740991);`)
    team(db,'P',roster)
    team(db,'Q',{product:[],back:['001'],front:[]})
  },true)
  prepare(root,true)
  assert.equal(dbRun(db=>db.prepare('SELECT count(*) n FROM sessions').get().n),0)
  const key=(action,id='001')=>dbRun(db=>keyAction(db,'key_'+action,id)).key
  const first=key('issue'),other=key('issue','002')
  assert.equal(key('issue'),first)
  prepare(root,true)
  assert.equal(key('read'),first)
  assert.notEqual(first,other)
  const repository='git.example/group/App'
  const map=['R1','R2'].flatMap(projectVersion=>['main','release/'+projectVersion].map(branch=>({repository,branch,projectVersion})))
  dbRun(db=>routes(db,'P',map))
  assert.throws(()=>dbRun(db=>routes(db,'P',[{...map[0],repository:'https://user:pass@host/path'}])))
  assert.equal(dbRun(db=>routes(db,'P')).length,4)
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  const base='http://127.0.0.1:'+server.address().port
  const calls=[]
  server.on('request',remote(base,(_,scope,payload)=>{
    calls.push([scope,payload])
    return {...scope}
  },'{}',s=>({title:s.projectNo,sections:[{id:'REQ-1'}],boards:s.projectVersion==='R2'?[{id:'B',prototype:{title:'批量导出'}}]:[]})))
  async function call(args={},op='next',token=first){
    const r=await fetch(base+'/mcp',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json, text/event-stream'},
      body:JSON.stringify({id:1,jsonrpc:'2.0',method:'tools/call',params:{name:'patrol_'+op,arguments:args}})})
    if(!r.ok)return r.status
    const {result,error}=await r.json()
    if(error)throw Error(error.message)
    const text=result.content[0].text
    return text.startsWith('{')?JSON.parse(text):text
  }
  for(const method of ['initialize','tools/list']){
    const res=await fetch(base+'/mcp',{method:'POST',headers:{authorization:'Bearer '+first,'content-type':'application/json',accept:'application/json, text/event-stream'},
      body:JSON.stringify({id:1,jsonrpc:'2.0',method,params:{}})})
    const {result}=await res.json()
    assert.match(result.instructions??result.tools.find(t=>t.name==='patrol_next').description,/remote\.origin\.url/)
  }
  assert.equal((await call()).candidates.length,3)
  assert.equal((await call()).neededHint,'repository')
  assert.equal((await call({repository})).neededHint,'branch')
  assert.equal((await call({repository:'https://GIT.example/group/App.git',branch:'release/R2'},'resolve')).projectVersion,'R2')
  assert.equal((await call({repository,branch:'main'})).neededHint,undefined)
  const named=map.map(r=>({...r,alias:'巡检服务'}))
  dbRun(db=>routes(db,'P',named))
  assert.equal(dbRun(db=>routes(db,'P'))[0].alias,'巡检服务')
  assert.throws(()=>dbRun(db=>routes(db,'P',[...named,{...named[0],repository:'git.example/other'}])),/duplicate_repository_alias/)
  assert.equal((await call({repositoryAlias:'巡检服务'})).status,'needs_choice')
  assert.equal((await call({repositoryAlias:'巡检服务',branch:'release/R2'},'resolve')).projectVersion,'R2')
  assert.equal((await call({repositoryAlias:'巡检服务',repository:'git.example/unrelated'})).status,'no_match')
  assert.equal((await call({repositoryAlias:'不存在'})).status,'no_match')
  dbRun(db=>routes(db,'P',map))
  assert.equal((await call({},'next',other)).candidates.length,2)
  assert.equal((await call({title:'P'})).status,'needs_choice')
  assert.equal((await call({requirementId:'REQ-1'})).status,'needs_choice')
  assert.equal((await call({projectNo:'Q'},'next',other)).status,'no_match')
  const h={repository:'git@GIT.example:group/App.git',branch:'refs/heads/release/R1'}
  assert.equal((await call({...h,projectVersion:'R2'})).status,'no_match')
  assert.equal((await call({...h,branch:'feature/demo'})).status,'needs_choice')
  assert.equal((await call({...h,repository:'git.example/other/App'})).status,'needs_choice')
  assert.equal(calls.length,0)
  const a=await call(h),b=await call({title:'批量导出'}),q=await call({projectNo:'Q'})
  assert.equal(a.projectVersion,'R1')
  assert.equal(b.projectVersion,'R2')
  assert.equal(b.requirementId,'B')
  assert.deepEqual(q.availableRoles,['back'])
  assert.equal((await call({requirementId:'B'})).projectVersion,'R2')
  assert.equal((await call({...h,repository:'https://git.example/group/App.git'})).projectVersion,'R1')
  const amb={repository,branch:'main',workspaceId:hash('a')}
  assert.equal((await call(amb)).status,'needs_choice')
  assert.equal((await call({...amb,choice:'P/R2'})).projectVersion,'R2')
  assert.equal((await call(amb)).matchedBy,'workspace')
  assert.equal((await call({...amb,workspaceId:hash('b')})).status,'needs_choice')
  assert.equal((await call({...amb,branch:'release/R1'})).projectVersion,'R1')
  assert.equal((await call(amb,'next',other)).status,'needs_choice')
  const read=contextId=>call({contextId,query:'test'},'lookup')
  assert.deepEqual((await Promise.all([read(a.contextId),read(b.contextId),read(q.contextId)])).map(x=>x.projectNo+x.projectVersion),['PR1','PR2','QR1'])
  assert.deepEqual(calls.at(-1)[1].args,['lookup','test'])
  const count=calls.length
  assert.match(await call({contextId:a.contextId},'next',other),/stale_context/)
  assert.match(await call({contextId:a.contextId,projectNo:'Q'}),/mixed_context/)
  assert.match(await call({id:'REQ-1'},'live'),/contextId/)
  assert.match(await call({id:'REQ-1',contextId:q.contextId},'live'),/未授权/)
  assert.equal(calls.length,count)
  dbRun(db=>routes(db,'Q',[{repository:'git.example/other',branch:'main',projectVersion:'R1'}]))
  assert.equal((await read(a.contextId)).projectVersion,'R1')
  dbRun(db=>routes(db,'P',map.slice(1)))
  assert.match(await read(a.contextId),/stale_context/)
  assert.equal((await read(b.contextId)).projectVersion,'R2')
  dbRun(db=>team(db,'P',{...roster,product:[]},true))
  assert.match(await read(b.contextId),/stale_context/)
  assert.equal((await read(q.contextId)).projectNo,'Q')
  dbRun(db=>team(db,'P',roster,true))
  assert.match(await read(b.contextId),/stale_context/)
  assert.equal(key('read'),first)
  const renewed=key('reset')
  assert.equal(await call(),401)
  assert.match(await call({contextId:q.contextId},'next',renewed),/stale_context/)
  key('revoke')
  assert.throws(()=>key('read'),/key_missing/)
  assert.equal(await call({},'next',renewed),401)
  dbRun(db=>team(db,'P',{...roster,front:[]},true))
  dbRun(db=>team(db,'P',roster,true))
  assert.equal(await call({},'next',other),401)
  console.log('PASS · v4.1 migration, personal key, Git, no-repo PRD, explicit choice, isolation, roles, concurrency, stale contexts and revocation')
}finally{
  server.close()
  server.closeAllConnections()
  rmSync(home,{recursive:true,force:true})
}
