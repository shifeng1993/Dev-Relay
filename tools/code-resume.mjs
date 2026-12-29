// Only local MCP uses these edits. The Hub gets an opaque digest, never a patch.
import {inspectDev,devProgress} from './dev-work.mjs'
import {existsSync,lstatSync,readFileSync,writeFileSync,renameSync,linkSync,unlinkSync,mkdirSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
const sha=data=>createHash('sha256').update(data).digest('hex')
const check=(ok,why='code_conflict')=>{if(!ok)throw Error(why)}
const planPath=base=>join(base,'code.json')
const permit=base=>join(base,'allow-code')
export const enabled=base=>existsSync(permit(base))
export const hasPlan=base=>existsSync(planPath(base))
export function configure(base,mode){
 mkdirSync(base,{recursive:true,mode:0o700})
 if(mode==='allow-code')writeFileSync(permit(base),'1',{mode:0o600})
 if(mode==='deny-code')rmSync(permit(base),{force:true})
 if(mode==='forget-code')rmSync(planPath(base),{force:true})
}
const save=(base,journal)=>{
 const temp=planPath(base)+'.'+randomUUID()
 writeFileSync(temp,JSON.stringify(journal),{mode:0o600,flag:'wx',flush:true})
 renameSync(temp,planPath(base))
}
// Each step commits to its input/output bytes. After publication the original
// text fragments can be dropped while the sealed digest remains reproducible.
function summary({before,after,fragment,...metadata}){
 return {...metadata,fragment:before===undefined&&after===undefined?fragment:sha(JSON.stringify([before,after]))}
}
const proof=plan=>sha(JSON.stringify({...plan,steps:plan.steps.map(summary)}))
export function belongs(base,job){
 const {plan,draft}=JSON.parse(readFileSync(planPath(base),'utf8'))
 return proof(plan)===draft&&JSON.stringify(plan.job)===JSON.stringify(job)
}
const exact=(value,names)=>value&&Object.keys(value).sort().join(',')===names
const schema=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false})
const text={type:'string'}
export const codeTools=[
 {name:'patrol_code_plan',description:'明确获准修改代码且已领取实现任务后，写之前一次登记本地精确替换步骤。仅本地保存，按顺序填写 Git 根目录相对文件、唯一原文 before、替换后 after。不要放凭据。然后逐个调用 patrol_code_step。',
  inputSchema:schema({key:text,edits:{type:'array',minItems:1,maxItems:16,items:schema({file:text,before:text,after:text})}})},
 {name:'patrol_code_step',description:'只执行已登记的下一步，step 为返回的 next 整数。不要通过 shell 改写计划文件。',inputSchema:schema({step:{type:'integer',minimum:1}})},
 {name:'patrol_code_continue',description:'仅对本机已登记且已接回的原任务，无参数执行原计划剩余替换。遇到冲突停止，不提交。',inputSchema:schema({})}
]
function pathFor(root,file,asset=false){
 check(typeof file==='string'&&file.length<220&&(file==='api/src/filter-policy.json'||asset&&/^(?:web\/index\.html|(?:web|api)\/package(?:-lock)?\.json)$/.test(file)||/^[\p{L}\p{N}_./ -]+\.(?:[cm]?[jt]sx?|vue|css|scss|java|kt|go|py|rs|cs)$/u.test(file))
  &&!file.split('/').some(s=>!s||/^[. ]|[. ]$|^(?:node_modules|vendor|con|nul|prn|aux|com\d|lpt\d)(\.|$)/i.test(s)),'code_path')
 let path=root
 for(const part of file.split('/')){
  path=join(path,part)
  check(existsSync(path)&&!lstatSync(path).isSymbolicLink(),'code_path')
 }
 return path
}
function read(root,file,asset=false){
 const path=pathFor(root,file,asset),stat=lstatSync(path)
 check(stat.isFile()&&stat.size<=1024*1024&&stat.nlink===1,'code_path')
 const raw=readFileSync(path),value=raw.toString('utf8')
 check(!value.includes('\0')&&raw.equals(Buffer.from(value)),'code_path')
 return {path,value,mode:stat.mode&0o777}
}
function replace(value,{before,after}){
 check(typeof before==='string'&&before&&typeof after==='string'&&before!==after&&!after.includes('\0')&&Buffer.from(after).toString()===after,'code_anchor')
 const index=value.indexOf(before)
 check(index>=0&&index===value.lastIndexOf(before),'code_anchor')
 const result=value.slice(0,index)+after+value.slice(index+before.length)
 check(Buffer.byteLength(result)<=1024*1024,'code_size')
 return result
}
const rootOf=git=>resolve(git('rev-parse','--show-toplevel'))
function tracked(git,root,file){
 const entry=git('-C',root,'--literal-pathspecs','ls-files','-v','--stage','-z','--',file)
 check(/^H 100644 [a-f0-9]+ 0\t/.test(entry)&&entry.split('\t')[1]===file+'\0','code_path')
}
export function prepareCode(base,git,job,edits){
 check(enabled(base),'code_disabled')
 check(!hasPlan(base),'code_in_progress')
 check(Array.isArray(edits)&&edits.length>0&&edits.length<=16&&Buffer.byteLength(JSON.stringify(edits))<=131072,'code_size')
 const root=rootOf(git),values=new Map()
 const steps=edits.map(edit=>{
  check(exact(edit,'after,before,file'),'code_arguments')
  const {file}=edit
  const {value,mode}=read(root,file)
  tracked(git,root,file)
  const from=values.get(file)??value,to=replace(from,edit)
  values.set(file,to)
  return {...edit,mode,from:sha(from),to:sha(to)}
 })
 const plan={job,steps,nonce:randomUUID()}
 return {plan,draft:proof(plan),done:0}
}
export function recordCode(base,state){
 check(!hasPlan(base),'code_in_progress')
 save(base,state)
}
export function progress(state){
 const {plan,done}=state
 if(plan.scope)return devProgress(state)
 return {step:done===plan.steps.length?'review':'planned',completed:done,total:plan.steps.length,
  ...(done<plan.steps.length?{next:done+1}:{})}
}
export function inspectCode(base,git){
 const state=JSON.parse(readFileSync(planPath(base),'utf8'))
 const {plan,draft,done,intent}=state
 check(proof(plan)===draft&&Number.isInteger(done)&&done>=0&&done<=plan.steps.length,'code_invalid')
 if(plan.scope)return inspectDev(base,git,state)
 check(enabled(base),'code_disabled')
 const root=rootOf(git),expected=new Map()
 for(const [i,item] of plan.steps.entries()){
  if(!expected.has(item.file))expected.set(item.file,{hash:item.from,mode:item.mode})
  if(i<done)expected.get(item.file).hash=item.to
 }
 const changes=git('-C',root,'status','--porcelain=v2','-z','--untracked-files=all','--ignore-submodules=none')
 for(const line of changes.split('\0').filter(Boolean)){
  const match=/^1 \.M N\.\.\. 100644 100644 100644 [a-f0-9]+ [a-f0-9]+ (.+)$/.exec(line)
  check(match&&expected.has(match[1]),'dirty_workspace')
 }
 for(const [file,{hash,mode}] of expected){
  tracked(git,root,file)
  const current=read(root,file)
  check(current.mode===mode)
  const actual=sha(current.value)
  // Only an in-flight atomic replacement can be one step ahead of our cursor.
  if(intent&&plan.steps[done]?.file===file&&actual===plan.steps[done].to){
   state.done++
   delete state.intent
  }else check(actual===hash)
 }
 return state
}
// Publish without ever replacing a concurrently created file. Hold the original
// next to it until the exact bytes have been verified. Uncertain I/O fails closed.
function publish(root,item,original,value){
 const path=original.path,tmp=path+'.patrol-'+randomUUID(),old=tmp+'.original'
 writeFileSync(tmp,value,{mode:item.mode,flag:'wx',flush:true})
 try{
  check(read(root,item.file).value===original.value)
  renameSync(path,old)
  try{
   check(lstatSync(old).isFile()&&sha(readFileSync(old))===item.from)
   linkSync(tmp,path)
  }catch(e){
   if(!existsSync(path)){linkSync(old,path);unlinkSync(old)}
   throw e
  }
  check(sha(readFileSync(old))===item.from)
  unlinkSync(old)
 }finally{if(existsSync(tmp)&&sha(readFileSync(tmp))===item.to)unlinkSync(tmp)}
}
export function applyStep(base,git,approved){
 const state=inspectCode(base,git)
 check(state.draft===approved.draft&&state.done===approved.done)
 const item=state.plan.steps[state.done],root=rootOf(git)
 const original=read(root,item.file)
 check(sha(original.value)===item.from&&original.mode===item.mode)
 const value=replace(original.value,item)
 check(sha(value)===item.to)
 save(base,{...state,intent:true})
 publish(root,item,original,value)
 const done=state.done+1
 state.plan.steps=state.plan.steps.map((s,i)=>i<done?summary(s):s)
 save(base,{...state,done})
 return inspectCode(base,git)
}

export {sha,read,tracked,replace,publish,save,proof,check,rootOf}
