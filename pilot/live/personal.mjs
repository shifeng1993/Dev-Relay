// The catalogue contains endpoints, never credentials. A viewer cannot set a URL
// or choose a different principal. No model profile is part of a project snapshot.
import {mkdirSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {check,hash,save,secret} from './core.mjs'
import {clean} from './knowledge.mjs'

let base,catalog=[]
export function loadCatalog(root){
  base=join(root,'personal-models')
  const file=process.env.PATROL_MODEL_CATALOG
  if(!file){catalog=[];return}
  try{
    const rows=JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''))
    check(Array.isArray(rows)&&new Set(rows.map(r=>r.model)).size===rows.length,'catalog')
    for(const r of rows){
      const url=new URL(r.endpoint)
      check(Object.keys(r).every(k=>['endpoint','model','scopes'].includes(k))&&clean(r.model,1,100)&&
        (url.protocol==='https:'||url.protocol==='http:'&&url.hostname==='127.0.0.1')&&
        !url.username&&!url.password&&!url.search&&!url.hash&&Array.isArray(r.scopes)&&
        r.scopes.every(s=>typeof s==='string'),'catalog')
    }
    catalog=rows
  }catch{throw Error('model_catalog_invalid')}
}
const options=scope=>catalog.filter(c=>c.scopes.includes(scope.projectNo+'/'+scope.projectVersion))
const file=(scope,owner)=>join(base,hash([scope.projectNo,scope.projectVersion,owner])+'.json')
export function personal(scope,owner){
  if(!catalog.length||!owner)return
  try{
    const p=JSON.parse(readFileSync(file(scope,owner),'utf8'))
    const c=options(scope).find(c=>c.model===p.model&&hash(c.endpoint)===p.destination)
    if(c&&p.owner===owner&&p.token&&p.generation)return {...c,token:p.token,generation:p.generation}
  }catch{}
}
export function profile(scope,owner){
  const models=options(scope).map(c=>c.model)
  if(models.length)return {models,selected:personal(scope,owner)?.model??null}
}
export function configure(scope,owner,data){
  check(data&&typeof data==='object'&&!Array.isArray(data),'personal_fields')
  if(data.remove===true&&Object.keys(data).length===1){
    rmSync(file(scope,owner),{force:true})
  }else{
    const c=options(scope).find(c=>c.model===data.model)
    check(c&&Object.keys(data).length===2&&typeof data.token==='string'&&/^[!-~]{8,4096}$/.test(data.token),'personal_fields')
    mkdirSync(base,{recursive:true,mode:0o700})
    save(file(scope,owner),{owner,model:c.model,destination:hash(c.endpoint),token:data.token,generation:secret()})
  }
  return profile(scope,owner)??{}
}
