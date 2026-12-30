import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {join} from 'node:path'
const windows=process.platform==='win32'
export function environment(cwd){
 const env={HOME:cwd,TMPDIR:cwd,TEMP:cwd,TMP:cwd,LANG:'en_US.UTF-8',USERPROFILE:cwd}
 for(const key of ['PATH','SystemRoot','WINDIR','ComSpec','PATHEXT','ProgramFiles','ProgramFiles(x86)'])
  if(process.env[key])env[key]=process.env[key]
 return env
}
// Child groups have bounded output and lifetime. The socket and datadir belong to this run only.
export async function command(cmd,args,cwd,env,timeout=35000,observe){
 const child=spawn(cmd,args,{env,cwd,windowsHide:true,windowsVerbatimArguments:windows&&/cmd\.exe$/i.test(cmd),stdio:['ignore','pipe','pipe'],detached:!windows})
 let stdout='',stderr='',timed=false
 const capture=stream=>stream.setEncoding('utf8')
 capture(child.stdout).on('data',s=>{observe?.(s);stdout=(stdout+s).slice(-32768)})
 capture(child.stderr).on('data',s=>stderr=(stderr+s).slice(-32768))
 const timer=setTimeout(()=>{
  timed=true
  if(!child.pid)return
  if(!windows){try{process.kill(-child.pid,'SIGKILL')}catch{}}
  else {
   const killer=spawn(join(process.env.SystemRoot,'System32','taskkill.exe'),['/T','/F','/PID',String(child.pid)],{env,stdio:'ignore',windowsHide:true})
   killer.on('error',()=>child.kill())
  }
 },timeout)
 try{
  const [code]=await once(child,'close')
  if(timed)throw Error('timeout')
  return {code,stdout,stderr}
 }finally{clearTimeout(timer)}
}
