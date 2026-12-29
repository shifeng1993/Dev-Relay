import {randomBytes,createHash} from 'node:crypto'
import {readFileSync,writeFileSync,renameSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
export const root=join(realpathSync(process.env.PATROL21_HOME||homedir()),'.patrol-agents-21')
export const seats=['product','front','back','qa','ui','devtest']
export const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
export const secret=()=>randomBytes(32).toString('base64url')
export const load=f=>JSON.parse(readFileSync(f,'utf8').replace(/^\uFEFF/,''))
export function check(ok,message){if(!ok)throw Error(message)}
export function save(file,data){
  const tmp=file+'.'+secret()
  writeFileSync(tmp,JSON.stringify(data,null,2),{mode:0o600,flag:'wx'})
  renameSync(tmp,file)
}
export function scopeOf(projectNo,projectVersion){
  check([projectNo,projectVersion].every(v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(v)),'scope_required')
  return {projectNo,projectVersion}
}
