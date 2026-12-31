import {existsSync} from 'node:fs'
import {safeError} from './pilot/live/errors.mjs'

process.umask(0o077)
const [op,...args]=process.argv.slice(2)
const hub=existsSync(new URL('./pilot/live/server.mjs',import.meta.url))
const pc=existsSync(new URL('./pilot/live/client.mjs',import.meta.url))
const user=['join','login','whoami','logout','folders','view','walk','discuss','audit'].includes(op)
async function main(){
  if(!op||op==='help'||op==='--help'){
    if(hub)console.log('巡检台 Hub 5.19.1-rc.1 · node run.mjs serve --admin 管理员工号 [--public-url https://域名]\n切换 HTTP 直连使用 --direct，详见 deployment.md。\n浏览器打开启动输出中的 web 地址，登录后可在「MCP 服务」查看个人 MCP Key。')
    return
  }
  if(op==='doctor'&&!hub)return {version:'5.19.1-rc.1',client:true,node:process.version}
  if(user){
    if(!pc)throw Error('use_windows_client')
    const {setup,audit}=await import('./pilot/live/client.mjs')
    return op==='audit'?audit(args):setup(op,args)
  }
  if(!hub)throw Error('use_linux_hub')
  const {checkRuntime}=await import('./pilot/projects/runtime.mjs')
  checkRuntime()
  const {addresses,manage}=await import('./pilot/live/server.mjs')
  if(op==='doctor')return {version:'5.19.1-rc.1',node:process.version,sqlite:true,ipv4:addresses().filter(ip=>!ip.startsWith('127.'))}
  return manage(op,args)
}
try{
  const result=await main()
  if(result)console.log(JSON.stringify(result,null,2))
}catch(e){console.error('STOP · '+safeError(e));if(op==='serve')process.exit(1);process.exitCode=1}
