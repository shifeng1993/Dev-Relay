import {preselect} from './build-matrix.mjs'
import {writeInput} from './workspace.mjs'
// Only trusted projects with a local grant. This temporary copy is NOT an OS sandbox.
import {writeFileSync,existsSync,mkdtempSync,mkdirSync,rmSync,realpathSync,symlinkSync,lstatSync} from 'node:fs'
import {join,dirname,delimiter,isAbsolute} from 'node:path'
import {tmpdir,homedir} from 'node:os'
import {command,environment} from './local-process.mjs'
const win=process.platform==='win32'
function output(step,reason,stages,passed=0,failed=0,failures=[]){
 return {step,reason,stages,passed,failed,failures}
}
function program(name,args){
 // Only fixed tool names and allowlisted script IDs may reach cmd.exe.
 if(!/^(npm|yarn|pnpm|mvn|go)$/.test(name)||!args.every(s=>/^[A-Za-z0-9_:./=-]+$/.test(s)))throw Error('unsupported_tool')
 const bins=win&&name!=='go'?[name+'.cmd',name+'.exe']:[name+(win?'.exe':'')]
 const path=(process.env.PATH||'').split(delimiter).filter(isAbsolute)
  .flatMap(dir=>bins.map(bin=>join(dir,bin))).find(p=>existsSync(p))
 if(!path)throw Error('missing_tool')
 if(path.endsWith('.cmd')){
  if(/[%!"^&|<>]/.test(path))throw Error('unsupported_tool')
  return [join(process.env.SystemRoot,'System32','cmd.exe'),['/d','/s','/c','""'+path+'" '+args.join(' ')+'"']]
 }
 return [path,args]
}
function steps(t){
 if(t.kind==='maven')return [['package','mvn',['-B','-o','-ntp','package']]]
 if(t.kind==='go')return [['test','go',['test','-count=1','-json','./...']],['build','go',['build','./...']]]
 return ['test','build'].filter(k=>t[k]).map(k=>[k,t.manager,['run',t[k]]])
}
export function commands(target){
 return steps(target).map(([stage,name,args])=>({stage,command:[name,...args].join(' ')}))
}
function counts(kind,text){
 if(kind==='maven'){
  const summary=[...text.matchAll(/Tests run:\s*(\d+), Failures:\s*(\d+), Errors:\s*(\d+), Skipped:\s*(\d+)([^\n]*)/g)]
    .filter(m=>!m[5].includes('Time elapsed'))
  return summary.reduce(([ok,bad],m)=>[ok+Math.max(0,m[1]-m[2]-m[3]-m[4]),bad+Number(m[2])+Number(m[3])],[0,0])
 }
 const summary=text.split(/\r?\n/).findLast(line=>/^\s*Tests\s*:?\s+\d+/.test(line))
 return ['pass','fail'].map(word=>Number(summary?.match(new RegExp('(\\d+) '+word+'(?:ed)?\\b'))?.[1]||
  text.match(new RegExp('(?:# |ℹ )'+word+' (\\d+)'))?.[1]||0))
}
export function dependencies(root,copy,t){
 let path=t.dir,found=false
 while(true){
  const src=join(root,path,'node_modules')
  if(existsSync(src)){
   if(!lstatSync(src).isDirectory())throw Error('invalid_dependencies')
   symlinkSync(src,join(copy,path,'node_modules'),win?'junction':'dir')
   found=true
  }
  if(path==='.')break
  path=dirname(path)
 }
 if(!found)throw Error('dependencies_missing')
}
export async function runWorkspace(root,{snapshot,meta},t){
 const home=realpathSync(mkdtempSync(join(tmpdir(),'relay-work-')))
 const stages=[]
 const blocked=reason=>output('blocked',reason,stages)
 let passed=0,failed=0
 try{
  const copy=join(home,'repo')
  for(const {file,mode} of meta){
   const path=join(copy,file)
   mkdirSync(dirname(path),{recursive:true})
   if(t.selector?.entry===file){
    const code=preselect(snapshot[file].toString('utf8'),t)
    writeFileSync(path,code,{mode:mode&0o700,flag:'wx'})
   }else writeInput(snapshot,file,path,mode&0o700)
  }
  const cwd=join(copy,t.dir)
  const env={...environment(home),CI:'true',NO_COLOR:'1'}
  if(t.role==='front'){
   if(t.interactive)return blocked('interactive_build')
   if(!t.test&&!t.build)return blocked('no_scripts')
   if(t.selector&&!meta.some(m=>m.file===t.selector.entry))return blocked('interactive_build')
   dependencies(root,copy,t)
   Object.assign(env,{npm_config_offline:'true',YARN_ENABLE_NETWORK:'0',COREPACK_ENABLE_NETWORK:'0'})
  }
  if(t.kind==='go'){
   const path=process.env.GOPATH?.split(delimiter)[0]||join(homedir(),'go')
   Object.assign(env,{GOPROXY:'off',GOTOOLCHAIN:'local',GOENV:'off',GOMODCACHE:process.env.GOMODCACHE||join(path,'pkg','mod')})
  }
  if(t.kind==='maven'){
   if(process.env.JAVA_HOME)env.JAVA_HOME=process.env.JAVA_HOME
   const repo=join(homedir(),'.m2','repository')
   if(!existsSync(repo))return blocked('dependencies_missing')
   env.JAVA_TOOL_OPTIONS='"-Duser.home='+home+'" "-Dmaven.repo.local='+repo+'"'
   env.MAVEN_SKIP_RC='true'
  }
  for(const [stage,name,args] of steps(t)){
   const [exe,argv]=program(name,args)
   let rest=''
   const observe=t.kind==='maven'||t.kind==='go'&&stage==='test'?chunk=>{
    const lines=(rest+chunk).split('\n')
    rest=lines.pop().slice(-65536)
    for(const line of lines){
     if(t.kind==='maven'){
      const [ok,bad]=counts('maven',line)
      passed+=ok
      failed+=bad
      continue
     }
     let item
     try{item=JSON.parse(line)}catch{continue}
     if(typeof item?.Test!=='string'||item.Test.includes('/'))continue
     if(item.Action==='pass')passed++
     if(item.Action==='fail')failed++
    }
   }:undefined
   const {code,stdout,stderr}=await command(exe,argv,cwd,env,110000,observe)
   const text=(stdout+'\n'+stderr).replace(/\x1b\[[0-9;]*m/g,'')
   if(t.role==='front'&&stage==='test')[passed,failed]=counts(t.kind,text)
   if(code!==0||failed){
    if(!failed&&/offline mode|cannot find module|module lookup disabled|no required module|missing go.sum|cannot find package|could not resolve dependencies|not recognized as|command not found|release version .* not supported|requires go >=|JAVA_HOME .*not defined|unsupported class file|invalid target release|not found in .*cache/i.test(text))return blocked('toolchain_or_dependencies')
    if(code===null)return blocked('interrupted')
    const error=stage==='test'||failed?'test_failed':'build_failed'
    // Keep raw logs, absolute paths and secrets out of both MCP and Hub.
    const locations=[]
    for(const {file} of meta){
     if(!/\.(?:java|go|vue|[jt]sx?|[cm]js)$/.test(file))continue
     const base=file.split('/').at(-1)
     const at=text.indexOf(base+':')
     if(at>=0)locations.push({file,line:Number(text.slice(at+base.length+1).match(/^\[?(\d{1,7})/)?.[1])||undefined})
     if(locations.length===8)break
    }
    return output('failed',error,stages,passed,failed||1,[{stage,details:error,locations}])
   }
   stages.push(stage)
  }
  if(!passed)return blocked(t.role==='front'&&t.test?'no_test_evidence':'no_tests')
  return output('passed',undefined,stages,passed)
 }catch(e){
  return blocked(['interactive_build','missing_tool','unsupported_tool','dependencies_missing','invalid_dependencies','timeout'].includes(e.message)?e.message:'runner_error')
 }finally{rmSync(home,{recursive:true,force:true,maxRetries:3})}
}
