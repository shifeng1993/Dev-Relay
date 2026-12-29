// A local grant pins the trusted tests and source scope, never the changes.
// No shell strings, credentials, test output or source sent to the Hub.
import {readFileSync,existsSync,rmSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHmac,randomUUID} from 'node:crypto'
import {sha,read,replace,publish,save,proof,check,rootOf} from './code-resume.mjs'
import {policyFile,rulesOf,pairedStamp} from './rule-bundle.mjs'
import {pairedRun,baseOf} from './sync-client.mjs'
import {legacyFiles,stackFiles,stackEditable,runStack} from './stack-runner.mjs'
import {runUnits} from './dev-runner.mjs'
const maximum=4
const permit=base=>join(base,'allow-dev')
export const devEnabled=base=>existsSync(permit(base))
const text={type:'string'}
const schema=properties=>({type:'object',additionalProperties:false,properties,required:Object.keys(properties)})
export const devTools=[
 {name:'patrol_dev_test',description:'本人明确授权开发时，领取实现后直接调用。按工作区授权运行本地单测或真实告警工程联调（后端接口，前端构建+接口+浏览器），返回失败原因、可改文件和 revision，无需提前列步骤。重开后先复测。',inputSchema:schema({})},
 {name:'patrol_dev_fix',description:'只用于修复已测失败。传最新 revision、可改文件、唯一原文 before、替换文本 after。一次只改一处，自动复测。不要改测试、绕过断言、提交或推送。',inputSchema:schema({revision:text,file:text,before:text,after:text})}
]
const allowed=f=>/^src\/.+\.m?js$/.test(f)&&!/(^|\/)(__tests__|tests?|fixtures?|mocks?|scripts?|vendor|generated)\/|\.(test|spec|config)\./i.test(f)
const suite=f=>/^tests?\/.+\.test\.mjs$/.test(f)
function list(git){
 const entries=git('ls-files','--full-name','-z','--',':(top)src',':(top)test',':(top)tests').split('\0').filter(f=>allowed(f)||suite(f))
 check(entries.some(suite),'no_tests')
 check(entries.some(allowed)&&entries.length<=128&&entries.join('').length<=12500,'dev_scope')
 return entries
}
function readSet(git,files){
 const root=rootOf(git),snapshot={},meta=[]
 let bytes=0
 const index=new Set(git('-C',root,'ls-files','-v','--stage','-z','--',...(files.includes('web/index.html')?stackFiles:['src','test','tests'])).split('\0')
  .filter(line=>/^H 100644 [a-f0-9]+ 0\t/.test(line)).map(line=>line.split('\t')[1]))
 for(const file of files){
  check(index.has(file),'code_path')
  const {value,mode}=read(root,file,true)
  bytes+=Buffer.byteLength(value)
  check(bytes<=4*1024*1024,'dev_scope')
  snapshot[file]=value
  meta.push({file,hash:sha(value),mode})
 }
 return {snapshot,meta}
}
function scope(git,stack){
 const files=stack?(existsSync(join(rootOf(git),policyFile))?stackFiles:legacyFiles):list(git),{meta}=readSet(git,files)
 return {...(stack?{stack:true}:{}),head:git('rev-parse','HEAD'),branch:git('branch','--show-current'),remote:sha(git('config','--get','remote.origin.url')),meta}
}
// Changes to the tests, source list or route require a new opt-in. A fresh
// task on a newer commit still seals its own exact source hashes and HEAD.
function grantId({branch,remote,meta,stack}){
 if(stack)return 'stack:'+sha(JSON.stringify([branch,remote,meta.map(m=>stackEditable(m.file,'front')||stackEditable(m.file,'back')?m.file:m)]))
 return sha(JSON.stringify([branch,remote,meta.map(m=>allowed(m.file)?m.file:m)]))
}
export function allowDev(base,git,stack=false){
 const grant=scope(git,stack)
 mkdirSync(base,{mode:0o700,recursive:true})
 writeFileSync(permit(base),grantId(grant),{mode:0o600,flush:true})
}
export const denyDev=base=>rmSync(permit(base),{force:true})
function verifyGrant(base,scope){
 check(devEnabled(base),'dev_disabled')
 check(grantId(scope)===readFileSync(permit(base),'utf8'),'dev_scope_changed')
}
function sign(base,state){
 const {signature,...data}=state
 return createHmac('sha256',readFileSync(join(base,'identity'))).update(JSON.stringify(data)).digest('hex')
}
function store(base,state){
 state.signature=sign(base,state)
 save(base,state)
}
export function startDev(base,git,job,role,stamp,requirement){
 check(devEnabled(base),'dev_disabled')
 const stack=readFileSync(permit(base),'utf8').startsWith('stack:')
 if(stack)check(['front','back'].includes(role),'dev_scope')
 const plan={job,steps:[],nonce:randomUUID(),scope:scope(git,stack),...(stack?{role}:{})}
 if(stack&&plan.scope.meta.some(m=>m.file===policyFile)){
  const linked=pairedStamp(requirement,stamp)
  if(linked)plan.stamp=linked
 }
 verifyGrant(base,plan.scope)
 const state={plan,draft:proof(plan),done:0,history:[]}
 state.signature=sign(base,state)
 return state
}
export function inspectDev(base,git,state){
 check(state.signature===sign(base,state),'code_invalid')
 const {scope}=state.plan
 verifyGrant(base,scope)
 check(git('rev-parse','HEAD')===scope.head&&git('branch','--show-current')===scope.branch&&sha(git('config','--get','remote.origin.url'))===scope.remote,'workspace_changed')
 const expected=new Map(scope.meta.map(item=>[item.file,{...item}]))
 const changed=new Set()
 for(const edit of state.history){
  check(expected.get(edit.file)?.hash===edit.from,'code_invalid')
  expected.get(edit.file).hash=edit.to
  changed.add(edit.file)
 }
 const current=readSet(git,[...expected.keys()])
 if(state.intent){
  const e=state.intent
  if(sha(current.snapshot[e.file])===e.to){
   changed.add(e.file)
   expected.get(e.file).hash=e.to
   state.history.push(e)
  }
  delete state.intent
 }
 const status=git('-C',rootOf(git),'status','--porcelain=v2','-z','--untracked-files=all','--ignore-submodules=none')
 for(const line of status.split('\0').filter(Boolean)){
  const m=/^1 \.M N\.\.\. 100644 100644 100644 [a-f0-9]+ [a-f0-9]+ (.+)$/.exec(line)
  check(m&&changed.has(m[1]),expected.has(m?.[1])?'code_conflict':'dirty_workspace')
 }
 check(JSON.stringify(current.meta)===JSON.stringify([...expected.values()]))
 return state
}
export function devProgress(state){
 return {mode:'dev',...(state.plan.scope.stack?{suite:'integration',stage:state.last?.stage}:{}),repairs:state.history.length,step:state.last?.step??'untested',reason:state.last?.reason,
  passed:state.last?.passed,failed:state.last?.failed,remaining:maximum-state.history.length}
}
function revision(state){
 return sha(JSON.stringify([state.draft,state.history]))
}
export async function runDev(base,git,state,args,authorize,fresh,receipt,sync){
 const files=state.plan.scope.meta.map(item=>item.file)
 const stack=state.plan.scope.stack
 const paired=!!state.plan.stamp
 const editable=paired&&state.plan.role==='back'?file=>file===policyFile:stack?file=>stackEditable(file,state.plan.role):allowed
 if(args){
  const {file,before,after}=args
  check(state.history.length<maximum,'repair_limit')
  check(state.last?.step==='failed'&&args.revision===revision(state),'dev_stale')
  check(files.includes(file)&&editable(file),'dev_scope')
  check(JSON.stringify(args).length<=32768,'code_size')
  const root=rootOf(git)
  const orig=read(root,file),value=replace(orig.value,{before,after})
  if(stack)check(!/\b(?:eval|Function|require|fetch|WebSocket|XMLHttpRequest|process|globalThis|import)\b|node:|https?:|\.(?:query|execute|literal)\s*\(/.test(after),'dev_scope')
  if(paired){
   if(file===policyFile)rulesOf(JSON.parse(value))
   const current=await sync({op:'read',base:baseOf(readSet(git,files).snapshot)})
   check(current.version===state.last.version,'dev_stale')
  }
  const edit={file,from:sha(orig.value),to:sha(value)}
  await authorize()
  const verified=await fresh()
  check(revision(verified)===revision(state),'dev_stale')
  delete state.last
  store(base,{...state,intent:edit})
  publish(root,edit,orig,value)
  state.history.push(edit)
  store(base,state)
 }
 await authorize()
 const verified=await fresh()
 check(revision(verified)===revision(state),'dev_stale')
 const {snapshot,meta}=readSet(git,files)
 // Check the very bytes passed to the runner, including the immutable tests.
 const hashes=new Map(state.plan.scope.meta.map(item=>[item.file,item.hash]))
 for(const e of state.history)hashes.set(e.file,e.to)
 check(meta.every(item=>hashes.get(item.file)===item.hash))
 const outcome=paired?await pairedRun(rootOf(git),snapshot,state.plan.role,sync,state.history.length>0):stack?await runStack(rootOf(git),snapshot,state.plan.role):runUnits(snapshot)
 check(revision(await fresh())===revision(state),'dev_stale')
 if(outcome.step==='failed'&&state.history.length>=maximum){
  outcome.step='blocked'
  outcome.reason='repair_limit'
 }
 const failure=outcome.failures?.[0]?.stage
 const stage=stack?(failure==='contract'?'api':failure??(outcome.step==='passed'?outcome.stages.at(-1):'environment')):undefined
 if(stack&&stage==='api'&&state.plan.role==='front'&&outcome.step==='failed'){
  outcome.step='blocked'
  outcome.reason='backend_required'
 }
 const {step,passed,failed,reason}=outcome
 const from=revision(state)
 const version=outcome.version
 const ref=step==='waiting'?undefined:await receipt(step,passed,failed,sha(JSON.stringify([from,step,passed,failed,reason,stage,version])),stage,version)
 check(revision(await fresh())===from,'dev_stale')
 state.last={step,passed,failed,reason,ref,version,...(stack?{stage}:{})}
 store(base,state)
 return {...devProgress(state),version,contract:state.plan.stamp,revision:from,receipt:ref,stages:outcome.stages,editable:files.filter(editable),tests:stack?files.filter(f=>/test\/|smoke/.test(f)):files.filter(suite),failures:outcome.failures}
}
