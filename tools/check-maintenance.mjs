// Disposable real Git commits, in-process service transactions and push payloads.
// No network or persistent Git settings required.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Readable} from 'node:stream'
const home=mkdtempSync(join(tmpdir(),'patrol-maintenance-'))
process.env.PATROL21_HOME=home
try{
  const {accounts}=await import('../pilot/live/accounts.mjs')
  const {prepare}=await import('../pilot/live/directory.mjs')
  const {root,hash,transact,secret}=await import('../pilot/live/core.mjs')
  const {control,admins,capture,sync,retire,captureInfo}=await import('../pilot/live/control.mjs')
  const {gitPush}=await import('../pilot/live/git-push.mjs')
  const {lookup,evidence,inspect}=await import('../pilot/live/knowledge.mjs')
  const scope={projectNo:'P',projectVersion:'R1'}
  mkdirSync(join(root,'projects'),{recursive:true})
  accounts(root,()=>{},true);prepare(root,true);admins('001')
  const auth=f=>accounts(root,f)
  const call=(op,input={},employeeNo='001')=>auth(db=>control(db,{employeeNo,projects:[{projectNo:'P',roles:['back'],versions:['R1']}]},{...scope,op,...input}))
  const act=fn=>auth(db=>transact(join(root,'projects',hash(scope)),scope,(_,s)=>fn(db,s)))
  call('create',{title:'上下文联调',existing:false})
  call('team',{stamp:call('read').config.stamp,roster:{pm:['001'],back:['002'],product:[],front:[],ui:[],devtest:[]}})
  const repo='git.example/team/app'
  call('routes',{stamp:call('read').config.stamp,rows:['main','minor'].map(branch=>({repository:repo,projectVersion:'R1',branch}))})
  const dir=join(home,'repo')
  mkdirSync(dir)
  const git=(...args)=>execFileSync('git',['-c','user.name=Demo','-c','user.email=demo@example.invalid','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null',...args],
    {cwd:dir,encoding:'utf8',env:{...process.env,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}}).trim()
  git('init','-q','-b','main')
  const commit=()=>{
    git('add','-A');git('commit','-qm','test')
    return git('rev-parse','HEAD')
  }
  writeFileSync(join(dir,'list.ts'),'export const size=20')
  writeFileSync(join(dir,'time.ts'),'export const timeout=10')
  const a=commit()
  const page={topic:'display.pageSize',path:'list.ts#size',level:'code',applies:'普通列表',value:'20',text:'每页 20 条'}
  const time={...page,path:'time.ts#timeout',topic:'technical.timeout',text:'请求超时 10 秒',value:'10'}
  const put=(base,head,items,branch='main')=>act((db,s)=>capture(db,s,'002','back',['capture',String(base),repo,branch,head,JSON.stringify(items)]))
  const get=()=>act((db,s)=>captureInfo(db,scope,'002','back',s.book))
  const change=(base,old,next,topics,role='back')=>act((db,s)=>sync(db,s,'002',role,['sync',String(base),repo,'main',old,next,JSON.stringify(topics)]))
  assert.equal(put(0,a,[page,time]).revision,1)
  assert.throws(()=>put(1,a,[page],'minor'),/source_conflict/)
  act((_,s)=>s.book.sections=[page,time].map((p,i)=>({id:'R'+i,revision:1,assignments:{},confirmed:true,decisions:[{topic:p.topic,status:'confirmed'}]})))
  writeFileSync(join(dir,'readme.md'),'documentation')
  const b=commit()
  assert.throws(()=>change(1,a,b,[],'front'),/capture_denied/)
  assert.throws(()=>change(1,a,b,['technical.notTracked']),/invalid_evidence/)
  assert.equal(change(1,a,b,[]).revision,1)
  assert.equal(put(1,b,[page]).step,'unchanged')
  writeFileSync(join(dir,'list.ts'),'export const size=30')
  const c=commit()
  const paths=git('diff','--name-only','--no-renames',b,c).split('\n')
  const touched=get().sources[0].tracked.filter(r=>paths.includes(r.path.split('#')[0])).map(r=>r.topic)
  const delta=change(1,b,c,touched)
  assert.deepEqual(delta.pending,[page.topic])
  assert.deepEqual(delta.touched.map(r=>r.id),['R0'])
  assert.equal(change(1,b,c,touched).step,'unchanged')
  assert.throws(()=>change(2,c,b,[]),/stale_head/)
  assert.throws(()=>put(2,b,[page]),/stale_head/)
  assert.throws(()=>put(2,c,[page],'minor'),/source_conflict/)
  act((_,s)=>{
    assert.equal(evidence(s.book,page.topic).length,0)
    assert.equal(lookup(s.book,'分页').hits.implementation.length,0)
    assert.equal(evidence(s.book,time.topic).length,1)
    assert.equal(s.book.sections[1].confirmed,true)
  })
  assert.equal(put(2,c,[{...page,text:'每页 30 条',value:'30'}]).revision,3)
  assert.equal(get().sources[0].pending.length,0)
  console.log('PASS · 真实 Git 提交，无关改动不升版、定向失效、已确认需求复核、补采、权限及分支隔离')
  const config=join(home,'hooks.json'),token=secret()
  writeFileSync(config,JSON.stringify([{...scope,repository:repo,branch:'main',token}]))
  const push=gitPush(config)
  const send=(before,after,extra={},key=token)=>{
    const data={object_kind:'push',ref:'refs/heads/main',project:{git_http_url:'https://'+repo+'.git'},before,after,total_commits_count:1,
      commits:[{id:after,added:[],removed:['time.ts'],modified:[],message:'never store this'}],...extra}
    const req=Readable.from([Buffer.from(JSON.stringify(data))])
    req.headers={'x-gitlab-event':'Push Hook','x-gitlab-token':key}
    return push(req)
  }
  rmSync(join(dir,'time.ts'))
  const d=commit()
  await assert.rejects(send(c,d,{},secret()),/forbidden/)
  assert.equal((await send(c,d,{ref:'refs/heads/dev'})).step,'ignored')
  await assert.rejects(send(c,d,{project:{web_url:'https://other.example/team/app'}}),/unmapped_source/)
  assert.equal((await send(c,d)).pending,1)
  assert.equal((await send(c,d)).step,'unchanged')
  assert.equal(get().sources[0].tracked.length,1)
  const drop=topic=>act((db,s)=>retire(db,s,'002','back',['retire','4',repo,'main',d,JSON.stringify([topic])]))
  assert.throws(()=>drop(page.topic),/invalid_evidence/)
  assert.equal(drop(time.topic).step,'retired')
  assert.equal(get().sources[0].pending.length,0)
  writeFileSync(join(dir,'readme.md'),'new content')
  const e=commit()
  assert.equal((await send(d,e,{total_commits_count:24})).pending,1)
  assert.equal((await send(c,d)).step,'unchanged')
  assert.equal(get().sources[0].head,e)
  assert(!JSON.stringify(call('read')).includes('never store this'))
  await send(e,'0'.repeat(40),{commits:[],total_commits_count:0})
  assert.throws(()=>put(5,e,[page]),/stale_head/)
  console.log('PASS · 推送鉴权、重复及乱序投递、文件删除、截断回退、删除分支后禁止旧回写')
  const md=(id,document)=>({topic:'technical.'+id,source:id+'.md',text:'项目约定',format:'markdown',level:'reference',value:id,applies:'当前版本',document})
  const body='# 规范\n'+'通用业务介绍。'.repeat(250)+'\n## 交互\n普通列表默认每页 20 条。\n```\n每页 60 条\n```\n默认每页 50 条？\n文件保留 30 天。'
  const lead=md('rules',body)
  const norms=items=>({base:call('read').norms?.revision??0,lib:'norms',items,baseline:'正式资料'})
  call('publish',norms([lead,md('copy',body),md('other','另一文档每页 40 条。')]))
  const read=call('read')
  assert.equal(read.knowledge.index.duplicates.length,1)
  assert.equal(read.knowledge.index.conflicts,2)
  assert.equal(read.knowledge.index.suggestions.length,3)
  assert.equal(read.knowledge.pinned.length,0)
  const hit=act((_,s)=>lookup(s.book,'列表分页大小').hits.norms[0])
  assert.equal(hit.passage.from,3)
  assert(!('document' in hit))
  const adopt={base:1,implementationRevision:read.implementation.revision,id:lead.topic,library:'norms',line:4,applies:'普通列表'}
  assert.throws(()=>call('adopt',adopt),/stale_library/)
  call('publish',norms([lead]))
  assert.throws(()=>call('adopt',adopt),/stale_library/)
  assert.throws(()=>call('adopt',{...adopt,base:2},'002'),/no_access/)
  call('adopt',{...adopt,base:2})
  assert.equal(call('read').knowledge.pinned[0].value,'20')
  assert.equal(inspect({}).index.suggestions.length,0)
  assert.equal(lookup({},'分页').hits.norms.length,0)
  console.log('PASS · 长文分段检索、行号、重复与冲突、代码块排除、授权发布、跨版本隔离')
}finally{rmSync(home,{recursive:true,force:true})}
