import {randomBytes} from 'node:crypto'
import {join} from 'node:path'
import {check,hash,seats} from './common.mjs'
export * from './common.mjs'
import {DatabaseSync} from 'node:sqlite'
import {project,service,candidates} from '../discovery/engine.mjs'
export function transact(dir,scope,fn,create=false){
  const db=new DatabaseSync(join(dir,'workspace.sqlite'),{open:true})
  try{
    db.exec('PRAGMA busy_timeout=4000; BEGIN IMMEDIATE')
    if(create)db.exec('CREATE TABLE desk(id INTEGER PRIMARY KEY, data TEXT NOT NULL)')
    const state=create?{scope,notes:[],reads:{},events:[]}:
      JSON.parse(db.prepare('SELECT data FROM desk WHERE id=1').get().data)
    check(hash(state.scope)===hash(scope),'scope_mismatch')
    const before=create?null:JSON.stringify(state)
    const out=fn(db,state)
    if(before!==JSON.stringify(state))db.prepare('INSERT OR REPLACE INTO desk VALUES(1,?)').run(JSON.stringify(state))
    db.exec('COMMIT')
    return out
  }finally{db.close()}
}
const prose=(s,n=6)=>typeof s==='string'&&s.trim().length>=n&&s.length<=360&&!/[<>\x00-\x1f]|sk-[\w-]{12,}|https?:\/\//i.test(s)
function prd([method,goal,boundary,acceptance]){
  check(['handbook','fallback'].includes(method)&&[goal,boundary,acceptance].every(t=>prose(t)),'draft_fields')
  return {method,goal,boundary,acceptance}
}
const short=()=>randomBytes(10).toString('hex')
const client={product:'dsh-product',front:'codex',back:'dsh-back',qa:'claude'}
export function desk(db,s,role,route,employeeNo){
  const data=project()
  const api=service(db,{data,scope:s.scope,recovery:true})
  const product={role:'product',client:client.product},actor={role,client:client[role]}
  const status=()=>s.id?api(product,{op:'status',id:s.id}):null
  const log=(op,info={})=>{
    const event={receipt:short(),employeeNo,role,route,op,at:new Date().toISOString(),revision:status()?.version,...info}
    s.events.push(event)
    return event.receipt
  }
  function evidence(x){
    const jobs=[...Object.values(x.reviews),...Object.values(x.qa)].map(t=>t.job)
    return s.notes.filter(t=>jobs.includes(t.job))
  }
  function report(){
    const x=status()
    const notes=x?evidence(x):[]
    const completed=!!s.returned&&!!x&&x.total>0&&x.queue.length===0&&s.returned.revision===x.version
    const mismatches=notes.filter(n=>(n.prediction==='match')!==n.tests.every(t=>t.pass)).map(n=>n.receipt)
    return {...s.scope,requirementId:s.id,revision:x?.version,state:x?.state??'等待产品原话',
      requirement:x?.text,clarification:x?.clarification,decisions:x?.answers,prd:s.prd,delta:x?.delta,
      waiting:x?.queue.map(j=>({role:owner(j),module:j.label})),passed:x?.passed??0,total:x?.total??0,
      evidence:notes,predictionDisagreements:mismatches,returned:s.returned,chainComplete:completed,
      samplePassed:!!x?.total&&x.total===x.passed&&x.queue.length===0,events:s.events,
      expectedReceipts:completed?[...notes.map(n=>({employeeNo:n.employeeNo,role:n.role,route:n.route,receipt:n.receipt})),
        {employeeNo:s.returned.employeeNo,role:'product',route:s.events.find(e=>e.receipt===s.returned.receipt).route,receipt:s.returned.receipt}]:[],
      modelVerified:false,handbookVerified:false,mode:s.mode,scopeOfTest:'脱敏样例。席位回执不能证明模型、人员身份或原会话。'}
  }
  const owner=j=>seats.find(k=>client[k]===j.client)
  function view(){
    const x=status()
    if(!x)return {step:role==='product'?'intake':'waiting'}
    if(x.state==='已撤回')return {step:'withdrawn'}
    if(role==='product'){
      const base={revision:x.version,text:x.text,decisions:x.answers,history:data.history[x.history],prd:s.prd}
      if(!x.topic)return {...base,step:'locate',question:'巡检记录是否指告警列表里的告警？当前样例只支持告警批量导出。'}
      if(x.next)return {...base,step:'answer',field:x.fields.find(f=>!x.answers[f.key]).key,question:x.next,options:x.options}
      if(!x.plans.length)return {...base,step:s.prd?'publish':'draft',ticket:s.author===employeeNo?s.approval:undefined}
      if(x.queue.length)return {...base,step:'waiting',pending:x.queue.map(j=>owner(j)+' / '+j.label)}
      if(!s.returned&&!s.resultKey)s.resultKey=short()
      return {step:s.returned?'done':'summarize',ticket:s.returned?undefined:s.resultKey,report:report()}
    }
    const [job]=api(actor,{op:'inbox'})
    if(role==='qa'&&x.plans.some(p=>!x.reviews[p.module]))return {step:'waiting'}
    if(!job)return {step:x.plans.length?'quiet':'waiting'}
    const {id,version,job:key}=job
    const item=api(actor,{op:'read',id,version,job:key})
    const readId=hash([key,employeeNo])
    if(!s.reads[readId])s.reads[readId]={ticket:short(),receipt:log('read',{job:key}),reference:item.reference}
    const read=s.reads[readId]
    check(read.reference===item.reference,'project_changed')
    const symbols=[...item.code.matchAll(/function\s+(\w+)\s*\(/g)].map(m=>m[1])
    return {step:'submit',ticket:read.ticket,revision:version,job:key,requirement:x.text,decisions:item.answers,
      prd:s.prd,source:job.path,questions:job.questions,criteria:job.checks,api:item.api,symbols,code:item.code,
      review:role==='qa'?s.notes.find(n=>n.job===item.review.job)?.analysis:undefined}
  }
  function act(args){
    check(Array.isArray(args)&&args.length<=10&&args.every(a=>typeof a==='string'&&a.length<=400),'invalid_args')
    const [op,...p]=args
    if(op==='next'&&!p.length)return view()
    const x=status()
    if(op==='submit'){
      check(role!=='product'&&p.length===4,'role_or_arguments')
      const [ticket,symbol,prediction,analysis]=p
      const prior=s.notes.find(n=>n.ticket===ticket&&n.role===role&&n.employeeNo===employeeNo)
      if(prior){
        check(prior.revision===x.version,'stale_version')
        check(prior.symbol===symbol&&prior.prediction===prediction&&prior.analysis===analysis,'conflicting_retry')
        return {step:'replayed',...prior}
      }
      const task=view()
      check(task.step==='submit'&&task.ticket===ticket,'stale_or_unread')
      check(task.symbols.includes(symbol)&&['match','gap'].includes(prediction)&&prose(analysis,10)&&analysis.includes(symbol),'evidence_required')
      const read=s.reads[hash([task.job,employeeNo])]
      const result=api(actor,{op:'work',id:s.id,version:x.version,job:task.job,reference:read.reference})
      check(result.status==='applied','not_applied')
      const note={employeeNo,job:task.job,revision:x.version,role,route,ticket,symbol,prediction,analysis,source:task.source,reference:read.reference,
        tests:result.tests,readReceipt:read.receipt,receipt:log('submit',{job:task.job})}
      s.notes.push(note)
      return {step:'recorded',...note}
    }
    check(role==='product','product_only')
    if(op==='intake'){
      check(p.length===1&&prose(p[0],2),'bad_text')
      if(x){check(x.text===p[0],'one_requirement_per_scope');return view()}
      const topics=candidates(data.catalog,p[0])
      check(!topics.length||(topics.length===1&&topics[0].id==='download'),'sample_only')
      s.id='PL'+short().slice(0,8).toUpperCase()
      api(product,{op,id:s.id,text:p[0]})
    }else{
      check(x&&x.state!=='已撤回','inactive')
      const write=(op,extra={})=>api(product,{op,id:s.id,version:x.version,...extra})
      if(op==='locate'&&p.length===1){
        check(p[0]==='告警批量导出','sample_only')
        write(op,{text:p[0]})
      }else if(op==='answer'&&p.length===2){
        write('reply',{field:p[0],value:p[1]})
      }else if(op==='correct'&&p.length===2){
        check(!x.plans.length&&x.answers[p[0]]!==p[1],'draft_answer_only')
        write('correct',{field:p[0],value:p[1]})
        delete s.prd;delete s.approval
      }else if(op==='draft'&&p.length===4){
        check(!x.next&&!x.plans.length,'draft_not_ready')
        s.prd=prd(p);s.author=employeeNo;s.approval=short()
      }else if(op==='publish'&&p.length===1){
        check(s.prd&&s.author===employeeNo&&s.approval===p[0]&&!x.plans.length,'confirmation_required')
        write('confirm');delete s.approval
      }else if(op==='revise'&&p.length===7){
        check(String(x.version)===p[0]&&x.plans.length&&x.answers[p[1]]!==p[2],'stale_or_unchanged')
        s.prd=prd(p.slice(3))
        write('revise',{field:p[1],value:p[2]})
        delete s.resultKey;delete s.returned
      }else if(op==='withdraw'&&p.length===1&&String(x.version)===p[0]){
        write(op);delete s.resultKey;delete s.returned
      }else if(op==='summarize'&&p.length===2){
        check(!s.returned&&s.resultKey===p[0]&&!x.queue.length&&x.total>0,'not_ready')
        check(prose(p[1],10)&&p[1].match(/[0-9]+\/[0-9]+/g)?.every(score=>score===x.passed+'/'+x.total),'score_required')
        s.returned={employeeNo,revision:x.version,text:p[1],receipt:log(op)}
        return view()
      }else throw Error('invalid_command')
    }
    const receipt=log(op)
    return {...view(),receipt}
  }
  return {report,act}
}
