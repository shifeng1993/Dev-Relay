// UI deliverables have their own identities and per-person read receipts.
// The existing prototype and PRD are never overwritten by a design update.
import {check,load,scopeOf,transact,hash} from './core.mjs'
import {putImage,getImage,upload} from './media.mjs'
import {readdir,lstat} from 'node:fs/promises'
import {join,isAbsolute} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
const exec=promisify(execFile)
const rows=book=>[...book.boards??[],...book.sections]
const live=(book,r)=>!r.requirement||rows(book).some(x=>x.id===r.requirement)
export function designs(book,who){
 return (book.designs??[]).filter(r=>live(book,r)).map(({versions,seen,...r})=>({
  ...r,...versions.at(-1),unread:seen?.['u'+who]!==versions.length
 })).sort((a,b)=>b.at.localeCompare(a.at))
}
export function designAction(db,s,who,canWrite,input){
 const b=s.book
 check(b,'book_required')
 const {action,id,revision}=input
 if(action==='list')return {items:designs(b,who),canWrite}
 if(action==='put'){
  check(canWrite,'no_access')
  const {requirement='',source='manual'}=input
  check(typeof input.name==='string','invalid_title')
  const title=input.name.trim().normalize('NFC').replace(/\.(png|jpg|jpeg|webp)$/i,'')
  check(title.length>0&&title.length<=100&&!/[<>\\/\x00-\x1f]/.test(title),'invalid_title')
  check(typeof requirement==='string'&&live(b,{requirement}),'missing_section')
  const list=b.designs??=[]
  const key=hash([requirement,title.toLowerCase()]).slice(0,32)
  let r=list.find(t=>t.id===key)
  const {sha,ext}=putImage(db,input.data)
  if(r?.versions.at(-1).sha===sha)return {step:'unchanged',id:key}
  check((r?.versions.length??0)===revision,'stale_design')
  if(!r){
   check(list.length<500,'design_limit')
   r={id:key,title,requirement,versions:[],seen:{}}
   list.push(r)
  }
  const entry={revision:revision+1,sha,ext,author:who,at:new Date().toISOString(),source}
  r.versions.push(entry)
  r.seen['u'+who]=entry.revision
  b.sequence++
  b.journal.push({op:'ui_design',id:requirement||key,revision:entry.revision,role:'ui',employeeNo:who,time:entry.at,record:{title,source,sha}})
  return {step:'saved',id:key,revision:entry.revision}
 }
 const row=b.designs?.find(t=>t.id===id&&live(b,t))
 check(row,'missing_design')
 if(action==='history')return {versions:row.versions.slice().reverse()}
 const v=row.versions.find(t=>t.revision===revision)
 check(v,'stale_design')
 if(action==='seen'){
  row.seen['u'+who]=Math.max(revision,row.seen['u'+who]??0)
  return {ok:true}
 }
 check(action==='image','invalid_command')
 return getImage(db,v.sha)
}

// Each source is configured by the server owner, never from an uploaded file.
// An optional trusted connector writes exported frames to a dedicated folder.
export function startDesignSync(space,file=process.env.PATROL_DESIGN_SOURCES){
 if(!file)return ()=>{}
 const cfg=load(file)
 check(Array.isArray(cfg)&&cfg.length<=50,'invalid_design_sources')
 const timers=[]
 let stopped=false
 for(const spec of cfg){
  const scope=scopeOf(spec.projectNo,spec.projectVersion)
  const {directory,adapter,requirement='',seconds=300}=spec
  check(isAbsolute(directory)&&(!adapter||isAbsolute(adapter))&&Number.isInteger(seconds)&&seconds>=30&&seconds<=86400,'invalid_design_sources')
  const done=new Map()
  let busy=false
  async function poll(){
   if(busy||stopped)return
   busy=true
   try{
    if(adapter)await exec(adapter,[directory],{timeout:60000,maxBuffer:2048,env:{PATH:process.env.PATH,LANG:'zh_CN.UTF-8'}})
    const files=(await readdir(directory)).filter(n=>!n.startsWith('.')&&/\.(png|jpe?g|webp)$/i.test(n))
    check(files.length<=500,'design_limit')
    const names=new Set()
    for(const name of files){
     const key=name.normalize('NFC').replace(/\.[^.]+$/,'').toLowerCase()
     check(!names.has(key),'duplicate_design')
     names.add(key)
    }
    for(const name of files){
     if(stopped)return
     const path=join(directory,name)
     try{
      const stat=await lstat(path)
      if(!stat.isFile()||Date.now()-stat.mtimeMs<1000)continue
      const stamp=stat.size+':'+stat.mtimeMs+':'+stat.ctimeMs
      if(done.get(name)===stamp)continue
      const data=upload(path)
      transact(space(scope),scope,(db,s)=>{
       const title=name.normalize('NFC').replace(/\.[^.]+$/,'').toLowerCase()
       const current=s.book.designs?.find(r=>r.title.toLowerCase()===title&&r.requirement===requirement)
       const prev=current?.versions.at(-1)
       // Never resurrect an older synced frame over a later manual change.
       if(prev?.source==='manual'&&Date.parse(prev.at)>=stat.mtimeMs)return
       designAction(db,s,'pixso',true,{action:'put',name,requirement,source:'pixso',data,revision:prev?.revision??0})
      })
      done.set(name,stamp)
     }catch(e){console.warn('design frame skipped',scope.projectNo,e.code||e.name)}
    }
   }catch(e){console.warn('design sync failed',scope.projectNo,e.code||e.name)}
   finally{busy=false}
  }
  poll()
  timers.push(setInterval(poll,seconds*1000))
 }
 return ()=>{stopped=true;timers.forEach(clearInterval)}
}
