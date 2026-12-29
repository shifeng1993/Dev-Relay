// A secret is bound to a single administrator-selected project version and
// Git source. Payloads are transient. Never retain authors, messages or diffs.
import {timingSafeEqual} from 'node:crypto'
import {check,load,scopeOf,root,hash} from './common.mjs'
import {branch,repository} from './routing.mjs'
import {validHead} from './git-context.mjs'
import {accounts} from './accounts.mjs'
import {receivePush} from './control.mjs'

export function gitPush(file){
  if(!file)return null
  const settings=load(file)
  check(Array.isArray(settings)&&settings.length<=2000,'invalid_git_hooks')
  const seen=new Set()
  const hooks=settings.map(row=>{
    const {token,projectNo,projectVersion}=row
    check(typeof token==='string'&&/^[a-zA-Z0-9_-]{32,128}$/.test(token)&&!seen.has(token),'invalid_git_hooks')
    seen.add(token)
    return {scope:scopeOf(projectNo,projectVersion),repo:repository(row.repository),ref:branch(row.branch),
      digest:Buffer.from(hash(token),'hex')}
  })
  return async req=>{
    const digest=Buffer.from(hash(req.headers['x-gitlab-token']??''),'hex')
    const hook=hooks.find(h=>timingSafeEqual(digest,h.digest))
    check(hook&&req.headers['x-gitlab-event']==='Push Hook','forbidden')
    const {scope,repo,ref}=hook
    let size=0
    const parts=[]
    for await(const p of req){size+=p.length;check(size<=2097152,'too_large');parts.push(p)}
    const data=JSON.parse(Buffer.concat(parts).toString('utf8'))
    check(data.object_kind==='push'&&repository(data.project?.git_http_url??data.project?.web_url)===repo,'unmapped_source')
    if(data.ref!=='refs/heads/'+ref)return {step:'ignored'}
    const {before,after,commits,total_commits_count:total}=data
    const zero=v=>typeof v==='string'&&/^(0{40}|0{64})$/.test(v)
    check((validHead(before)||zero(before))&&(validHead(after)||zero(after))&&before.length===after.length,'invalid_evidence')
    const complete=Array.isArray(commits)&&total===commits.length&&total>0&&commits.some(c=>c?.id===after)&&
      commits.every(c=>['added','removed','modified'].every(k=>Array.isArray(c?.[k])&&c[k].every(p=>typeof p==='string')))
    const paths=complete?new Set(commits.flatMap(c=>[...c.added,...c.removed,...c.modified])):null
    const result=accounts(root,db=>receivePush(db,scope,repo,ref,{before,after,paths,deleted:zero(after)}))
    return {step:result.step,pending:result.pending.length}
  }
}
