// This drives only the packaged tools in temporary homes. No model or native session.
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,mkdirSync,readFileSync,realpathSync,rmSync,existsSync,renameSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const here=fileURLToPath(new URL('..',import.meta.url))
const {directoryConfig}=await import('../pilot/live/directory.mjs')
assert.equal(new URL(directoryConfig(join(here,'directory.example.json')).url).protocol,'ldap:')
console.log('PASS · LDAP 目录示例')
const {checkRuntime}=await import('../pilot/projects/runtime.mjs')
checkRuntime()
const tmp=realpathSync(mkdtempSync(join(tmpdir(),'巡检 Agent 20 ')))
const A=join(tmp,'A'),B=join(tmp,'B'),C=join(tmp,'C')
mkdirSync(A);mkdirSync(B);mkdirSync(C)
const proc=promisify(execFile)
const env=home=>({...process.env,PATROL_EDIT_CONFIG:'',PATROL_MODEL_CATALOG:'',PATROL_ASR_ADAPTER:'',PATROL21_HOME:home})
const main=join(here,'run.mjs')
async function raw(home,script,args,fail){
  let out
  try{out=await proc(process.execPath,[script,...args],{cwd:home,env:env(home),windowsHide:true,timeout:20000})}
  catch(e){if(fail&&e.stderr?.includes('STOP · '+fail))return;throw Error(args[0]+' '+(e.stderr||e.code))}
  assert(!fail,'unexpected success '+args[0])
  return JSON.parse(out.stdout)
}
const a=(...args)=>raw(A,main,args)
const b=(...args)=>raw(B,main,args)
const scope=['BASE-001','R2']
let started=false
try{
  await (await import('./check-personal.mjs')).checkPersonal(tmp)
  const portProbe=createServer()
  portProbe.listen(0,'127.0.0.1');await once(portProbe,'listening')
  const port=String(portProbe.address().port)
  await new Promise(r=>portProbe.close(r))
  await a('init','127.0.0.1',port)
  assert.equal((await a('up')).status,'Hub READY')
  started=true
  assert.equal((await a('health')).url,'http://127.0.0.1:'+port)
  assert(!existsSync(join(A,'.patrol-agents-21','hub.key')))
  assert(!existsSync(join(A,'.patrol-agents-21','hub.crt')))
  console.log('PASS · HTTP 回环免证书启动与健康检查')
  const id='000731',second='731',project=scope[0]
  await a('add',...scope)
  const single=await a('solo',project,id)
  assert.equal(single.people,1)
  assert.deepEqual(Object.values(single.roles),[[id],[id],[id],[id],[id],[]])
  const roster=join(tmp,'roster.json')
  const setTeam=(name,body)=>{
    writeFileSync(roster,JSON.stringify(body))
    return a('replace-team',name,roster)
  }
  await raw(A,main,['solo',project,second],'team_exists')
  const {inviteFile}=await a('issue',id)
  await raw(B,main,['login',second,inviteFile],'invalid_invitation')
  assert.equal((await b('login',id,inviteFile)).employeeNo,id)
  await raw(C,main,['login',id,inviteFile],'invalid_invitation')
  assert.equal(Object.keys((await b('folders',...scope)).folders).length,4)
  const secondLogin=(await a('issue',second)).inviteFile
  await raw(C,main,['login',second,secondLogin])
  await raw(C,main,['folders',...scope],'no_access')
  const roster2={...single.roles,front:[id,second]}
  assert.equal((await setTeam(project,roster2)).people,2)
  const colleague=(await raw(C,main,['folders',...scope])).folders
  assert.deepEqual(Object.keys(colleague),['front'])
  const {folders}=await b('folders',...scope)
  assert.equal(Object.keys(folders).length,4)
  console.log('PASS · 同 IP 不同工号、前导零、一次登录、单人团队与多人团队和邀请防重放')
  const entry=role=>join(folders[role],'role.mjs')
  const cli=(role,...args)=>raw(B,entry(role),args)
  const reject=(role,err,...args)=>raw(B,entry(role),args,err)
  const product=(...args)=>cli('product',...args)
  const rpc=async(role,method,params={},fail=false)=>{
    const msgs=[{id:1,method:'initialize',params:{protocolVersion:'2025-06-18'}},{method:'notifications/initialized'},{id:2,method:'tools/list'},
      {id:3,method:'tools/call',params:{name:'patrol_'+method,arguments:params}}]
    const child=proc(process.execPath,[entry(role),'mcp'],{cwd:B,env:env(B),timeout:10000})
    child.child.stdin.end(msgs.map(m=>JSON.stringify({jsonrpc:'2.0',...m})).join('\n')+'\n')
    const {stdout}=await child
    const [,list,call]=stdout.trim().split('\n').map(JSON.parse)
    assert.equal(list.result.tools.some(t=>t.name==='patrol_publish'),role==='product')
    assert.equal(!!call.result.isError,fail)
    return fail?call.result.content[0].text:JSON.parse(call.result.content[0].text)
  }
  assert.match(await rpc('front','publish',{},true),/wrong_role/)
  assert.match(await rpc('product','submit',{},true),/wrong_role/)
  assert.equal((await cli('qa','next')).step,'waiting')
  assert.equal((await product('intake','巡检记录需要支持批量导出')).step,'locate')
  assert.equal((await product('locate','告警批量导出')).field,'scope')
  await reject('product','wrong_question','answer','format','JSON')
  await product('answer','scope','本页勾选')
  await product('answer','format','JSON')
  const draft=['fallback','按产品原话批量导出告警','只包含本页已选告警','导出 JSON 并且无权限的访客不能导出']
  const first=await product('draft',...draft)
  assert.equal((await rpc('product','next')).ticket,first.ticket)
  const ready=await product('draft',...draft)
  await reject('product','confirmation_required','publish',first.ticket)
  await product('publish',ready.ticket)
  const other=['BASE-001','R3']
  await a('add',...other)
  const f2=(await b('folders',...other)).folders
  assert.equal((await raw(B,join(f2.front,'role.mjs'),['next'])).step,'waiting')
  const ops=['OPS-002','R2']
  await a('add',...ops)
  await raw(B,main,['folders',...ops],'no_access')
  await setTeam(ops[0],{product:[id],front:[id],back:[],qa:[]})
  const f3=(await b('folders',...ops)).folders
  assert.deepEqual(Object.keys(f3),['front','product'])
  const mine=(await b('whoami')).projects
  assert.equal(mine.length,2)
  assert.deepEqual(mine[0].versions,['R2','R3'])
  const pl3=(...cmd)=>raw(B,join(f3.product,'role.mjs'),cmd)
  await pl3('intake','巡检时需要批量导出告警')
  await pl3('answer','scope','本页勾选')
  await pl3('answer','format','CSV')
  const previous=await pl3('draft','fallback',draft[1],draft[2],'可以导出为 CSV')
  assert.equal((await pl3('correct','format','JSON')).step,'draft')
  await raw(B,join(f3.product,'role.mjs'),['publish',previous.ticket],'confirmation_required')
  const generated=JSON.parse(readFileSync(join(f3.front,'mcp.fragment.json'),'utf8'))
  const template=Object.values(generated.mcpServers)[0]
  assert.equal(template.args[0],join(f3.front,'role.mjs'))
  assert.equal(template.args[1],'mcp')
  assert(readFileSync(join(f3.front,'PROMPT.md'),'utf8').includes('OPS-002 / R2'))
  const {hash,load}=await import('../pilot/live/core.mjs')
  const {post}=await import('../pilot/field/wire.mjs')
  const authFile=home=>join(home,'.patrol-agents-21','account.json')
  const cfg=load(authFile(C))
  const scoped={...cfg,scope:{projectNo:project,projectVersion:'R2'}}
  await assert.rejects(post({...cfg,scope:{projectNo:'BASE-001',projectVersion:'R15'}},'requirement',{role:'front',args:['next']}),/no_access/)
  await assert.rejects(post({...cfg,scope:{projectNo:'OPS-002',projectVersion:'R2'}},'requirement',{role:'front',args:['next']}),/no_access/)
  await assert.rejects(post(scoped,'requirement',{role:'product',args:['next']}),/unauthorized/)
  await assert.rejects(post(scoped,'requirement',{role:'front',employeeNo:id,args:['next']}),/unauthorized/)
  if(process.argv.includes('--roam')){
    const {addresses}=await import('../pilot/live/server.mjs')
    const {request}=await import(cfg.url.startsWith('http:')?'node:http':'node:https')
    const alternate=addresses().find(ip=>!ip.startsWith('127.'))
    assert(alternate,'no alternate source on this machine')
    const query=(localAddress,sessionKey)=>new Promise((resolve,reject)=>{
      const req=request(cfg.url+'/v1/requirement',{localAddress,method:'POST',ca:cfg.ca,agent:false,
        signal:AbortSignal.timeout(6000),headers:{'content-type':'application/json',authorization:'Bearer '+sessionKey,
        'x-patrol-scope':hash(scoped.scope),'x-collab-route':'cli'}},res=>{
        assert.equal(res.socket.localAddress,localAddress)
        let raw=''
        res.on('data',d=>raw+=d)
        res.on('end',()=>resolve(JSON.parse(raw)))
      })
      req.on('error',reject)
      req.end(JSON.stringify({...scoped.scope,payload:{role:'front',args:['next']}}))
    })
    const before=await query('127.0.0.1',cfg.token)
    assert.equal(before.employeeNo,second)
    assert.equal((await query(alternate,cfg.token)).ticket,before.ticket)
    assert.equal((await query('127.0.0.1','x'.repeat(43))).error,'login_required')
    console.log('PASS · 同一登录从两个来源地址访问本机 HTTPS，任务不变，旧地址无凭据被拒绝')
  }
  console.log('PASS · 工号跨项目分权、版本继承、禁止冒用身份、产品澄清和旧稿拒绝')
  const task=await rpc('front','next')
  const back=await cli('back','next')
  const secondTask=await raw(C,join(colleague.front,'role.mjs'),['next'])
  assert.notEqual(secondTask.ticket,task.ticket)
  await raw(C,join(colleague.front,'role.mjs'),['submit',task.ticket,'selection','match','selection 只筛选当前页'],'stale_or_unread')
  assert.equal(task.step,'submit')
  await reject('front','stale_or_unread','submit',back.ticket,'selection','match','selection 只保留当前页勾选')
  await reject('front','evidence_required','submit',task.ticket,'bogus','match','bogus 不是有效函数')
  const ans=[back.ticket,'exportRows','match','exportRows 限制访问角色并且检查编号数量']
  assert.equal((await cli('back','submit',...ans)).step,'recorded')
  assert.equal((await cli('back','submit',...ans)).step,'replayed')
  assert.equal((await rpc('qa','next')).step,'waiting')
  await a('down');started=false
  await new Promise(r=>setTimeout(r,350))
  await reject('front','hub_unavailable','next')
  await a('up');started=true
  const submit=(t,symbol,analysis,prediction='match')=>({ticket:t.ticket,symbol,prediction,analysis})
  const answer=submit(task,'selection','selection 仅筛选当前页选中的编号')
  assert.equal((await rpc('front','next')).ticket,task.ticket)
  assert.equal((await rpc('front','submit',answer)).step,'recorded')
  const qa=async()=>{
    for(let i=0;i<2;i++){
      const t=await rpc('qa','next')
      assert.equal(t.step,'submit')
      const fn=t.symbols[0]
      await rpc('qa','submit',submit(t,fn,fn+' 需要结合权限和选中范围核实边界'))
    }
    assert.equal((await rpc('qa','next')).step,'quiet')
  }
  await qa()
  const done=await product('next')
  assert.equal(done.step,'summarize')
  await reject('product','score_required','summarize',done.ticket,'不应接受没有实际数字的回填')
  const returned=await product('summarize',done.ticket,'内置样例通过 7/7，尚未在真实系统验证')
  assert(existsSync(returned.reportFile))
  const report=await a('report',...scope)
  assert.equal(hash(returned.report),hash(load(report.path)))
  assert(report.chainComplete&&report.samplePassed&&!report.modelVerified&&report.evidence.length===4)
  assert.equal(report.passed,7)
  assert(report.events.every(e=>[id,second].includes(e.employeeNo)))
  assert(report.evidence.every(e=>e.employeeNo===id))
  const audit=await b('audit',...scope)
  assert(audit.localReceiptsMatch&&audit.results.length===5&&!audit.modelVerified)
  const proof=join(folders.back,'receipt-'+audit.results.find(t=>t.role==='back').receipt+'.json')
  renameSync(proof,proof+'.save')
  await assert.rejects(proc(process.execPath,[main,'audit',...scope],{env:env(B)}),e=>e.code===2&&!JSON.parse(e.stdout).localReceiptsMatch)
  renameSync(proof+'.save',proof)
  console.log('PASS · 本地五条回执对账、缺失回执识别')
  console.log('PASS · 启停、补收、幂等、四份独立回执、复验 7/7、产品报告')
  await product('revise','1','scope','全部筛选结果','fallback',draft[1],'包含跨页筛选结果',draft[3])
  await reject('front','stale_version','submit',task.ticket,answer.symbol,answer.prediction,answer.analysis)
  assert.equal((await cli('back','next')).step,'quiet')
  const fresh=await cli('front','next')
  await cli('front','submit',fresh.ticket,'selection','match','selection 预测可以跨页，等待用例证明')
  const verify=await rpc('qa','next')
  await rpc('qa','submit',submit(verify,'selection','selection 仅处理当前页，跨页会遗漏','gap'))
  const gap=await product('next')
  assert.equal(gap.report.passed,gap.report.total-1)
  assert.equal(gap.report.predictionDisagreements.length,1)
  assert(!gap.report.samplePassed&&!gap.report.chainComplete)
  await product('withdraw','2')
  assert.equal((await rpc('qa','next')).step,'withdrawn')
  await setTeam(project,{...roster2,back:[second]})
  await reject('back','unauthorized','next')
  await raw(B,join(f2.back,'role.mjs'),['next'],'unauthorized')
  assert.equal((await product('next')).step,'withdrawn')
  await setTeam(project,{product:[second],front:[second],back:[second],qa:[second]})
  await raw(B,main,['folders',...scope],'no_access')
  assert.equal((await pl3('next')).step,'draft')
  // Independent login homes model seven employees. They share one document.
  const bookScope=['JOINT-1','R1']
  await a('book',...bookScope,'巡检与运营协同需求')
  await a('team',bookScope[0],join(here,'tools','team-seven.example.json'))
  const users={},bookClients={}
  for(const emp of ['P01','P02','F01','F02','B01','B02','U01']){
    const home=join(tmp,'person-'+emp)
    mkdirSync(home)
    const login=await a('issue',emp)
    await raw(home,main,['login',emp,login.inviteFile])
    const {folders}=await raw(home,main,['folders',...bookScope])
    const dir=Object.values(folders)[0]
    bookClients[emp]={home,dir}
    users[emp]=(args,fail)=>raw(home,join(dir,'role.mjs'),args,fail)
  }
  const {home:uiHome,dir:uiDir}=bookClients.U01
  const mcp=proc(process.execPath,[join(uiDir,'role.mjs'),'mcp'],{env:env(uiHome),timeout:10000})
  mcp.child.stdin.end([{id:1,method:'initialize'},{id:2,method:'tools/list'},{id:3,method:'tools/call',params:{name:'patrol_document',arguments:{}}}].map(m=>JSON.stringify({jsonrpc:'2.0',...m})).join('\n')+'\n')
  const [,toolList,docResult]=(await mcp).stdout.trim().split('\n').map(JSON.parse)
  assert.deepEqual(toolList.result.tools.map(t=>t.name),['patrol_next','patrol_document','patrol_lookup','patrol_ask','patrol_preview','patrol_assist','patrol_answer_point','patrol_respond','patrol_review','patrol_impact','patrol_resolve_change'])
  assert.equal(JSON.parse(docResult.result.content[0].text).role,'ui')
  const one=['section','REQ-A','new','巡检端','告警列表','fallback','来源于巡检员原话','本页勾选的记录','无勾选时不允许导出','F01','B01','U01']
  const two=['section','REQ-B','new','运营端','下载历史','fallback','来源于运营员原话','只读本人的下载记录','他人记录应不可见','F02','B02','U01']
  await Promise.all([users.P01(one),users.P02(two)])
  await users.P02(one,'other_owner')
  await users.F02(['review','REQ-A','1','new','agree','此人未指派至 A'],'not_assigned')
  const note=(emp,id,text)=>users[emp](['review',id,'1','new','agree',text])
  const blocked=await users.U01(['review','REQ-A','1','new','block','缺少空态文案请确认'])
  await Promise.all([note('F01','REQ-A','禁用按钮处理空选项'),note('B01','REQ-A','按登录账号校验权限'),
    note('F02','REQ-B','列表加载失败提示重试'),note('B02','REQ-B','接口查询隔离账号记录'),note('U01','REQ-B','下载历史按时间倒序')])
  const read=async emp=>(await users[emp](['next'])).document
  const section=(doc,id)=>doc.sections.find(x=>x.id===id)
  const before=await read('P01')
  assert.equal(before.contributors,7)
  const old=section(before,'REQ-A').stamp
  await users.P01(['approve','REQ-A',old],'reviews_pending')
  await users.U01(['review','REQ-A','1',blocked.receipt,'agree','确认空态使用暂无可导出记录'])
  await users.P01(['approve','REQ-A',old],'stale_section')
  const active=await read('P02')
  await Promise.all([users.P01(['approve','REQ-A',section(active,'REQ-A').stamp]),users.P02(['approve','REQ-B',section(active,'REQ-B').stamp])])
  const exported=await users.U01(['document'])
  assert(exported.document.complete)
  const prd=readFileSync(exported.documentFile,'utf8')
  assert(prd.includes('巡检端')&&prd.includes('运营端')&&prd.includes('7 名实际贡献人'))
  const revised=[...one]
  revised[2]=section(exported.document,'REQ-A').stamp
  revised[8]='无勾选时禁用并提示请选择记录'
  await users.P01(revised)
  const after=await read('P01')
  assert(!after.complete)
  assert.equal(section(after,'REQ-A').pending.length,3)
  assert.deepEqual(section(after,'REQ-B'),section(exported.document,'REQ-B'))
  await users.F01(['review','REQ-A','1','new','agree','旧意见不应生效'],'stale_section')
  const joint=[...revised]
  joint[2]=section(after,'REQ-A').stamp
  joint[9]='F01,F02'
  await users.P01(joint)
  await Promise.all(['F01','F02'].map(emp=>users[emp](['review','REQ-A','3','new','agree','两名前端分别核对导出行为'])))
  const contributions=section(await read('P02'),'REQ-A').notes
  assert.deepEqual(contributions.map(n=>n.employeeNo).sort(),['F01','F02'])
  assert.equal((await a('report',...bookScope)).requirements,2)
  console.log('PASS · UI MCP、同一章节两名前端同时提交、Hub 汇总导出')
  console.log('PASS · 七个模拟工号、两位负责人共同编辑、UI 分歧、过期意见拦截、仅变更章重核')
  const soloBook=['ONE-1','R1']
  await a('book',...soloBook,'个人共创')
  await a('solo',soloBook[0],id)
  const combined=join((await b('folders',...soloBook)).folders.combined,'role.mjs')
  const multi=(...cmd)=>raw(B,combined,cmd)
  await multi('product',...one.slice(0,-3),'all','all','all')
  for(const r of ['front','back','ui'])await multi(r,'review','REQ-A','1','new','agree','本人兼任核对本项约束')
  const own=(await multi('product','next')).document
  assert.equal(own.contributors,1)
  assert.equal(own.sections[0].notes.length,3)
  assert(own.sections[0].selfReviewed)
  await multi('product','approve','REQ-A',own.sections[0].stamp)
  const approved=(await multi('product','document')).document
  assert(approved.complete)
  assert.deepEqual(approved.myRoles.sort(),['back','devtest','front','product','ui'])
  const testArgs=['verify','REQ-A',approved.sections[0].stamp,'build-1','EXPORT-1','blocked','演练环境缺少样本数据','演练记录 1']
  await raw(B,combined,['product',...testArgs],'wrong_role')
  await raw(B,combined,['devtest','approve','REQ-A',testArgs[2]],'wrong_role')
  await raw(B,combined,['devtest',...testArgs.slice(0,5),'passed','尚无可验证依据',''],'verify_fields')
  assert.equal((await multi('devtest',...testArgs)).step,'recorded')
  assert.equal((await multi('devtest',...testArgs)).step,'unchanged')
  for(const value of ['failed','passed'])await multi('devtest',...testArgs.slice(0,5),value,'演练读取模拟数据结果','用例报告 '+value)
  const tested=await multi('devtest','document')
  assert(tested.document.complete&&tested.document.contributors===1)
  assert.deepEqual(tested.document.sections[0].devTests.map(t=>t.state),['当前记录','历史','历史'])
  assert(readFileSync(tested.documentFile,'utf8').includes('研发自测记录'))
  await multi('product','section','REQ-A',testArgs[2],...one.slice(3,6),'修订后的目标与来源',...one.slice(7,-3),'all','all','all')
  assert((await multi('devtest','next')).document.sections[0].devTests.every(t=>t.state==='待复验'))
  await raw(B,combined,['devtest',...testArgs],'stale_section')
  console.log('PASS · 同一人五种角色，研发自测阻塞、失败、通过、去重、权限和改版待复验')
  await setTeam(soloBook[0],{product:[id],front:[second],back:[id],ui:[second]})
  await raw(B,combined,['devtest','next'],'unauthorized')
  await raw(B,combined,['ui','next'],'unauthorized')
  assert.deepEqual((await b('folders',...soloBook)).roles,['back','product'])
  await raw(B,combined,['ui','next'],'wrong_role')
  assert.equal((await multi('back','next')).role,'back')
  console.log('PASS · 一人四职只计一人，产品兼后端不能越权提交 UI 意见')
  // Isolated per-version libraries and same-person questions in an actual ZIP.
  const trial=['PRD-001','R15']
  await a('book',...trial,'上下文与决策验证')
  await a('solo',trial[0],id)
  const x=join((await b('folders',...trial)).folders.combined,'role.mjs')
  const session=(...cmd)=>raw(B,x,cmd)
  const refuse=(err,...cmd)=>raw(B,x,cmd,err)
  const doc=async()=>(await session('next')).document
  const get=async key=>section(await doc(),key)
  const importLib=(lib,path=join(here,'pilot',lib+'.example.json'))=>a('knowledge',...trial,lib,path)
  assert.equal((await doc()).knowledge.norms,null)
  await importLib('norms')
  assert.equal((await importLib('norms')).step,'unchanged')
  assert.equal((await doc()).knowledge.implementation,null)
  await importLib('implementation')
  assert.equal((await doc()).knowledge.differences.length,1)
  const search=await session('lookup','告警导出')
  assert(search.hits.implementation.some(r=>r.source.includes('selection')))
  assert(search.hits.norms.some(r=>r.level==='must'))
  assert.equal((await session('lookup','unrelated')).knowledge.pinned[0].value,'20')
  await raw(A,main,['knowledge',...soloBook,'norms',join(here,'pilot','norms.example.json')],'scope_mismatch')
  await raw(C,main,['view',...trial,'--link'],'no_access')
  const pack=load(join(here,'pilot','norms.example.json'))
  const patchFile=join(tmp,'norms2.json')
  const patched=structuredClone(pack)
  patched.items[0].value='50'
  patched.items[0].text='普通列表默认每页 50 条。'
  writeFileSync(patchFile,JSON.stringify({...patched,sample:false}))
  await raw(A,main,['knowledge',...trial,'norms',patchFile],'mixed_sample')
  writeFileSync(patchFile,JSON.stringify(patched))
  await raw(A,main,['knowledge',...trial,'norms',patchFile],'stale_library')
  await raw(A,main,['knowledge',...trial,'implementation',patchFile],'scope_mismatch')
  patched.revision=2
  writeFileSync(patchFile,JSON.stringify({...patched,items:[...patched.items,patched.items[0]]}))
  await raw(A,main,['knowledge',...trial,'norms',patchFile],'duplicate_topic')
  writeFileSync(patchFile,JSON.stringify(patched))
  console.log('PASS · 双库独立发布、重复导入、隔离、规范直接加载、检索和差异提示')
  const localSection=base=>session('product',...base.slice(0,-3),'all','all','all')
  await localSection(one);await localSection(two)
  const keyA='REQ-A',keyB='REQ-B'
  await refuse('wrong_role','approve',keyA,'invalid')
  await refuse('review_length','front','review',keyA,'1','new','agree','测'.repeat(501))
  await refuse('review_text','front','review',keyA,'1','new','agree','<原样标签禁止>')
  const mode='business.exportFormat'
  await session('front','ask',keyA,'1',mode,'需要哪些格式')
  const ask=await session('back','ask',keyA,'1',mode,'输出格式如何确定')
  assert.equal(ask.group.requests.length,2)
  assert.equal((await get(keyA)).agenda.length,1)
  assert.deepEqual((await doc()).mineByRole.product,[keyA,keyB])
  for(const role of ['front','back'])await session(role,'ask',keyA,'1','permission.owner','是否只有本人可见')
  assert.equal((await get(keyA)).agenda.length,3)
  const decide=async(key,...cmd)=>session('product','decide',key,(await get(key)).stamp,...cmd)
  await decide(keyA,mode,'proposed','CSV','back')
  await refuse('stale_section','product','decide',keyA,ask.stamp,mode,'confirmed','CSV','user-1')
  await refuse('user_reference_required','product','decide',keyA,(await get(keyA)).stamp,mode,'confirmed','CSV','assistant')
  await refuse('standard_mismatch','product','decide',keyA,(await get(keyA)).stamp,'permission.owner','standard','20','norms')
  await decide(keyA,'permission.owner','confirmed','本人','user-1')
  const agreeAll=async key=>{
    const rev=String((await get(key)).revision)
    for(const r of ['front','back','ui'])await session(r,'review',key,rev,'new','agree',r+' 仅按演练资料评审')
  }
  await agreeAll(keyA)
  await refuse('reviews_pending','product','approve',keyA,(await get(keyA)).stamp)
  await decide(keyA,mode,'confirmed','CSV','user-2')
  assert.equal((await get(keyA)).pending.length,3)
  assert.equal((await get(keyA)).agenda[0].action,'reference')
  await decide(keyB,'display.pageSize','standard','20','norms')
  await decide(keyB,mode,'linked','CSV',keyA)
  const finalize=async key=>{
    await agreeAll(key)
    await session('product','approve',key,(await get(key)).stamp)
  }
  await finalize(keyA);await finalize(keyB)
  const files=await session('document')
  assert(files.document.complete&&load(files.jsonFile).complete)
  assert.equal(load(files.historyFile).length,files.document.edition)
  assert(readFileSync(files.documentFile,'utf8').includes('沿用规范'))
  const priorA=await get(keyA)
  await importLib('norms',patchFile)
  assert.deepEqual(await get(keyA),priorA)
  assert.deepEqual((await get(keyB)).unresolved,['display.pageSize'])
  await decide(keyB,'display.pageSize','standard','50','norms')
  await finalize(keyB)
  await decide(keyA,mode,'confirmed','JSON','user-3')
  assert.deepEqual((await get(keyB)).unresolved,[mode])
  assert.equal((await get(keyB)).decisions[0].value,'50')
  assert(existsSync((await a('report',...trial)).historyFile))
  console.log('PASS · 同人合问、权限分开、未确认阻塞、依据变更、跨章失效与三份导出')
  const img=join(tmp,'界面示意.png')
  // 1x1 PNG fixture. No company files or external requests.
  const data=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')
  const vt=['layout','low','display.pageSize','历史列表底部分页',img]
  writeFileSync(img,'<html>not an image</html>')
  await refuse('invalid_image','product','visual','REQ-V','new',...vt)
  writeFileSync(img,data)
  const board=await session('product','visual','REQ-V','new',...vt)
  assert.equal((await doc()).boards.length,1)
  await refuse('stale_section','product','section','REQ-V','new',...two.slice(3,-3),'all','all','all')
  await session('product','section','REQ-V',board.stamp,...two.slice(3,-3),'all','all','all')
  assert.equal((await doc()).boards.length,0)
  await decide('REQ-V','display.pageSize','standard','50','norms')
  await finalize('REQ-V')
  const v1=await get('REQ-V')
  await refuse('not_assigned','ui','visual','REQ-V',v1.stamp,...vt)
  const v2=await session('product','visual','REQ-V',v1.stamp,'layout','high',vt[2],'替换为高保真稿',img)
  assert.equal(v2.item.version,2)
  assert.deepEqual((await get('REQ-V')).unresolved,['display.pageSize'])
  const visualExport=await session('document')
  const fileName='design-'+v2.item.sha+'.png'
  assert(readFileSync(visualExport.documentFile,'utf8').includes(fileName))
  assert.deepEqual(readFileSync(join(visualExport.documentFile,'..',fileName)),data)
  assert.deepEqual(readFileSync(join((await a('report',...trial)).path,'..',fileName)),data)
  console.log('PASS · 先图后文、无效图片拦截、低高保真换版、关联决定重核和图文导出')
  const proto='REQ-UI'
  const firstDesign=['list','我的下载','文件名,状态','状态','下载','告警演练,已生成|日报,已过期','首版讨论范围']
  const nextDesign=['list','我的下载','文件名,来源,状态','来源,状态','下载','告警演练,巡检,已生成|日报,运营,已过期','增加来源筛选']
  const saveSection=stamp=>['section',proto,stamp,...two.slice(3,-3),'all','all','all']
  await refuse('prototype_rows','product','prototype',proto,'new',...firstDesign.slice(0,-2),'单列','缺少一列')
  await refuse('wrong_role','back','prototype',proto,'new',...firstDesign)
  const p1=await session('product','prototype',proto,'new',...firstDesign)
  assert.equal(p1.prototype.pageSize,50)
  assert.equal(p1.prototype.version,1)
  assert(readFileSync(p1.previewFile,'utf8').includes('renderPrototype'))
  const pRead=await session('preview',proto)
  assert.equal(pRead.prototype.digest,p1.prototype.digest)
  await refuse('prototype_pending','product',...saveSection(p1.stamp))
  const fb=await session('product','feedback',proto,p1.stamp,'按来源筛选')
  await refuse('stale_section','product','accept',proto,p1.stamp,'user-Q1')
  await refuse('prototype_change_required','product','accept',proto,fb.stamp,'user-Q1')
  await refuse('prototype_change_required','product','prototype',proto,fb.stamp,...firstDesign)
  const p2=await session('product','prototype',proto,fb.stamp,...nextDesign)
  assert.equal(p2.prototype.version,2)
  assert.equal(p2.prototype.previousFeedback,'按来源筛选')
  await refuse('user_reference_required','product','accept',proto,p2.stamp,'auto')
  const consent=await session('product','accept',proto,p2.stamp,'user-Q2')
  assert(!(await get(proto)))
  await session('product',...saveSection(consent.stamp))
  await finalize(proto)
  const withPrototype=await session('document')
  assert.equal(withPrototype.previewFiles.length,1)
  assert(existsSync(withPrototype.previewFiles[0]))
  assert(readFileSync(withPrototype.documentFile,'utf8').includes('交互原型 · v2'))
  const p3=await session('product','prototype',proto,(await get(proto)).stamp,'form','新建任务','名称,备注','-','创建','-','改为表单')
  assert(!(await get(proto)).confirmed)
  await refuse('prototype_pending','product',...saveSection(p3.stamp))
  const v3=await session('product','accept',proto,p3.stamp,'user-Q3')
  assert((await get(proto)).needsDraft)
  await session('product',...saveSection(v3.stamp))
  assert(!(await get(proto)).needsDraft)
  const detail=await session('product','prototype','REQ-DETAIL','new','detail','任务详情','创建时间,结果','-','返回','-','详情布局')
  assert.equal(detail.prototype.layout,'detail')
  console.log('PASS · 低保真三种布局、反馈改版、旧确认拒绝、独立审批、变更重核与交互导出')
  const {request:requestView}=await import(cfg.url.startsWith('http:')?'node:http':'node:https')
  const publicGet=(path,key)=>new Promise((resolve,reject)=>{
    const req=requestView(cfg.url+path,{ca:cfg.ca,method:key?'POST':'GET',headers:key?{authorization:'Bearer '+key}:{}},res=>{
      let body=''
      res.setEncoding('utf8')
      res.on('data',t=>body+=t)
      res.on('end',()=>resolve(path==='/'||path==='/status.js'?body:JSON.parse(body)))
    })
    req.on('error',reject)
    req.end()
  })
  assert.match(await publicGet('/'),/Hub 运行状态/)
  assert.match(await publicGet('/status.js'),/await project/)
  assert.deepEqual(Object.keys(await publicGet('/healthz')),['status','version','uptimeSeconds'])
  const ticket=new URL((await b('view',...trial,'--link')).url).hash.slice(1)
  assert.equal((await publicGet('/view/read',ticket)).error,'view_expired')
  let {viewer}=await publicGet('/view/open',ticket)
  assert(viewer)
  assert.equal((await publicGet('/view/open',ticket)).error,'view_expired')
  const browserDoc=await publicGet('/view/read',viewer)
  assert.equal(browserDoc.sections.length,4)
  assert.equal(browserDoc.boards[0].prototype.layout,'detail')
  assert.equal(browserDoc.projectVersion,'R15')
  assert(!JSON.stringify(browserDoc).includes('employeeNo'))
  await assert.rejects(post({...scoped,token:viewer},'requirement',{role:'front',args:['next']}),/login_required/)
  const walkId='REQ-FLOW'
  const samplePath=join(here,'tools','flow.example.json')
  {
    const {parseComponents,applyKit,validKit}=await import('../pilot/live/studio.mjs')
    const {journey}=await import('../pilot/live/journey.mjs')
    const {validateTrace}=await import('../pilot/live/discussion.mjs')
    const kit=parseComponents(readFileSync(join(here,'tools','component-library.example.md'),'utf8'))
    assert.equal(kit.widgets.button,'PatrolButton')
    assert.equal(kit.widgets.card,'PatrolCard')
    assert.equal(kit.primary,'#087965')
    assert.equal(kit.radius,14)
    assert.equal(parseComponents('{"colorPrimary":"#1234ad","components":["ElButton","ElTable"]}').widgets.table,'ElTable')
    assert.throws(()=>parseComponents('<script>Button</script>'))
    assert.throws(()=>parseComponents('Button password=not-a-real-password'))
    assert(!validKit({widgets:{button:'<script>'}}))
    const norm={norms:{revision:1,items:[{topic:'display.defaultDevice',level:'default',value:'mobile'}]}}
    const init=journey(norm,readFileSync(samplePath,'utf8'))
    assert.equal(init.defaultDevice,'mobile')
    const draft=applyKit(init,kit,'mobile')
    assert(!draft.pages[0].kits.pc)
    assert(!init.pages[0].kits)
    const flow=journey({},JSON.stringify(draft))
    const step={page:'alerts',device:'mobile',ms:0,event:'start',selected:[[],[],[],[],[]],visible:[0],choices:[0,0],phase:'',attempt:0,files:0,downloads:0,error:false}
    const region={device:'mobile',box:[40,50,100,200],size:[390,600],targets:[]}
    const frames=[step,{...step,event:'mark',region},{...step,event:'end'}]
    validateTrace(flow,frames,'alerts')
    assert.throws(()=>validateTrace(flow,[step,{...step,device:'bad',event:'end'}],'alerts'))
    draft.pages[0].kits.mobile.primary='url(example)'
    assert.throws(()=>journey({},JSON.stringify(draft)),/flow_kit/)
    console.log('PASS · 双端默认、移动端轨迹、单端组件库、文档及设计变量校验')
  }
  const flowFile=join(tmp,'trial-flow.json')
  const flowSpec=load(samplePath)
  const badLink=structuredClone(flowSpec)
  badLink.pages[0].actions[0].to='missing'
  writeFileSync(flowFile,JSON.stringify(badLink))
  await refuse('flow_target','product','flow',walkId,'new',flowFile)
  const badPage=structuredClone(flowSpec)
  badPage.pages[2].actions.pop()
  writeFileSync(flowFile,JSON.stringify(badPage))
  await refuse('flow_unreachable','product','flow',walkId,'new',flowFile)
  await refuse('wrong_role','back','flow',walkId,'new',samplePath)
  const flow1=await session('product','flow',walkId,'new',samplePath)
  assert.equal(flow1.prototype.pages.length,5)
  assert(readFileSync(flow1.previewFile,'utf8').includes('walkFlow('))
  const walkTicket=new URL((await b('walk',...trial,'--link')).url).hash.slice(1)
  let walkKey=(await publicGet('/view/open',walkTicket)).viewer
  const comment={id:walkId,page:'failed',version:1,anchor:'重试',path:'提交导出 → 模拟生成失败',text:'失败后应保留筛选条件'}
  const sendNote=(token,body)=>new Promise((resolve,reject)=>{
    const req=requestView(cfg.url+'/view/comment',{ca:cfg.ca,method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'}},res=>{
      let raw=''
      res.setEncoding('utf8')
      res.on('data',chunk=>raw+=chunk)
      res.on('end',()=>resolve(JSON.parse(raw)))
    })
    req.on('error',reject)
    req.end(JSON.stringify(body))
  })
  assert.equal((await sendNote(viewer,comment)).error,'unauthorized')
  assert.equal((await sendNote(walkKey,{...comment,anchor:'不存在的按钮'})).error,'comment_anchor')
  const region={box:[1200,1800,2400,1400],size:[680,510],targets:['重试']}
  comment.context={voice:true,region}
  assert.equal((await sendNote(walkKey,{...comment,context:{region:{...region,box:[9000,10,3000,60]}}})).error,'comment_region')
  assert.equal((await sendNote(walkKey,{...comment,context:{region:{...region,targets:['批量导出']}}})).error,'comment_region')
  const saved=await sendNote(walkKey,comment)
  assert.equal(saved.note.number,1)
  assert.deepEqual(await sendNote(walkKey,comment),saved)
  const readFlow=()=>session('preview',walkId)
  const v1Notes=await readFlow()
  assert.equal(v1Notes.prototype.comments.length,1)
  await refuse('stale_section','product','accept',walkId,flow1.stamp,'user-Q1')
  await refuse('comments_pending','product','accept',walkId,v1Notes.stamp,'user-Q1')
  flowSpec.pages[3].hint='重试会保留筛选条件和文件设置。'
  flowSpec.pages[1].actions.push({label:'CSV 直接生成',op:'finish',to:'history',when:{field:'文件格式',equals:'CSV (.csv)'}})
  writeFileSync(flowFile,JSON.stringify(flowSpec))
  const flow2=await session('product','flow',walkId,v1Notes.stamp,flowFile)
  assert.equal(flow2.prototype.comments[0].text,comment.text)
  assert.equal((await sendNote(walkKey,comment)).error,'stale_section')
  await refuse('comments_pending','product','accept',walkId,flow2.stamp,'user-Q1')
  const reply=await session('product','address',walkId,flow2.stamp,'1','第二版已补充保留筛选提示')
  const acceptWalk=await session('product','accept',walkId,reply.stamp,'user-Q2')
  assert.equal((await sendNote(walkKey,{...comment,version:2})).error,'prototype_closed')
  await session('product','section',walkId,acceptWalk.stamp,...two.slice(3,-3),'all','all','all')
  const wd=await session('document')
  assert(readFileSync(wd.documentFile,'utf8').includes('页面与跳转'))
  assert(wd.document.history.some(t=>t.op==='address'&&t.detail.handledVersion===2))
  assert.equal(section(wd.document,walkId).pending.length,3)
  console.log('PASS · 多页流程图、不可达页、评注意见权限与去重、旧版拒绝、处理后确认及 PRD 关联')
  assert.deepEqual(v1Notes.prototype.comments[0].region,region)
  assert.equal(v1Notes.prototype.comments[0].voice,true)
  {
  const quick='REQ-FOCUS'
  writeFileSync(flowFile,JSON.stringify({title:'单页',note:'文案讨论',pages:[{id:'copy',title:'确认',type:'summary',hint:'提示',actions:[]}]}))
  const single=await session('product','flow','REQ-SIMPLE','new',flowFile)
  assert.equal(single.prototype.pages.length,1)
  const focus=await session('product','flow',quick,'new',samplePath)
  assert.equal((await sendNote(walkKey,{...comment,id:quick,anchor:'导出失败',context:{region:{...region,targets:[],image:{slot:'missing',version:1}}}})).error,'stale_visual')

  const issue=await session('product','consult',quick,focus.stamp,'back',id,'technical.export','alerts','查询服务现有导出范围如何限制？')
  assert.equal((await doc()).questionsForMe.length,1)
  await refuse('not_assigned','ui','respond',quick,issue.stamp,'1','fact','其他角色不能代答','示例来源')
  const answer=await session('back','respond',quick,issue.stamp,'1','fact','只返回本人筛选的记录','示例查询服务')
  assert.equal((await doc()).questionsForMe.length,0)
  const qa=await sendNote(walkKey,{...comment,id:quick,page:'alerts',anchor:'批量导出',text:'改成导出告警',context:{region:{...region,targets:['批量导出']}}})
  assert.equal(qa.note.number,1)
  const feedback=await session('product','listen',quick)
  assert.equal(feedback.pending[0].page,'alerts')
  feedback.flow.pages[0].actions[0].label='导出告警'
  const update={flow:feedback.flow,replies:[{number:1,reply:'已更新按钮文字'}]}
  writeFileSync(flowFile,JSON.stringify({...update,replies:[...update.replies,{number:2,reply:'不存在'}]}))
  await refuse('revision_replies','product','revise',quick,feedback.stamp,flowFile)
  writeFileSync(flowFile,JSON.stringify(update))
  await refuse('stale_section','product','revise',quick,answer.stamp,flowFile)
  const v2=await session('product','revise',quick,feedback.stamp,flowFile)
  assert.deepEqual(v2.changedPages,['alerts'])
  assert.equal(v2.prototype.comments[0].handledVersion,2)
  assert.equal(v2.prototype.accepted,undefined)
  assert.equal((await doc()).questionsForMe.length,0)
  const okay=await session('product','accept',quick,v2.stamp,'user-Q4')
  await session('product','compose',quick,okay.stamp,...one.slice(3,-3))
  const row=await get(quick)
  assert(row.ready&&!row.pending.length&&row.consults[0].state==='fact')
  await session('product','approve',quick,row.stamp)
  const pure='REQ-COPY'
  await session('product','compose',pure,'new','演练','修改按钮文案','fallback','用户要求改文案','仅改导出按钮文字','按钮显示导出告警')
  assert((await get(pure)).ready)
  const q=await session('product','consult',pure,(await get(pure)).stamp,'front',id,'technical.i18n','-','该按钮文案是否存在多语种引用？')
  const gap=await session('front','respond',pure,q.stamp,'1','gap','缺少页面资源文件','未核实')
  await refuse('reviews_pending','product','approve',pure,gap.stamp)
  await refuse('chapter_mode','product','section',pure,gap.stamp,...one.slice(3,-3),'all','all','all')
  console.log('PASS · 框选与语音草稿、原型改版及逐条回复、纯文案零会签、按需问答与缺口保护')
  }
  {
    const id='REQ-LIVE'
    await session('product','flow',id,'new',samplePath)
    await refuse('wrong_role','front','live',id)
    const {ref,url}=await session('product','live',id,'--link')
    const token=(await publicGet('/view/open',new URL(url).hash.slice(1))).viewer
    assert.equal((await publicGet('/view/read',token)).editing,'live')
    assert.equal((await sendNote(token,comment)).error,'other_owner')
    const msg={...comment,id,automatic:true}
    const submitted=await sendNote(token,msg)
    assert.equal(submitted.edit.state,'queued')
    assert.equal((await sendNote(token,msg)).note.number,1)
    assert.equal((await sendNote(token,{...msg,version:0})).error,'stale_section')
    await refuse('wrong_walk','product','follow',id,'wrong')
    const follow=()=>session('product','follow',id,ref)
    const deliver=(stamp,...change)=>session('product','deliver',id,ref,stamp,...change)
    const first=await follow()
    assert.equal(first.pending.length,1)
    assert.equal(first.pending[0].text,msg.text)
    assert.equal((await deliver(first.stamp,'question','是否保留筛选范围？')).step,'clarifying')
    const answer=await sendNote(token,{id,version:1,retry:1,detail:'保留筛选，仅改提示'})
    assert.equal(answer.edit.state,'queued')
    const amended=await follow()
    assert.deepEqual(amended.pending[0].details,['保留筛选，仅改提示'])
    await refuse('stale_section','product','deliver',id,ref,first.stamp,'label','旧修改')
    assert.equal((await deliver(amended.stamp,'hint','请重试，已保留筛选范围')).step,'revised')
    const msg2={...msg,version:2,text:'把重试改成为我重试'}
    assert.equal((await sendNote(token,msg2)).note.number,2)
    const second=await follow()
    assert.equal(second.version,2)
    const productDir=(await b('folders',...trial)).folders.product
    const child=proc(process.execPath,[join(productDir,'role.mjs'),'mcp'],{env:env(B),timeout:10000})
    child.child.stdin.end([{id:1,method:'initialize'},{id:2,method:'tools/call',params:{name:'patrol_deliver',arguments:{id,ref,stamp:second.stamp,json:JSON.stringify({label:'为我重试'})}}}].map(m=>JSON.stringify({jsonrpc:'2.0',...m})).join('\n')+'\n')
    const ack=JSON.parse((await child).stdout.trim().split('\n').at(-1)).result
    assert.equal(JSON.parse(ack.content[0].text).step,'revised')
    const view=(await publicGet('/view/read',token)).boards.find(t=>t.id===id)
    assert.equal(view.prototype.version,3)
    assert(!view.prototype.accepted&&view.prototype.comments.every(n=>n.reply.startsWith('原会话')))
    const wait=follow()
    assert.equal((await publicGet('/view/finish',token)).step,'ended')
    assert.equal((await wait).step,'ended')
    assert.equal((await sendNote(token,{...msg,version:3})).error,'unauthorized')
    await refuse('view_expired','product','deliver',id,ref,second.stamp,'hint','过期写回')
    console.log('PASS · 当前会话 CLI 和 MCP、定向投递、两轮改稿、原型内追问、重复意见与停止后拒写')
  }
  {
    const id='REQ-BATCH'
    await session('product','flow',id,'new',samplePath)
    const {ref,url}=await session('product','live',id,'--link')
    const key=(await publicGet('/view/open',new URL(url).hash.slice(1))).viewer
    const follow=()=>session('product','follow',id,ref)
    const data={id,version:1,automatic:true,items:[
      {...comment,id,page:'alerts',anchor:'位置',text:'位置列改为机房',context:{region:{...region,spot:'field-1',targets:['位置']}}},
      {...comment,id,page:'alerts',anchor:'批量导出',text:'换个按钮名',context:{voice:true,region:{...region,spot:'action-0',targets:['批量导出']}}},
      {id,version:1,path:'列表 → 确认导出',page:'confirm',anchor:'确认导出',text:'补充返回提示'}
    ]}
    const bad=structuredClone(data)
    bad.items[1].context.region.spot='cell-0-3'
    assert.equal((await sendNote(key,bad)).error,'comment_region')
    assert.equal((await session('preview',id)).prototype.comments?.length??0,0)
    const reply=await sendNote(key,data)
    assert.deepEqual(reply.edit.numbers,[1,2,3])
    assert.deepEqual((await sendNote(key,data)).notes,reply.notes)
    const result=await follow()
    assert.equal(result.pending.length,3)
    assert(result.pending[1].voice)
    const write=v=>writeFileSync(flowFile,JSON.stringify(v))
    write({number:2,question:'按钮改成什么名称？'})
    assert.equal((await session('product','deliver',id,ref,result.stamp,flowFile)).step,'clarifying')
    assert.equal((await sendNote(key,{id,version:1,retry:1,detail:'错误位置'})).error,'invalid_detail')
    await sendNote(key,{id,version:1,retry:2,detail:'导出告警'})
    const {flow,stamp,pending}=await follow()
    assert.deepEqual(pending.map(n=>n.details??[]),[[],['导出告警'],[]])
    flow.pages[0].fields[1]='机房'
    flow.pages[0].actions[0].label='导出告警'
    flow.pages[1].hint='返回后保留勾选'
    const replies=['已更新列名称','按钮已改为导出告警','已更新返回提示'].map((reply,i)=>({number:i+1,reply}))
    write({flow,replies:replies.slice(0,2)})
    await refuse('revision_replies','product','deliver',id,ref,stamp,flowFile)
    write({flow,replies})
    assert.equal((await session('product','deliver',id,ref,stamp,flowFile)).step,'revised')
    const done=(await session('preview',id)).prototype
    assert.equal(done.version,2)
    assert.equal(done.comments.length,3)
    assert(done.comments.every(n=>n.handledVersion===2))
    await publicGet('/view/finish',key)
    console.log('PASS · 跨页三处标注、原子提交、重试去重、仅第二处追问、逐条回复后一次改版')
  }
  {
    const rid='REQ-PARALLEL'
    await session('product','flow',rid,'new',samplePath)
    const members={product:[id],front:['F01'],back:['B01'],ui:['U01'],qa:[]}
    await setTeam(trial[0],members)
    async function peer(name,role){
      const home=bookClients[name].home
      const script=join((await raw(home,main,['folders',...trial])).folders[role],'role.mjs')
      return (args,error)=>raw(home,script,args,error)
    }
    const front=await peer('F01','front'),back=await peer('B01','back')
    const {url,ref}=await session('product','live',rid,'--link')
    const key=(await publicGet('/view/open',new URL(url).hash.slice(1))).viewer
    const follow=()=>session('product','follow',rid,ref)
    const send=(ver,items)=>sendNote(key,{id:rid,version:ver,automatic:true,
      items:items.map(([page,anchor,text,to])=>({id:rid,version:ver,page,anchor,path:page,text,to}))})
    const edit=(n,field,value)=>session('product','deliver',rid,ref,n.key,String(n.number),field,value)
    const read=async()=>(await session('product','preview',rid)).prototype
    const ask=['assist',rid]
    {
      const openPosts=async emp=>{
        const link=await raw(bookClients[emp].home,main,['discuss',...trial,'--link'])
        return (await publicGet('/view/open',new URL(link.url).hash.slice(1))).viewer
      }
      const f=await openPosts('F01'),u=await openPosts('U01')
      const msg={id:rid,discuss:true,page:'alerts',anchor:'批量导出',version:1,text:'按钮旁显示选中条数',path:'告警列表'}
      const post=await sendNote(f,{...msg,author:{name:'伪造'}})
      assert.deepEqual(post.note.author.roles,['front'])
      assert.equal((await sendNote(f,msg)).note.number,post.note.number)
      assert.notEqual((await sendNote(u,msg)).note.number,post.note.number)
      assert.equal((await sendNote(f,{...msg,automatic:true})).error,'unauthorized')
      assert.equal((await sendNote(f,{...msg,context:{voice:true}})).error,'product_only')
      const reply={id:rid,version:1,origin:1,parent:post.note.number,key:'test_reply_1',text:'我来补选中样式'}
      const deletion={id:rid,version:1,origin:1,post:post.note.number}
      assert.equal((await sendNote(u,deletion)).error,'unauthorized')
      const {removedAt}=await sendNote(f,deletion)
      assert.ok(removedAt)
      assert.equal((await sendNote(u,reply)).error,'invalid_reply')
      assert.equal((await sendNote(u,{...deletion,restoreAt:removedAt})).error,'unauthorized')
      assert.equal((await sendNote(f,{...deletion,restoreAt:removedAt})).note.number,post.note.number)
      assert.equal((await sendNote(u,reply)).note.replies[0].author.roles[0],'ui')
      assert.equal((await sendNote(u,reply)).note.replies.length,1)
      assert.equal((await sendNote(f,deletion)).error,'stale_section')
      console.log('PASS · 标注本人删除、撤销、他人拒绝、删除后禁止跟帖、已有回复保护')
      assert.equal((await sendNote(f,{...reply,origin:2})).error,'invalid_reply')
      const step={page:'alerts',ms:0,event:'start',selected:[[],[],[],[],[]],visible:[0,1,2,3],choices:[0,0],phase:'',attempt:0,files:0,downloads:0,error:false}
      const voice={...msg,anchor:'告警列表',context:{voice:true},steps:[step,{...step,ms:400,event:'end'}]}
      assert.equal((await sendNote(key,{...voice,steps:[step,{...voice.steps[1],freeText:'不允许'}]})).error,'invalid_trace')
      const pin={box:[4100,2500,1,1],point:true,targets:[],size:[944,398]}
      const mark={...step,ms:105,event:'mark',region:pin}
      const tagged={...voice,text:'讲解时点一下，再框选一片。',steps:[step,mark,
        {...mark,ms:240,region:{box:[15,25,3500,3100],targets:[],size:pin.size}},voice.steps[1]]}
      assert.equal((await sendNote(f,tagged)).error,'product_only')
      for(const [delta,error] of [[{region:{...pin,freeText:'不允许'}},'comment_region'],
        [{region:{...pin,box:[1,1,3,1]}},'comment_region'],[{event:'choose'},'invalid_trace'],
        [{region:{...pin,image:{slot:'bad',version:1}}},'invalid_trace'],[{scroll:-3},'invalid_trace']]){
        assert.equal((await sendNote(key,{...voice,steps:[step,{...mark,...delta},voice.steps[1]]})).error,error)
      }
      assert.deepEqual((await sendNote(key,tagged)).note.trace.steps,tagged.steps)
      assert.equal((await sendNote(key,voice)).note.trace.steps.length,2)
      assert.equal((await publicGet('/view/narrate',f)).error,'product_only')
      assert.equal((await publicGet('/view/narrate',key)).remaining,15*60000)
      const extended={...voice,text:'长流程演练。'.repeat(6200),steps:[step,
        ...Array.from({length:1500},(_,i)=>({...step,ms:(i+1)*3000,event:'choose'})),
        {...step,ms:7800000,event:'end'}]}
      assert.equal((await sendNote(key,{...extended,context:undefined})).error,'comment_fields')
      assert.equal((await sendNote(key,{...extended,steps:[step,{...step,event:'end',ms:-1}]})).error,'invalid_trace')
      const narration=await sendNote(key,extended)
      assert.equal(narration.note.trace.steps.at(-1).ms,7800000)
      assert.equal(narration.note.trace.steps.length,1502)
      assert.equal(narration.note.text,extended.text)
      console.log('PASS · 130 分钟时间戳、1500 个操作、长文本、产品续期及角色限制（合成边界数据）')
      assert.equal((await read()).comments?.length??0,0)
      console.log('PASS · 多角色标注与跟帖去重、权限、语音状态白名单、讨论不进入改稿队列')
    }
    // Both clients are already waiting when the product submits.
    const fb=front(ask),bb=back(ask)
    const initial=await send(1,[['alerts','批量导出','按钮改为导出告警'],['history','下载历史','后端核对导出权限'],['confirm','确认导出','前端核对已选记录范围']])
    assert.deepEqual(initial.notes.map(n=>n.work.state),['ready','waiting','waiting'])
    const first=await follow()
    assert.deepEqual(first.pending.map(n=>n.number),[1])
    await edit(first.pending[0],'label','导出告警')
    const [ff,bf]=await Promise.all([fb,bb])
    assert.deepEqual(ff.tasks.map(t=>t.number),[3])
    assert.deepEqual(bf.tasks.map(t=>t.number),[2])
    const f=ff.tasks[0],bq=bf.tasks[0]
    const answer=['answer_point',rid,'2',bq.key,'fact','样例导出允许巡检员或主管','service/index.mjs#exportRows']
    await front(answer,'not_assigned')
    const waiting=follow()
    await front(['answer_point',rid,'3',f.key,'fact','取当前页勾选记录','web/index.mjs#selection'])
    const secondReady=await waiting
    assert.deepEqual(secondReady.pending.map(n=>n.number),[3])
    assert.equal(secondReady.pending[0].work.thread.at(-1).source,'web/index.mjs#selection')
    await edit(secondReady.pending[0],'hint','导出当前页勾选的记录')
    const interim=await read()
    assert.equal(interim.version,3)
    assert.deepEqual(interim.comments.map(n=>n.work.state),['done','waiting','done'])
    const extra=await send(3,[['alerts','告警列表','请选择展示范围','product']])
    assert.equal(extra.notes[0].number,4)
    await edit((await follow()).pending[0],'question','仅本页还是所有筛选结果？')
    await setTeam(trial[0],{...members,back:[]})
    await back(answer,'no_access')
    await setTeam(trial[0],members)
    assert.equal((await back(answer)).step,'answered')
    assert.equal((await back(answer)).step,'unchanged')
    const thirdReady=await follow()
    assert.deepEqual(thirdReady.pending.map(n=>n.number),[2])
    await edit(thirdReady.pending[0],'hint','巡检员和主管可导出告警')
    const seq=(await read()).comments[3].work.seq
    assert.equal((await sendNote(key,{id:rid,version:3,retry:4,questionSeq:seq-1,detail:'旧问题'})).error,'stale_section')
    assert.equal((await sendNote(key,{id:rid,version:3,retry:4,questionSeq:seq,detail:'仅限本页'})).note.number,4)
    const product=await follow()
    await edit(product.pending[0],'hint','只能勾选当前页的记录')
    assert.deepEqual((await read()).comments.map(n=>n.handledVersion),[2,4,3,5])
    // Two points on a single button conflict. A late response must not override a rename.
    await send(5,[['alerts','导出告警','后端核对按钮权限'],['alerts','导出告警','改成导出文件','product']])
    const old=(await back(ask)).tasks[0]
    await edit((await follow()).pending[0],'label','导出文件')
    await back(['answer_point',rid,'5',old.key,'fact','旧版结果不能再写回','demo'],'stale_point')
    assert.equal((await read()).comments[4].work.state,'conflict')
    await publicGet('/view/finish',key)
    assert.equal((await front(ask)).step,'ended')
    {
      const id='REQ-CANVAS'
      await session('product','flow',id,'new',samplePath)
      const {url,ref}=await session('product','live',id,'--link')
      const v=(await publicGet('/view/open',new URL(url).hash.slice(1))).viewer
      const row=async()=>(await publicGet('/view/read',v)).boards.find(b=>b.id===id)
      const old=await row()
      const post=(args,t=old)=>sendNote(v,{id,version:t.prototype.version,stamp:t.studioStamp,...args})
      const original=JSON.parse(readFileSync(samplePath,'utf8'))
      const spec=structuredClone(original)
      spec.pages[0].design={heading:'ink',body:'mint'}
      spec.pages[0].actions[0].to='failed'
      spec.pages[1].title='越界改动'
      const local={studio:'apply',page:'alerts',blocks:['heading'],spec}
      const link=await raw(bookClients.F01.home,main,['discuss',...trial,'--link'])
      const frontKey=(await publicGet('/view/open',new URL(link.url).hash.slice(1))).viewer
      assert.equal((await sendNote(frontKey,{id,version:1,stamp:old.studioStamp,...local})).error,'other_owner')
      assert.equal((await post({...local,stamp:'outdated'})).error,'stale_section')
      assert.equal((await post({...local,blocks:['unknown']})).error,'invalid_scope')
      spec.pages[0].columnOrder=[1,1,2,3]
      assert.equal((await post({...local,blocks:['body']})).error,'flow_columns')
      delete spec.pages[0].columnOrder
      spec.pages[0].design.heading='unknown'
      assert.equal((await post(local)).error,'flow_design')
      spec.pages[0].design.heading='ink'
      assert.equal((await post(local)).version,2)
      const next=await row()
      const expected=structuredClone(original.pages)
      expected[0].design={heading:'ink'}
      assert.deepEqual(next.prototype.pages,expected)
      assert.equal((await post(local)).error,'stale_section')
      assert.equal((await post({studio:'restore',target:50},next)).error,'missing_version')
      assert.deepEqual((await post({studio:'inspect',target:1},next)).spec,original)
      assert.equal((await post({studio:'restore',target:1},next)).version,3)
      const restored=await row()
      assert.deepEqual(restored.prototype.pages,original.pages)
      assert.deepEqual((await post({studio:'history'},restored)).versions.map(t=>t.version),[3,2,1])
      assert.equal((await post({...local,page:'*',spec:{...original,title:'整体方案'}},restored)).version,4)
      const beforeManual=await row()
      const draft=structuredClone(original)
      const pg=draft.pages[0]
      pg.title='我的告警'
      pg.locks=['actions']
      pg.elements=[{id:'extra-1',kind:'tag',text:'仅本项目'}]
      pg.placements={pc:{'action-0':{x:12,y:5,w:140,h:45}}}
      const manual={studio:'manual',page:'*',spec:draft}
      assert.equal((await sendNote(frontKey,{id,version:4,stamp:beforeManual.studioStamp,...manual})).error,'other_owner')
      assert.equal((await post(manual,beforeManual)).version,5)
      assert.equal((await post(manual,beforeManual)).error,'stale_section')
      const synced=await session('product','follow',id,ref)
      assert.equal(synced.step,'design_changed')
      assert.deepEqual(synced.flow,draft)
      assert.deepEqual(synced.manual.changes[0].locks,['actions'])
      assert.deepEqual(synced.manual.changes[0].moved.pc,['action-0'])
      const locked=await row()
      const attempt=structuredClone(draft)
      attempt.pages[0].actions[0].label='覆盖'
      assert.equal((await post({...manual,spec:attempt},locked)).error,'region_locked')
      const tryFile=join(tmp,'write-protected.json')
      writeFileSync(tryFile,JSON.stringify(attempt))
      await refuse('region_locked','product','flow',id,locked.studioStamp,tryFile)
      delete attempt.pages[0].locks
      writeFileSync(tryFile,JSON.stringify(attempt))
      await refuse('lock_owner_only','product','flow',id,locked.studioStamp,tryFile)
      assert.equal((await post({...manual,spec:attempt},locked)).error,'region_locked')
      const resize=structuredClone(draft)
      resize.pages[0].placements.pc['action-0'].w=200
      assert.equal((await post({...manual,studio:'apply',spec:resize},locked)).error,'region_locked')
      assert.equal((await post({studio:'restore',target:1},locked)).error,'region_locked')
      const safeEdit=structuredClone(draft)
      safeEdit.pages[0].hint='只改未锁的说明'
      writeFileSync(tryFile,JSON.stringify(safeEdit))
      await session('product','flow',id,locked.studioStamp,tryFile)
      const reopened=await session('product','live',id,'--link')
      const newKey=(await publicGet('/view/open',new URL(reopened.url).hash.slice(1))).viewer
      const resume=await session('product','follow',id,reopened.ref)
      assert.equal(resume.step,'design_changed')
      assert.equal(resume.version,6)
      assert.deepEqual(resume.flow,safeEdit)
      const task=await sendNote(newKey,{id,version:6,page:'alerts',anchor:'批量导出',path:'我的告警',text:'换成直接下载',automatic:true})
      assert.equal(task.edit.state,'queued')
      const point=await session('product','follow',id,reopened.ref)
      assert.equal(point.step,'feedback_ready')
      await refuse('region_locked','product','deliver',id,reopened.ref,point.stamp,'label','直接下载')
      const latest=await session('product','inbox',id)
      assert.equal(latest.version,6)
      assert.equal(latest.pending.length,1)
      const unlocked=structuredClone(safeEdit)
      delete unlocked.pages[0].locks
      assert.equal((await sendNote(newKey,{...manual,id,version:6,stamp:latest.stamp,spec:unlocked})).version,7)
      await refuse('stale_section','product','deliver',id,reopened.ref,point.stamp,'label','直接下载')
      await publicGet('/view/finish',newKey)
      console.log('PASS · 产品手改同步、离线补读、锁区校验、拒绝覆盖和伪解锁、解锁后拒绝旧回执')
      console.log('PASS · 画布按分区改稿、越界隔离、旧版拒绝、权限、历史回退及回退后再生成')
    }
    {
      const id='REQ-PIN',file=join(tmp,'pin.json')
      await session('product','flow',id,'new',samplePath)
      const {url,ref}=await session('product','live',id,'--link')
      const key=(await publicGet('/view/open',new URL(url).hash.slice(1))).viewer
      const snapshot=async()=>session('product','inbox',id)
      const post=(state,spec,extra={})=>sendNote(key,{id,version:state.version,stamp:state.stamp,studio:'manual',page:'*',spec,...extra})
      const first=await snapshot(),draft=JSON.parse(readFileSync(samplePath,'utf8')),form=draft.pages[1]
      form.componentLocks=[{ref:'action:提交导出',primary:true},{ref:'input:文件名'}]
      form.placements={mobile:{'action-0':{x:3,y:8,w:145}}}
      const tag={id:'extra-1',kind:'tag',text:'已确认'}
      draft.pages[0].elements=[tag]
      draft.pages[0].componentLocks=[{ref:'title'},{ref:tag.id},{ref:'list'}]
      draft.pages[4].componentLocks=[{ref:'action:再导出一份',primary:false}]
      assert.equal((await post(first,draft)).version,2)
      const sync=await session('product','follow',id,ref)
      assert.equal(sync.step,'design_changed')
      assert.deepEqual(sync.manual.changes.find(t=>t.page==='confirm').componentLocks,form.componentLocks)
      const locked=await snapshot()
      const conflict=async(fn,code='component_locked')=>{
        const spec=structuredClone(draft)
        fn(spec.pages[1],spec.pages)
        writeFileSync(file,JSON.stringify(spec))
        await refuse(code,'product','flow',id,locked.stamp,file)
      }
      await conflict(p=>p.actions[0].label='换名字')
      await conflict(p=>p.actions[0].to='failed')
      await conflict(p=>p.actions[0].when.equals='立即生成')
      await conflict(p=>p.inputs[2].options.push('定时执行'))
      await conflict(p=>p.inputs[0].initial='覆盖输入值')
      await conflict(p=>p.placements.mobile['action-0'].w=200)
      await conflict(p=>p.placements.pc={'action-0':{x:4,y:3}})
      await conflict(p=>p.actions.reverse())
      await conflict((_,pages)=>pages[4].actions.pop())
      await conflict((_,pages)=>pages[0].elements[0].text='替换')
      await conflict((_,pages)=>pages[0].fields[1]='新列名')
      await conflict((_,pages)=>pages[0].title='新标题')
      await conflict(p=>delete p.componentLocks,'lock_owner_only')
      await conflict(p=>p.componentLocks[0].primary=false,'lock_owner_only')
      assert.equal((await post(locked,draft,{studio:'restore',target:1})).error,'component_locked')
      const unsafe=structuredClone(draft)
      delete unsafe.pages[1].componentLocks
      unsafe.pages[1].actions[0].label='解锁并覆盖'
      assert.equal((await post(locked,unsafe)).error,'component_locked')
      const ok=structuredClone(draft)
      ok.pages[1].actions[2].label='回到列表'
      ok.pages[1].placements.pc={'action-2':{x:15,y:3}}
      ok.pages[4].actions.shift()
      writeFileSync(file,JSON.stringify(ok))
      await session('product','flow',id,locked.stamp,file)
      const changed=await snapshot()
      assert.deepEqual(changed.flow,ok)
      assert.equal(changed.version,3)
      delete ok.pages[1].componentLocks
      assert.equal((await post(changed,ok)).version,4)
      ok.pages[1].actions[0].label='现在允许改名'
      writeFileSync(file,JSON.stringify(ok))
      await session('product','flow',id,(await snapshot()).stamp,file)
      assert.deepEqual((await snapshot()).flow,ok)
      await publicGet('/view/finish',key)
      console.log('PASS · 单组件锁与同组按钮独立修改、条件依赖、删除前项、双端布局、回退、解锁后修改')
    }
    {
      const id='REQ-SPLIT'
      await session('product','flow',id,'new',samplePath)
      const {ref,url}=await session('product','live',id,'--link')
      const v=(await publicGet('/view/open',new URL(url).hash.slice(1))).viewer
      const f={page:'alerts',ms:0,event:'start',selected:[[],[],[],[],[]],visible:[0,1],choices:[0,0],phase:'',attempt:0,files:0,downloads:0,error:false}
      const region={box:[3100,4200,1,1],point:true,targets:[],size:[944,398]}
      const parts=['后端核对权限','前端保留勾选','按钮改名'].map((text,i)=>({mark:i+1,text,to:'auto'}))
      const steps=[f,...parts.map(({mark})=>({...f,ms:mark*200,event:'mark',region:mark===3?
        {...region,targets:['批量导出'],spot:'action-0'}:
        mark===1?{...region,targets:['位置'],spot:'field-1'}:region})),{...f,event:'end',ms:3000}]
      const request={id,version:1,context:{voice:true},anchor:'告警列表',page:'alerts',path:'告警列表',
        text:parts.map(p=>p.text).join('。'),automatic:true,parts,steps}
      const invalid=structuredClone(request)
      invalid.parts[1].mark=1
      assert.equal((await sendNote(v,invalid)).error,'invalid_split')
      assert.equal((await session('product','preview',id)).prototype.comments?.length??0,0)
      const first=await sendNote(v,request)
      assert.deepEqual(first.notes.map(n=>n.number),['T1',1,2,3])
      assert.deepEqual((await sendNote(v,request)).notes.map(n=>n.number),['T1',1,2,3])
      const changed=structuredClone(request)
      changed.parts[1].to='product'
      assert.equal((await sendNote(v,changed)).error,'retry_conflict')
      const ready=await session('product','follow',id,ref)
      assert.deepEqual(ready.pending.map(n=>n.number),[3])
      await session('product','deliver',id,ref,ready.pending[0].key,'3','label','导出当前告警')
      await publicGet('/view/finish',v)
      const frontend=(await front(['assist',id])).tasks[0]
      assert.equal(frontend.origin.mark,2)
      assert.deepEqual(frontend.walkthrough.filter(f=>f.mark).map(f=>f.mark),[2])
      await front(['answer_point',id,'2',frontend.key,'fact','前端保存勾选','demo'])
      const reopened=await session('product','live',id,'--link')
      const v2=(await publicGet('/view/open',new URL(reopened.url).hash.slice(1))).viewer
      const resumed=await session('product','follow',id,reopened.ref)
      assert.deepEqual(resumed.pending.map(n=>n.number),[2])
      await session('product','deliver',id,reopened.ref,resumed.pending[0].key,'2','hint','选中项会保留')
      assert.equal((await back(['assist',id])).tasks[0].currentVersion,3)
      assert.deepEqual((await session('product','preview',id)).prototype.comments.map(n=>n.work.state),['waiting','done','done'])
      await publicGet('/view/finish',v2)
      console.log('PASS · 同一讲解拆三点、无效拆分回滚、重发幂等、结束走查后独立答复、重开续办')
    }
    {
      const req='REQ-IMPACT',ui=await peer('U01','ui')
      await setTeam(trial[0],{...members,devtest:['F01']})
      const dev=await peer('F01','devtest')
      const initial=JSON.parse(readFileSync(samplePath,'utf8'))
      initial.pages[0].actions.push({op:'next',to:'history',label:'查看下载'})
      writeFileSync(flowFile,JSON.stringify(initial))
      await session('product','flow',req,'new',flowFile)
      const room=await session('product','live',req,'--link')
      const browser=(await publicGet('/view/open',new URL(room.url).hash.slice(1))).viewer
      const view=()=>session('product','impact',req)
      const feed=()=>session('product','follow',req,room.ref)
      const propose=async(topic,text)=>session('product','change',req,(await view()).cursor,topic,text)
      const save=async(spec,version)=>sendNote(browser,{studio:'manual',id:req,version,stamp:(await view()).stamp,page:'*',spec})
      const p1='permission.history',p2='business.retention'
      initial.pages[0].componentLocks=[{ref:'action:批量导出',primary:true}]
      assert.equal((await save(initial,1)).version,2)
      assert.equal((await feed()).impacts.length,0)
      assert.equal((await view()).delta.kind,'locks')
      initial.pages[0].actions[1].label='下载历史'
      assert.equal((await save(initial,2)).version,3)
      assert.deepEqual((await feed()).impacts.map(t=>t.role),['front'])
      const first=await propose(p1,'主管能否查看组员的下载记录')
      assert.equal((await propose(p1,'主管能否查看组员的下载记录')).step,'unchanged')
      const oldCursor=(await view()).cursor
      const old=await propose(p2,'保留 60 天')
      const revised=await propose(p2,'保留 90 天')
      await refuse('stale_change','product','change',req,oldCursor,p2,'保留 60 天')
      assert.equal((await propose('business.unknown','未确定负责人')).step,'needs_scope')
      const ff=await front(['assist',req])
      assert.deepEqual(ff.impacts.map(t=>t.topic),['display.page'])
      assert.equal(ff.impacts[0].context.actions[0].label,'批量导出')
      assert.equal((await ui(['impact',req])).items.length,0)
      const reply=(t,text)=>['resolve_change',req,t.key,'fact',text,'脱敏样例']
      const feedback=reply(ff.impacts[0],'只需调整前端文案')
      await back(feedback,'not_assigned')
      assert.equal((await front(feedback)).step,'answered')
      assert.equal((await front(feedback)).step,'unchanged')
      assert.equal((await feed()).impactUpdates.length,1)
      assert.equal((await front(['impact',req])).mine.length,0)
      assert.deepEqual((await back(['assist',req])).impacts.map(t=>t.topic),[p1,p2])
      await back(reply(old.item,'旧规则'),'stale_change')
      await back(reply(revised.item,'待核实文件清理任务'))
      await back(['resolve_change',req,first.item.key,'gap','未找到组内授权实现','演练代码'])
      assert.deepEqual((await feed()).impactUpdates.map(t=>t.state),['gap','fact'])
      await setTeam(trial[0],{...members,devtest:['F01'],back:['B01',id]})
      const pick=await propose('technical.quota','核对容量额度')
      assert.equal(pick.item.state,'unassigned')
      assert.equal((await back(['impact',req])).mine.length,0)
      await session('product','assign_change',req,pick.item.key,'B01')
      const unique=(await back(['assist',req])).impacts
      assert.equal(unique.length,1)
      await back(reply(unique[0],'已有容量上限'))
      const followup=await propose('technical.quota','核对调整后的容量')
      assert.equal(followup.item.member,'B01')
      await back(reply(followup.item,'调整容量需要复核'))
      await publicGet('/view/finish',browser)
      console.log('PASS · 锁定静默、同页改名只交前端、权限与保留期分别核实、独立回填、去重与拒绝旧答、多人不群发')
      const accepted=await session('product','accept',req,(await view()).stamp,'user-demo')
      await session('product','compose',req,accepted.stamp,...one.slice(3,-3))
      const decide=async(topic,v)=>session('product','decide',req,(await view()).stamp,topic,'confirmed',v,'user-test')
      const approve=async()=>session('product','approve',req,(await view()).stamp)
      await decide(p1,'仅本人')
      await decide(p2,'保留 90 天')
      const pendingExpiry=await propose(p2,'临时改为 120 天')
      assert.equal((await propose(p2,'保留 90 天')).step,'reference')
      await back(reply(pendingExpiry.item,'已经撤回的规则'),'stale_change')
      await approve()
      const {exportRows}=await import('../pilot/discovery/project/service/index.mjs')
      assert.equal(exportRows({role:'访客',ids:[1]}),403)
      assert.equal(exportRows({role:'巡检员',ids:[1]})[0].id,1)
      for(const topic of [p1,p2,'display.page'])await dev(['verify_for',req,(await view()).stamp,topic,'sample',topic,'blocked','样例只实测导出权限，未覆盖下载业务','自测夹具'])
      const states=async()=>Object.fromEntries(section((await session('product','next')).document,req).devTests.map(t=>[t.topic,t.state]))
      const link=await b('walk',...trial,'--link')
      const portal=(await publicGet('/view/open',new URL(link.url).hash.slice(1))).viewer
      const edit=async(version)=>sendNote(portal,{studio:'manual',id:req,version,stamp:(await view()).stamp,page:'*',spec:initial})
      initial.pages[0].locks=['heading']
      const lockedResult=await edit(3);assert.equal(lockedResult.version,4,lockedResult.error)
      assert.equal((await get(req)).state,'已确认')
      initial.pages[0].actions[1].label='我的下载'
      assert.equal((await edit(4)).version,5)
      assert.deepEqual((await get(req)).decisions.map(t=>t.status),['confirmed','confirmed'])
      assert.deepEqual(await states(),{[p1]:'当前记录',[p2]:'当前记录','display.page':'待复验'})
      await session('product','accept',req,(await view()).stamp,'user-next')
      await approve()
      await setTeam(trial[0],{...members,devtest:['F01']})
      await decide(p1,'主管可查看组员记录')
      assert.deepEqual((await back(['impact',req])).mine.map(t=>t.topic),[p1])
      assert.deepEqual(await states(),{[p1]:'待复验',[p2]:'当前记录','display.page':'待复验'})
      await setTeam(trial[0],members)
      console.log('PASS · 同章权限和期限独立保留，锁不撤销确认，改按钮仅展示复验，权限变化仅权限证据失效')
    }
    await setTeam(trial[0],{product:[id],front:[id],back:[id],ui:[id],qa:[id]})
    console.log('PASS · 三工号独立接收、后端等待时文案和前端先改、追问并行、撤权与同锚点旧答拒绝')
  }
  {
    const rid='REQ-SAME'
    await session('product','flow',rid,'new',samplePath)
    const {ref,url}=await session('product','live',rid,'--link')
    const key=(await publicGet('/view/open',new URL(url).hash.slice(1))).viewer
    const follow=()=>session('product','follow',rid,ref)
    const send=text=>sendNote(key,{id:rid,version:1,automatic:true,page:'alerts',anchor:'位置',path:'告警列表',text})
    assert.equal((await send('请后端核对导出权限')).note.work.member,id)
    const mine=await follow()
    assert.equal(mine.myTasks[0].role,'back')
    assert.equal(mine.pending.length,0)
    assert.equal(mine.myTasks[0].candidates[0].topic,'permission.export')
    const task=mine.myTasks[0]
    await session('back','answer_point',rid,'1',task.key,'gap','没有接口材料','缺少业务项目')
    const gap=(await follow()).pending[0]
    assert.equal(gap.work.state,'gap')
    await session('product','deliver',rid,ref,gap.key,'1','question','你打算让谁使用导出？')
    await setTeam(trial[0],{product:[id],front:[id,'F01'],back:[id],ui:[id],qa:[]})
    assert.equal((await send('请前端核对当前页面行为')).note.work.state,'unassigned')
    const other=(await follow()).pending[0]
    writeFileSync(flowFile,JSON.stringify({number:2,delegate:'front',member:'F01',question:'请核对列表范围'}))
    assert.equal((await session('product','deliver',rid,ref,other.key,flowFile)).step,'delegated')
    const opened=(await session('product','preview',rid)).prototype
    assert.equal(opened.comments[1].work.member,'F01')
    assert.equal(opened.comments[0].work.state,'question')
    await publicGet('/view/finish',key)
    await setTeam(trial[0],{product:[id],front:[id],back:[id],ui:[id],qa:[id]})
    console.log('PASS · 本人兼任就地查证、缺依据追问、同角色多人不盲派、独立指定')
  }
  {
  const autoId='REQ-AUTO'
  const delay=ms=>new Promise(r=>setTimeout(r,ms))
  const nextAuto=async(state)=>{
    for(let t=0;t<35;t++){
      const r=(await publicGet('/view/read',walkKey)).boards.find(t=>t.id===autoId)
      if(r.edit?.state===state&&state||!state&&r.prototype.version===2)return r
      await delay(150)
    }
    throw Error('auto draft not ready')
  }
  const openView=async op=>(await publicGet('/view/open',new URL((await b(op,...trial,'--link')).url).hash.slice(1))).viewer
  await session('product','flow',autoId,'new',samplePath)
  const rename={id:autoId,version:1,automatic:true,page:'alerts',path:'告警列表',anchor:'批量导出',text:'把批量导出改成导出告警'}
  assert.equal((await sendNote(viewer,rename)).error,'unauthorized')
  const pendingEdit=await sendNote(walkKey,rename)
  assert.equal(pendingEdit.edit.state,'queued')
  assert.equal((await sendNote(walkKey,rename)).note.number,pendingEdit.note.number)
  await a('down');started=false
  await delay(350)
  await a('up');started=true
  viewer=await openView('view')
  walkKey=await openView('walk')
  const evolved=await nextAuto()
  assert.equal(evolved.prototype.comments.length,1)
  assert.equal(evolved.prototype.comments[0].handledVersion,2)
  assert.equal(evolved.prototype.pages[0].actions[0].label,'导出告警')
  assert(!evolved.prototype.accepted)
  assert.equal((await sendNote(walkKey,rename)).error,'stale_section')
  const unclear={...rename,version:2,anchor:'导出告警',text:'能否好看一点'}
  await sendNote(walkKey,unclear)
  const paused=await nextAuto('clarify')
  assert(!paused.prototype.comments[1].reply)
  const supplement={id:autoId,version:2,retry:2,detail:'改为下载告警'}
  assert.equal((await sendNote(viewer,supplement)).error,'unauthorized')
  assert.equal((await sendNote(walkKey,supplement)).edit.state,'queued')
  await delay(950)
  const revised=await session('preview',autoId)
  assert.equal(revised.prototype.pages[0].actions[0].label,'下载告警')
  assert.equal(revised.prototype.comments[1].details[0],supplement.detail)
  console.log('PASS · 意见驱动改稿，无 listen，重启补收、去重、旧版拒绝、页面补充重试和未自动确认')
  const last={...rename,version:3,anchor:'下载告警',text:'改为下载文件'}
  assert.equal((await sendNote(walkKey,last)).edit.state,'queued')
  await setTeam(trial[0],{product:[second],front:[],back:[],ui:[],qa:[]})
  assert.equal((await publicGet('/view/read',viewer)).error,'no_access')
  assert.equal((await sendNote(walkKey,comment)).error,'no_access')
  console.log('PASS · 公开健康页、一次性只读查看、独立身份校验及撤权失效')
  await delay(750)
  const afterRevoke=load((await a('report',...trial)).jsonFile).boards.find(t=>t.id===autoId)
  assert.equal(afterRevoke.prototype.version,3)
  assert.equal(afterRevoke.prototype.comments.at(-1).reply,undefined)
  console.log('PASS · 自动改稿排队期间撤权，保留意见且不写入新版')
  }
  await a('signout',second)
  await raw(C,main,['whoami'],'login_required')
  await b('logout')
  await raw(B,main,['whoami'],'login_required')
  await assert.rejects(post(cfg,'pair',{op:'whoami'}),/login_required/)
  assert.equal((await a('report',...other)).state,'等待产品原话')
  assert.equal((await a('report',...ops)).decisions.format,'JSON')
  console.log('PASS · 改版、旧回执拒绝、跨页差距、预测冲突、撤回、单角色撤权及登录失效。仅回环工具自测，未调用模型。')
}finally{
  if(started)await a('down')
  rmSync(tmp,{recursive:true,force:true,maxRetries:3})
}
