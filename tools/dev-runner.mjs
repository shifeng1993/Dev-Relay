import {spawnSync} from 'node:child_process'
import {realpathSync,mkdtempSync,writeFileSync,copyFileSync,rmSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
const blocked=reason=>({step:'blocked',reason,passed:0,failed:0})
export function runUnits(snapshot){
 const files=Object.keys(snapshot)
 if(!files.some(f=>/^(test|tests)\/.+\.test\.mjs$/.test(f)))return blocked('no_tests')
 const cwd=realpathSync(mkdtempSync(join(tmpdir(),'patrol-unit-')))
 try{
  for(const file of files){
   if(!/^(src|tests?)\/[\p{L}\p{N}_. /-]+\.m?js$/u.test(file)||file.split('/').some(s=>!s||s.startsWith('.')))return blocked('invalid_file')
   const dest=join(cwd,file)
   mkdirSync(dirname(dest),{recursive:true})
   writeFileSync(dest,snapshot[file],{flag:'wx',mode:0o600})
  }
  writeFileSync(join(cwd,'package.json'),'{"type":"module"}')
  copyFileSync(new URL('./dev-test.mjs',import.meta.url),join(cwd,'run.mjs'))
  const p=spawnSync(process.execPath,['--permission','--allow-fs-read='+cwd,'--max-old-space-size=128',
   '--disallow-code-generation-from-strings','--disable-proto=throw','--no-warnings','run.mjs',...files],{
    cwd,env:{},timeout:8500,killSignal:'SIGKILL',windowsHide:true,encoding:'utf8',stdio:['ignore','ignore','pipe','pipe'],maxBuffer:32768})
  if(p.error?.code==='ETIMEDOUT')return blocked('timeout')
  if(p.status!==0||!p.output?.[3])return blocked('invalid_run')
  return JSON.parse(p.output[3])
 }catch{return blocked('runner_error')}
 finally{rmSync(cwd,{recursive:true,force:true})}
}
