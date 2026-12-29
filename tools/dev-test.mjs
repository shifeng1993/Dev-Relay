// Runs in a disposable directory containing only approved project sources/tests.
// Use only on trusted repositories. Node permissions are not an OS sandbox.
import {run} from 'node:test'
import {registerHooks} from 'node:module'
import {writeSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {resolve,relative} from 'node:path'
const cwd=process.cwd()
const files=process.argv.slice(2)
const allowed=new Set(files.map(p=>pathToFileURL(resolve(p)).href))
const tests=files.filter(f=>!f.startsWith('src/')).map(f=>resolve(f))
const testURLs=new Set(tests.map(f=>pathToFileURL(f).href))
const safe=new Set(['node:test','node:assert','node:assert/strict'])
let refused=false
registerHooks({resolve(spec,ctx,next){
 if(testURLs.has(ctx.parentURL)&&safe.has(spec))return next(spec,ctx)
 const target=next(spec,ctx)
 if(!allowed.has(target.url)||testURLs.has(target.url)&&allowed.has(ctx.parentURL)&&!testURLs.has(ctx.parentURL)){
  refused=true
  throw Error('module_not_allowed')
 }
 return target
}})
const events=run({files:tests,isolation:'none',concurrency:1,timeout:3000})
const failures=[]
let result,issue,emptyFiles=0
const brief=x=>String(x).replaceAll(cwd,'.').replace(/\b(?:Bearer\s+|sk-)[\w.-]+/gi,'[redacted]').slice(0,420)
for(const key of ['fetch','WebSocket','EventSource','process','navigator'])Object.defineProperty(globalThis,key,{value:undefined})
for await(const {type,data} of events){
 // Node 22 omits the location for an empty file. Node 26 reports a synthetic
 // test named after the absolute path at 1:1. Neither is an executed test.
 if(type==='test:pass'&&(!data.file||(
  data.nesting===0&&data.line===1&&data.column===1&&data.name===data.file&&tests.includes(data.file)
 ))){
  emptyFiles++
  issue='empty_test_file'
 }
 if(type==='test:fail'){
  const error=data.details.error
  if(error.failureType==='subtestsFailed')continue
  const cause=error.cause??error
  if(!['ERR_ASSERTION'].includes(cause.code)&&!['TypeError','ReferenceError','SyntaxError'].includes(cause.name))issue='runner_error'
  if(failures.length<5)failures.push({test:brief(data.name),file:relative(cwd,data.file??cwd),line:data.line,error:brief(cause.message)})
 }
 if(type==='test:summary'&&!data.file)result=data
}
if(!result)throw Error('missing_summary')
const {passed:reported,failed,skipped,todo,cancelled}=result.counts
const passed=reported-emptyFiles
const reason=refused?'module_not_allowed':issue||((skipped||todo||cancelled||!(passed+failed)||!result.success&&!failed)?'incomplete_tests':undefined)
writeSync(3,JSON.stringify({step:reason?'blocked':failed?'failed':'passed',reason,passed,failed,failures}))
