// Trusted Alerts workspaces only. No arbitrary commands, shared DB or inherited service credentials.
import {spawn} from 'node:child_process'
import {existsSync,readFileSync,mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync,symlinkSync} from 'node:fs'
import {join,dirname,isAbsolute} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {once} from 'node:events'
import {createRequire} from 'node:module'

import {policyFile,consumerFile} from './rule-bundle.mjs'
export const legacyFiles=[
 ...['alerts','reported-range','app','index','exports','models','rules','xlsx','worker','db'].map(name=>'api/src/'+name+'.mjs'),
 'api/db/migrate.mjs','api/db/seed.mjs','api/test/api.mjs','api/test/integration.mjs',
 'web/src/main.jsx','web/src/ReportedRange.jsx','web/src/client.js','web/src/style.css',
 'web/build.mjs','web/smoke.mjs','scripts/local.mjs','web/index.html',
 'api/package.json','api/package-lock.json','web/package.json','web/package-lock.json'
]
export const stackFiles=[...legacyFiles,policyFile,consumerFile]
export function stackEditable(file,role){
 return role==='back'?['api/src/alerts.mjs','api/src/reported-range.mjs'].includes(file):
  role==='front'&&['web/src/main.jsx','web/src/ReportedRange.jsx','web/src/style.css'].includes(file)
}
const windows=process.platform==='win32'
function chrome(){
 return [process.env.CHROME_PATH,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser',
  ...[process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA].filter(Boolean)
   .flatMap(base=>['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'].map(n=>join(base,n)))]
  .find(path=>path&&isAbsolute(path)&&existsSync(path))
}
const blocked=reason=>({step:'blocked',reason,passed:0,failed:0})
const stop=async child=>{
 if(!child?.pid||child.exitCode!==null||child.signalCode)return
 const done=once(child,'close').catch(()=>{})
 child.kill()
 const timer=setTimeout(()=>child.kill('SIGKILL'),5500)
 await done
 clearTimeout(timer)
}
function environment(cwd){
 const env={HOME:cwd,TMPDIR:cwd,TEMP:cwd,TMP:cwd,LANG:'en_US.UTF-8',USERPROFILE:cwd}
 for(const key of ['PATH','SystemRoot','WINDIR','ComSpec','PATHEXT','ProgramFiles','ProgramFiles(x86)'])
  if(process.env[key])env[key]=process.env[key]
 return env
}
// Child groups have bounded output and lifetime. The socket and datadir belong to this run only.
async function command(cmd,args,cwd,env,timeout=35000){
 const child=spawn(cmd,args,{env,cwd,windowsHide:true,stdio:['ignore','pipe','pipe'],detached:!windows})
 let stdout='',stderr='',timed=false
 const capture=stream=>stream.setEncoding('utf8')
 capture(child.stdout).on('data',s=>stdout=(stdout+s).slice(-32768))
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
function diagnostic(stage,stderr){
 const lines=stderr.split(/\r?\n/).filter(s=>!s.includes('node_modules')&&/AssertionError|Error:|SyntaxError|ERROR|[.]m?jsx?:\d+|waiting for|actual:|expected:|assignee=/.test(s))
 return {stage,details:lines.slice(0,8).join('\n').replaceAll('file://','').replaceAll('<trial>/','').replaceAll('<trial>\\','').replace(/[a-f0-9]{40,}/gi,'…').slice(0,850)||'检查失败，请读取相应测试和实现'}
}
export async function runStack(root,files,role,paired=false){
 const inputs=paired||files[policyFile]!==undefined?stackFiles:legacyFiles
 if(!['front','back'].includes(role)||!inputs.every(f=>typeof files[f]==='string'&&files[f].trim()))return blocked('stack_scope')
 const ui=role==='front'
 const browser=ui&&chrome()
 if(ui&&!browser)return blocked('chrome_missing')
 const server=process.env.MYSQLD||(windows&&['8.4','8.0'].map(v=>join(process.env.ProgramFiles||'C:/Program Files','MySQL','MySQL Server '+v,'bin','mysqld.exe')).find(path=>existsSync(path)))||'mysqld'
 const cwd=realpathSync(mkdtempSync(join(windows?tmpdir():'/tmp','pt55-')))
 let mysql,stage='dependencies'
 try{
  for(const file of inputs){
   const path=join(cwd,file)
   mkdirSync(dirname(path),{recursive:true})
   writeFileSync(path,files[file],{flag:'wx',mode:0o600})
  }
  for(const part of ui?['api','web']:['api']){
   const deps=realpathSync(join(root,part,'node_modules'))
   symlinkSync(deps,join(cwd,part,'node_modules'),windows?'junction':'dir')
   const req=createRequire(join(cwd,part,'package.json'))
   for(const dep of part==='api'?['express','sequelize','mysql2','@e965/xlsx']:['playwright-core','antd','react','esbuild'])req.resolve(dep)
  }
  const env=environment(cwd)
  const node=(file,extra={},limit)=>command(process.execPath,[file],cwd,{...env,...extra},limit)
  let passed=0
  const stages=[]
  const failed=stderr=>({step:'failed',passed,failed:1,stages,failures:[diagnostic(stage,stderr)]})
  if(ui){
   stage='build'
   const build=await node('web/build.mjs')
   if(build.code!==0){
    if(/platform|Cannot find package|could not be found|EACCES|ENOENT/i.test(build.stderr))return blocked('build_dependencies')
    return failed(build.stderr.replaceAll(cwd,'<trial>'))
   }
   if(!existsSync(join(cwd,'web/dist/main.js')))return blocked('empty_build')
   stages.push(stage);passed++
  }
  stage='mysql'
  const socket=windows?'Patrol'+randomUUID().replaceAll('-',''):join(cwd,'mysql.sock')
  const args=['--no-defaults','--datadir='+join(cwd,'data'),'--socket='+socket,'--skip-networking','--mysqlx=OFF',
   '--pid-file='+join(cwd,'mysql.pid'),'--log-error='+join(cwd,'mysql.log'),'--secure-file-priv=NULL',
   '--innodb-buffer-pool-size=64M','--skip-log-bin',...(windows?['--enable-named-pipe']:[])]
  const init=await command(server,[...args,'--initialize-insecure'],cwd,env)
  if(init.code!==0)return blocked('mysql_init')
  mysql=spawn(server,args,{cwd,env,stdio:'ignore',windowsHide:true})
  let died=false
  mysql.on('error',()=>{died=true})
  const pipe=windows?'\\\\.\\pipe\\'+socket:socket
  for(let n=0;n<150;n++){
   if(died||mysql.exitCode!==null)return blocked('mysql_start')
   if(existsSync(join(cwd,'mysql.pid'))&&(windows||existsSync(pipe)))break
   await wait(100)
  }
  if(!existsSync(join(cwd,'mysql.pid')))return blocked('mysql_timeout')
  stage='schema'
  const setup=await command(process.execPath,['scripts/local.mjs','private-init'],cwd,{...env,PATROL_PRIVATE_SOCKET:pipe})
  if(setup.code!==0)return blocked('schema_or_seed')
  const {app}=JSON.parse(readFileSync(join(cwd,'.runtime/access.json'),'utf8'))
  rmSync(join(cwd,'.runtime/access.json'))
  const db={MYSQL_SOCKET:pipe,MYSQL_DATABASE:'patrol_alerts_test',MYSQL_USER:'alert_app',MYSQL_PASSWORD:app,ALERT_DEMO:'1'}
  for(const [part,entry,count] of [...(paired?[['contract',consumerFile,1]]:[]),['api','api/test/api.mjs',7],...(ui?[['browser','api/test/integration.mjs',paired?5:4]]:[])]){
   stage=part
   const {code,stdout,stderr}=await node(entry,{...db,...(paired?{PATROL_CONSUMER:'1'}:{}),...(ui?{CHROME_PATH:browser}:{})},50000)
   if(code!==0){
    if(part==='contract'){
     if(!/^PATROL_CONTRACT assignee\.others\r?$/m.test(stderr))return blocked('contract_unverified')
     return {...failed('Error: assignee.others · 他人负责需排除本人及空处理人，列表和导出均需通过'),reason:'assignee.others'}
    }
    if(/ECONNREFUSED|MODULE_NOT_FOUND|Access denied|browserType.launch|EACCES/i.test(stderr))return blocked(part+'_environment')
    return failed(stderr.replaceAll(app,'…').replaceAll(cwd,'<trial>'))
   }
   if(new Set(stdout.split(/\r?\n/).filter(s=>s.startsWith('PASS · '))).size<count)return blocked(part+'_incomplete')
   stages.push(stage);passed+=count
  }
  return {step:'passed',passed,failed:0,stages,failures:[]}
 }catch(e){return blocked(e.message==='timeout'?stage+'_timeout':stage+'_unavailable')}
 finally{
  await stop(mysql)
  rmSync(cwd,{recursive:true,force:true,maxRetries:4,retryDelay:150})
 }
}
