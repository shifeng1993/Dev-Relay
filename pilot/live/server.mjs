import {projectDocuments} from './project-documents.mjs'
import {documentPages,markdown,stages} from './handbook.mjs'
import {ciHooks,ciVersions} from './ci.mjs'
import {componentDocs} from './technical.mjs'
import {components,overview,recordInventory} from './baseline.mjs'
import {focused} from './guide.mjs'
import {delivery,work,propagate} from './delivery.mjs'
import {deployment,ingress} from './ingress.mjs'
import {startDesignSync,designs,designAction} from './designs.mjs'
import {gitPush} from './git-push.mjs'
import {attachAsr} from './asr.mjs'
import {agentRunner,touch,yieldToHost,canvasAgent} from './background.mjs'
import {tasks,operate,handoffs} from './collab.mjs'
import {relay} from './relay.mjs'
import {admins,capture,sync,retire,captureInfo,registerVersion} from './control.mjs'
import {mergeHits} from './retrieval.mjs'
import {routes,gitSource} from './routing.mjs'
import {repositoryGuide} from '../../tools/knowledge-files.mjs'
import {remote} from './remote.mjs'
import {mine as impactMine} from './impact.mjs'
import {studioAction} from './studio-server.mjs'
import {coordinator} from './coordinator.mjs'
import {profile,configure} from './personal.mjs'
import {splitVoice} from './voice-points.mjs'
import {publishPost,respond,withDiscussion,attach,walkthrough,changePostVisibility} from './discussion.mjs'
import {prepare,directory,directoryConfig,displayIdentity} from './directory.mjs'
import {beginPoint,supplement} from './points.mjs'
import {endWalks,walkEnded,startLive,openLive,finishLive,connection,routeNote,liveStatus,liveTool} from './live-session.mjs'
import {editor,mode,queue,progress} from './auto-edit.mjs'
import {brief,clean,lookup} from './knowledge.mjs'
import {transcribe,speechEnabled} from './speech.mjs'
import {previews} from './prototype.mjs'
import {getImage,exportImages} from './media.mjs'
import {publish,inspect} from './knowledge.mjs'
import {shared,newBook,removalStamp} from './book.mjs'
import {renderBook} from './document.mjs'
import {accounts,employee,issue,team,permissions,session,viewing} from './accounts.mjs'
import {createServer as httpServer} from 'node:http'
import {createServer as probe} from 'node:net'
import {gunzip} from 'node:zlib'
import {promisify} from 'node:util'
const unpack=promisify(gunzip)
import {networkInterfaces} from 'node:os'
import {join} from 'node:path'
import {readFileSync,writeFileSync,existsSync,realpathSync,mkdirSync,rmSync,openSync,closeSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {allowed,post} from '../field/wire.mjs'
import {seats,hash,check,transact,save,load,secret,scopeOf,desk} from './core.mjs'
export const addresses=()=>Object.values(networkInterfaces()).flat().filter(x=>x.family==='IPv4'&&allowed(x.address)).map(x=>x.address)
import {root} from './common.mjs'
const file=join(root,'hub.json')
const space=scope=>join(root,'projects',hash(scope))
const installation=()=>{check(existsSync(file),'need_init');return load(file)}
// A one-time handoff opens a short-lived, read-only view of exactly one book.
const grants=new Map()
function grant(record,ms){
  for(const [id,v] of grants)if(v.until<=Date.now())grants.delete(id)
  check(grants.size<512,'view_limit')
  const value=secret()
  grants.set(hash(value),{...record,until:Date.now()+ms})
  return value
}
// Avoid copying a long recording into every task. Each point gets just its local
// action context. Only the owner gets unmatched narration, once per recording.
function voiceContext(s,row,result,items,owner){
  const traces=new Map()
  for(const item of items){
    if(!item.origin)continue
    const {parent,mark,unmatched}=item.origin
    if(!traces.has(parent)){
      const frames=walkthrough(s,row,parent)??[]
      traces.set(parent,{frames,positions:new Map(frames.map((f,i)=>[f.mark,i]))})
    }
    const {frames,positions}=traces.get(parent)
    const index=positions.get(mark)??0
    item.walkthrough=frames.slice(Math.max(0,index-2),index+3).filter(f=>!f.mark||f.mark===mark)
    if(owner&&unmatched){
      result.sourceTexts??={}
      result.sourceTexts[parent]??=withDiscussion(s,row).comments.find(n=>n.number===parent)?.text
    }
  }
}
const mcpRooms=new Map()
function linkedRoom(db,id,scope){
  const row=db.prepare('SELECT fp FROM mcp_keys JOIN sessions ON fingerprint=fp WHERE mcp_keys.staff=? AND expires>?').get(id,Date.now())
  const r=row&&mcpRooms.get(hash([row.fp,scope]))
  if(r&&connection(r)!=='ended'&&db.prepare('SELECT 1 FROM mcp_contexts WHERE fp=? AND id=?').get(row.fp,r.contextId))return r
}
const example=readFileSync(new URL('../flow-impact.example.json',import.meta.url),'utf8')
function validateOriginal(note,title=''){
  check(typeof note==='string'&&note.length<=20000&&clean(note.replace(/[\r\n\t]/g,' '),2,20000),'flow_fields')
  check(!/(?:ftp:\/\/|www\.|sk-[\w-]{10,}|(?:password|passwd|token|api[_-]?key|secret|密码|密钥)\s*[:=：])/i.test(title+' '+note),'private_data')
}
function createCanvas(scope,db,staff,body){
  if(body.op==='restore')return transact(space(scope),scope,(store,s)=>{
    check(s.book,'book_required')
    return shared(s,team(db,scope.projectNo).roles,'product',staff,'web',store).restore(body.id,body.ticket)
  })
  if(body.op==='delete'){
    const removed=transact(space(scope),scope,(store,s)=>{
      check(s.book,'book_required')
      return shared(s,team(db,scope.projectNo).roles,'product',staff,'web',store).remove(body.id,body.stamp)
    })
    endWalks(scope,removed.id)
    return removed
  }
  check(body.op===undefined,'invalid_command')
  const sample=body.sample===true
  let id=sample?'REQ-FLOW':body.id
  check(sample||/^REQ-[a-f0-9]{12}$/.test(id),'bad_section_id')
  return transact(space(scope),scope,(store,s)=>{
    check(s.book,'book_required')
    if(sample){
      const removed=new Set(s.book.removedIds)
      for(let n=2;removed.has(id);n++)id='REQ-FLOW-'+n
    }
    const found=[...s.book.boards??[],...s.book.sections].find(t=>t.id===id)
    if(found){
      check(found.prototype?.layout==='flow','scope_exists')
      return {id,step:'existing'}
    }
    let json=example
    if(!sample){
      const {title,note,pages=[title]}=body
      validateOriginal(note,title)
      check(clean(title,1,36)&&Array.isArray(pages)&&pages.length>=1&&pages.length<=12&&pages.every(p=>clean(p,1,36)),'flow_fields')
      // The complete source belongs to the requirement, not to a version of its prototype.
      const plain=note.trim().replace(/\s+/g,' ')
      const short=n=>plain.length<=n?plain:plain.slice(0,n-1).replace(/[\ud800-\udbff]$/,'')+'…'
      json=JSON.stringify({title,note:short(240),pages:pages.map((name,i)=>({
        id:'step'+(i+1),title:name,type:'summary',hint:i===0?short(160):'请标注这个步骤需要补充的内容。',
        elements:[{kind:'card',id:'extra-brief',text:name}],
        actions:i<pages.length-1?[{op:'next',label:'下一步',to:'step'+(i+2)}]:i?[{op:'back',label:'返回'}]:[]
      }))})
    }
    const result=shared(s,team(db,scope.projectNo).roles,'product',staff,'web',store).act(['flow',id,'new',json])
    if(!sample)s.book.boards.find(t=>t.id===id).requirementText=body.note.replace(/\r\n?/g,'\n')
    return {id,step:result.step}
  })
}
function readView(path,token,sha,input,worker){
  const id=hash(token),g=grants.get(id)
  check(g&&g.until>Date.now(),'view_expired')
  return accounts(root,db=>{
    const employeeNo=viewing(db,g.fp,g.scope)
    if(path==='/view/open'){
      check(g.once,'view_expired')
      if(g.live)openLive(g.live)
      grants.delete(id)
      return {viewer:grant({...g,once:false},15*60000)}
    }
    check(!g.once,'view_expired')
    const roles=team(db,g.scope.projectNo).roles
    if(g.portal)g.walk=roles.product.includes(employeeNo)
    const linked=g.portal&&g.walk?linkedRoom(db,employeeNo,g.scope):null
    if(path==='/view/finish')return finishLive(g.live||linked)
    if(path==='/view/personal'){
      check(g.discuss&&g.walk&&!g.live&&roles.product.includes(employeeNo),'unauthorized')
      return configure(g.scope,employeeNo,input)
    }
    const identityStore=db,person=displayIdentity(db,employeeNo)
    const identity=person?{...person,roles:Object.keys(roles).filter(r=>r!=='qa'&&roles[r].includes(employeeNo))}:undefined
    return transact(space(g.scope),g.scope,(db,s)=>{
      if(path==='/view/image')return getImage(db,sha)
      check(s.book,'book_required')
      const live=g.live||linked
      const mayComment=g.walk&&roles.product.includes(employeeNo)&&(!live||connection(live)!=='ended')
      const discuss=!!(g.discuss||mayComment)
      const product=discuss&&roles.product.includes(employeeNo)
      // Member dictation only returns text. Recording a walkthrough still
      // requires the product role, including on every lease renewal.
      if(path==='/view/dictate'){
        check(g.portal||product,'unauthorized')
        return true
      }
      if(path==='/view/narrate'){
        check(product,'product_only')
        // A recording may span the normal 15-minute lease. Recheck the original
        // account, project, product role and live room on each extension.
        const now=Date.now()
        g.until=now+15*60000
        if(live)live.until=g.until
        return {remaining:g.until-now}
      }
      const author={id:hash([g.scope,employeeNo]).slice(0,16),name:person?.name??employeeNo,
        roles:Object.keys(roles).filter(r=>r!=='qa'&&roles[r].includes(employeeNo))}
      const editable=row=>!!mayComment&&row.owner===employeeNo&&(!live||live.id===row.id)
      const deleteStamp=row=>g.portal&&editable(row)?removalStamp(s,row.id,row.stamp):undefined
      const status=row=>live?liveStatus(live,row):progress(s,row)
      if(path==='/view/comment'||path==='/view/speech'){
        check(discuss&&input&&typeof input.id==='string','unauthorized')
        const row=[...s.book.sections,...(s.book.boards??[])].find(t=>t.id===input.id)
        check(row&&(!live||live.id===row.id),'other_owner')
        const reply=live&&input.retry!==undefined&&Number.isInteger(input.questionSeq)
        check(row.prototype?.layout==='flow'&&(row.prototype.version===input.version||reply),'stale_section')
        if(path==='/view/speech'){
          check(product,'product_only')
          check(row.prototype.pages.some(p=>p.id===input.page),'prototype_closed')
          return true
        }
        if(input.post!==undefined){
          check(input.version===row.prototype.version&&Object.keys(input).every(k=>['id','version','post','origin','restoreAt'].includes(k)),'invalid_reply')
          return changePostVisibility(s,row,input,author)
        }
        if(input.studio!==undefined){
          check(editable(row),'other_owner')
          const result=studioAction(s,db,row,roles,employeeNo,g.scope,input,input.studio==='manual'?progress(s,row):status(row),
            ref=>canvasAgent(identityStore,g.scope,employeeNo,ref),
            ref=>accounts(root,auth=>canvasAgent(auth,g.scope,employeeNo)?.ref===ref))
          if(result.step==='prototyped'&&live){live.stamp=null;live.keys.clear()}
          return result
        }
        if(input.parts!==undefined){
          check(editable(row)&&input.automatic===true&&!input.discuss&&!input.items&&
            input.parent===undefined&&input.retry===undefined,'unauthorized')
          check(!['editing','queued'].includes(progress(s,row)?.state),'edit_busy')
          const handler=shared(s,roles,'product',employeeNo,'walk',db)
          const notes=splitVoice(s,row,input,author,roles,handler.log,n=>worker.router.schedule(s,row,g.fp,n))
          if(live)routeNote(live,s,row,notes.slice(1).map(n=>n.number))
          return {notes,edit:status(row)}
        }
        if(input.parent!==undefined){
          check(!input.automatic&&!input.context&&!input.steps&&input.retry===undefined,'invalid_reply')
          return respond(s,row,input,author)
        }
        if(input.discuss===true){
          check(!input.automatic&&input.retry===undefined,'unauthorized')
          const items=input.items===undefined?[input]:input.items
          check(Array.isArray(items)&&items.length>0&&items.length<=120,'comment_limit')
          const notes=items.map(item=>{
            check(item?.id===row.id&&item.version===input.version&&!item.automatic,'stale_section')
            check(product||(!item.context?.voice&&item.steps===undefined),'product_only')
            return publishPost(s,row,item,author)
          })
          return input.items===undefined?{note:notes[0]}:{notes}
        }
        check(editable(row),'other_owner')
        const before=hash(row).slice(0,20)
        const prior=status(row)
        if(input.retry!==undefined){
          check(!row.prototype.accepted,'prototype_closed')
          const note=row.prototype.comments.find(n=>n.number===input.retry)
          check(note&&!note.reply,'stale_section')
          if(live||note.work){
            check(note.work?.version===row.prototype.version&&(!reply||note.work.seq===input.questionSeq),'stale_section')
            supplement(note,input.detail)
            if(live)live.stamp=null
            shared(s,roles,'product',employeeNo,'walk',db).log('clarify',row,{number:note.number,detail:input.detail})
          }else{
            check(note.version===input.version&&prior?.numbers.includes(input.retry)&&['failed','clarify'].includes(prior.state),'not_retryable')
            if(input.detail){
              check(clean(input.detail,1,240)&&(note.details?.length??0)<8,'invalid_detail')
              ;(note.details??=[]).push(input.detail)
            }
            queue(s,row,g.fp,note,before,prior.numbers)
            worker.wake(g.scope,row.id)
          }
          return {note,edit:status(row)}
        }
        // Validate and store every location in one transaction before notifying a listener.
        const items=input.items===undefined?[input]:input.items
        check(Array.isArray(items)&&items.length>0&&items.length<=120,'comment_limit')
        const handler=shared(s,roles,'product',employeeNo,'walk',db)
        const notes=[],fresh=[]
        for(const item of items){
          check(item&&item.id===row.id&&item.version===input.version,'stale_section')
          const stamp=hash(row).slice(0,20)
          const result=handler.act(['remark',row.id,stamp,item.page,item.anchor,item.path,item.text,
            ...(item.context===undefined?[]:[JSON.stringify(item.context)])])
          if(result.step==='commented'){
            fresh.push(result.note.number)
            if((live||g.portal&&input.collaborate===true)&&input.automatic===true){
              beginPoint(result.note,row,roles,item.to??'auto')
              handler.log('route',row,{number:result.note.number,...result.note.work})
            }
            if(input.automatic===true&&!live&&!result.note.work)queue(s,row,g.fp,result.note,stamp)
          }
          notes.push(result.step==='commented'?attach(s,row,result.note,author,item.steps):withDiscussion(s,row).comments.find(t=>t.number===result.note.number))
        }
        if(input.automatic===true&&fresh.length){
          if(live)routeNote(live,s,row,fresh)
          else if(!input.collaborate)worker.wake(g.scope,row.id)
        }
        return input.items===undefined?{note:notes[0],edit:status(row)}:{notes,edit:status(row)}
      }
      const doc=shared(s,roles,undefined,employeeNo).snapshot()
      if(live){
        doc.boards=doc.boards.filter(b=>b.id===live.id)
        doc.sections=doc.sections.filter(b=>b.id===live.id)
      }
      const questions=row=>(row.consults??[]).map(({role,question,state,paused,answer,source})=>({role,question,state:paused?'paused':state,answer,source}))
      const revision=live&&[...doc.boards,...doc.sections][0]?.prototype?.manual?.version
      const impacts=[...doc.boards,...doc.sections].flatMap(b=>b.impacts.map(({id,topic,page,version,role,state,request,answer,source})=>
        ({id,topic,page,version,role,state,request,answer,source})))
      return {...g.scope,identity,discuss,product,impacts,discussionAuthorId:discuss?author.id:undefined,
        ...(revision?{designVersion:revision,designSent:revision===live.manualVersion}:{}),
        canvasAgent:mayComment?canvasAgent(identityStore,g.scope,employeeNo):undefined,
        personal:mayComment?profile(g.scope,employeeNo):undefined,walk:!!mayComment,connection:live?connection(live):null,editing:mayComment?(live?"live":mode(g.scope,employeeNo)):null,speech:product&&speechEnabled,dictation:(g.portal||product)&&speechEnabled,title:doc.title,edition:doc.edition,complete:doc.complete,knowledge:doc.knowledge,
        recycleBin:g.portal&&product?shared(s,roles,'product',employeeNo,'web',db).bin():undefined,
        boards:doc.boards.map(b=>({id:b.id,deleteStamp:deleteStamp(b),requirementText:b.requirementText,edit:status(b),consults:questions(b),canComment:editable(b),studioStamp:editable(b)?b.stamp:undefined,visuals:b.visuals,prototype:withDiscussion(s,b)})),
        sections:doc.sections.map(r=>({id:r.id,deleteStamp:deleteStamp(r),requirementText:r.requirementText,edit:status(r),consults:questions(r),canComment:editable(r),studioStamp:editable(r)?r.stamp:undefined,visuals:r.visuals,prototype:withDiscussion(s,r),needsDraft:r.needsDraft,title:r.title,revision:r.revision,state:r.state,goal:r.goal,
          devTests:r.devTests.map(({build,caseId,result,summary,source,state})=>({build,caseId,result,summary,source,state})),
          boundary:r.boundary,acceptance:r.acceptance,pending:r.pending.map(t=>t.role),unresolved:r.unresolved,
          notes:r.notes.map(t=>({role:t.role,result:t.result,analysis:t.analysis})),
          decisions:(r.decisions??[]).map(t=>({topic:t.topic,value:t.value,status:t.status})),
          agenda:r.agenda.map(t=>({topic:t.topic,action:t.action,text:t.requests[0].text}))})),
        events:s.book.journal.slice(-15).reverse().map(({id,op,revision,role,time,employeeNo,route})=>({id,op,revision,role,time,route,
          by:employeeNo?(displayIdentity(identityStore,employeeNo)?.name??'项目成员'):'项目管理'}))}
    })
  })
}
function dispatch(config,path,token,header,body,route,shutdown,remoteCall=false){
  if(path==='/v1/stage'){
    check(token===config.admin&&['health','down'].includes(body.op),'unauthorized')
    if(body.op==='down')shutdown()
    return {version:'5.20.0-rc.1',url:config.publicUrl||config.url,status:body.op==='down'?'stopping':'Hub READY',auth:config.directory?'ldap':'employee-session'}
  }
  if(path==='/v1/pair')return accounts(root,db=>session(db,token,body))
  check(['/v1/requirement','/v1/visual'].includes(path)&&['cli','mcp'].includes(route),'unauthorized')
  const scope=scopeOf(body.projectNo,body.projectVersion)
  check(header===hash(scope)&&Object.keys(body).length===3,'scope_mismatch')
  const p=body.payload
  check((path==='/v1/visual')===['visual','image'].includes(p.args?.[0]),'invalid_command')
  return accounts(root,auth=>{
    const {employeeNo,roles}=permissions(auth,token,scope,remoteCall?'mcp':'cli')
    const session=remoteCall&&auth.prepare('SELECT source FROM mcp_contexts WHERE fp=? AND project=? AND version=? AND id=?').get(hash(token),scope.projectNo,scope.projectVersion,remoteCall)
    if(remoteCall)check(session,'stale_context')
    if(['view','walk','discuss'].includes(p.op)&&Object.keys(p).length===1)return transact(space(scope),scope,(_,s)=>{
      check(s.book&&roles.some(r=>r!=='qa'),'book_required')
      check(p.op!=='walk'||roles.includes('product'),'product_only')
      return {ticket:grant({scope,discuss:p.op==='discuss',walk:p.op==='walk',fp:hash(token),once:true},60000)}
    })
    if(p.op==='access'&&Object.keys(p).length===1)return transact(space(scope),scope,(_,s)=>({
      employeeNo,book:!!s.book,roles:roles.filter(r=>s.book?r!=='qa':!['ui','devtest'].includes(r))
    }))
    check((Object.keys(p).length===2||remoteCall&&p.ranked&&['lookup','components'].includes(p.args?.[0]))&&roles.includes(p.role)&&Array.isArray(p.args),'unauthorized')
    return transact(space(scope),scope,(db,s)=>{
      check(s.book?p.role!=='qa':!['ui','devtest'].includes(p.role),'wrong_role')
      if(p.role==='pm')check(s.book&&['next','document','lookup','preview','example','library','tasks','watch','delivery','design','capture','sync','retire','baseline','inventory','technical'].includes(p.args[0]),'wrong_role')
      if(remoteCall&&s.book)
        touch(scope,employeeNo,p.role)
      const handler=s.book?shared(s,team(auth,scope.projectNo).roles,p.role,employeeNo,route,db):desk(db,s,p.role,route,employeeNo)
      if(remoteCall&&s.book&&p.args[0]==='next'&&p.args[2]==='focus')
        return focused(auth,s,team(auth,scope.projectNo).roles,employeeNo,p.role,session.source,p.args[1])
      if(remoteCall&&s.book&&p.args[0]==='flow'&&p.args.length===5){
        const [,id,stamp,,original]=p.args
        check(stamp==='new','original_locked')
        validateOriginal(original)
        const result=handler.act(p.args.slice(0,4))
        const row=s.book.boards.find(t=>t.id===id)
        row.requirementText=original.replace(/\r\n?/g,'\n')
        return {...scope,role:p.role,employeeNo,...result,stamp:hash(row).slice(0,20)}
      }
      if(remoteCall&&s.book&&p.args[0]==='components')return componentDocs(s.book,p.args[1],p.ranked)
      if(remoteCall&&s.book&&p.args[0]==='baseline')
        return {products:ciVersions(s,overview(s,components(auth,s)))}
      if(remoteCall&&s.book&&p.args[0]==='inventory')
        return recordInventory(s,session.source,captureInfo(auth,scope,employeeNo,p.role,s.book),p.args)
      if(remoteCall&&s.book&&p.args[0]==='document'&&p.args.length>1){
        const [,stage,id,filter]=p.args
        check(Object.hasOwn(stages,stage),'invalid_args')
        const data=projectDocuments(auth,s,team(auth,scope.projectNo).roles,employeeNo,id)
        check(!id||data.items.length,'focus_mismatch')
        const {title,pages}=documentPages(data,null,stage,{...filter,id})
        return {...scope,edition:data.edition,stage,id,markdown:markdown(title,pages)}
      }
      if(remoteCall&&s.book&&p.args[0]==='delivery')
        return delivery(auth,s,team(auth,scope.projectNo).roles,employeeNo,p.args[1],session.source)
      if(remoteCall&&s.book&&['browser','integration','showcase','technical','tech_save','plan','schedule','design_review','recover','build_take','build_update','build_test','peer_ask','peer_reply','peer_cancel'].includes(p.args[0]))
        return work(auth,s,team(auth,scope.projectNo).roles,employeeNo,p.role,remoteCall,hash(token),p.args,handler,db)
      if(remoteCall&&s.book&&['take','renew','finish','tasks','watch','release','seen','assign'].includes(p.args[0])){
        const members=team(auth,scope.projectNo).roles
        const updates=['tasks','watch'].includes(p.args[0])&&s.delivery?
          delivery(auth,s,members,employeeNo,undefined,session.source).plans.filter(t=>t.jobs).flatMap(t=>{
            const owner=p.role==='product'&&t.owner===employeeNo||p.role==='pm'
            const test=p.role==='devtest'&&['selftest','waiting_deployment','deployment_failed'].includes(t.status)
            const jobs=t.jobs.filter(j=>owner||test||j.mine).map(j=>{
              const {key,route,kind,status,attempt,lastFailure}=j
              const retry=status==='ready'&&lastFailure?.attempt===attempt
              return {key,route,kind,status,attempt,pause:j.pause,blockers:j.blockers,handoff:j.handoff,integration:status==='reported'?undefined:j.integration,inbox:j.inbox,peer:j.peer,resume:j.resume,...(retry?{repair:{build:lastFailure.build,
                cases:lastFailure.checks?.map(c=>c.caseId)??[]}}:{})}
            })
            const hold=t.test?.result==='blocked'?t.test.reason??'blocked':undefined
            const start=test&&t.deployment?.ready&&!hold?
              {tool:t.jobs.some(j=>j.kind==='front')?'patrol_browser':'patrol_delivery',args:t.jobs.some(j=>j.kind==='front')?{id:t.id}:{},stamp:t.deployment.stamp,environment:t.deployment.environment}:
              p.role==='front'&&t.status!=='tested'&&!hold?t.jobs.find(j=>j.mine&&j.start)?.start:undefined
            return jobs.length?[{id:t.id,plan:t.plan,jobs,start,...(owner||test?{status:t.status,build:t.build,designStamp:t.designStamp,hold}:{})}]:[]
          }):[]
        const result=operate(db,s,members,employeeNo,p.role,hash([hash(token),remoteCall]),p.args,updates)
        if(result.task)yieldToHost(result.task.key)
        if(result.task?.origin){
          const row=[...s.book.sections,...s.book.boards??[]].find(r=>r.id===result.task.id)
          voiceContext(s,row,result,[result.task],false)
        }
        return {...scope,employeeNo,role:p.role,...result}
      }
      // Same retrieval for one person wearing multiple hats and separate peers.
      // Return scoped leads, never a pre-confirmed answer.
      function contextualize(result){
        const tasks=result.tasks??result.myTasks
        if(!s.book||!Array.isArray(tasks)||!tasks.length)return result
        const {norms,implementation,pinned}=inspect(s.book)
        result.references={norms,implementation,pinned}
        for(const task of tasks){
          const q=task.question.trim().slice(0,120)
          if(clean(q,1,120))task.candidates=lookup(s.book,q).hits.implementation.filter(r=>r.level!=='doc').slice(0,3)
        }
        return result
      }
      if(s.book&&p.role==='product'&&['live','follow','deliver'].includes(p.args[0])){
        const [op,id]=p.args
        const row=[...s.book.sections,...(s.book.boards??[])].find(t=>t.id===id)
        check(row&&row.owner===employeeNo,'other_owner')
        let result
        if(op==='live'){
          check(p.args.length===2,'invalid_args')
          handler.act(['inbox',id])
          result=startLive(scope,hash(token),row,s,grant)
          if(remoteCall){
            const room=grants.get(hash(result.ticket)).live
            grants.delete(hash(result.ticket))
            delete result.ticket
            for(const [fp,r] of mcpRooms)if(connection(r)==='ended')mcpRooms.delete(fp)
            const slot=hash([hash(token),scope])
            room.contextId=remoteCall
            const previous=mcpRooms.get(slot)
            if(previous)finishLive(previous)
            openLive(room)
            mcpRooms.set(slot,room)
            result.next='网页当前项目自动关联走查。立即使用 patrol_follow，waiting 时继续。'
          }
        }else result=liveTool(scope,hash(token),handler,p.args,row,team(auth,scope.projectNo).roles)
        if(op==='follow'){
          for(const point of result.pending??[]){
            if(point.origin)continue
            const steps=walkthrough(s,row,point.number)
            if(steps)point.walkthrough=steps
          }
          voiceContext(s,row,result,[...(result.pending??[]),...(result.myTasks??[])],true)
        }
        return {...scope,role:p.role,employeeNo,...contextualize(result)}
      }
      if(remoteCall&&p.args[0]==='design'){
        return designAction(db,s,employeeNo,false,{action:'image',id:p.args[1],revision:Number(p.args[2])})
      }
      if(remoteCall&&p.args[0]==='library'){
        const [,lib,page]=p.args
        check(s.book&&['norms','implementation'].includes(lib)&&/^(?:[1-9]|10)$/.test(page),'invalid_library')
        const source=s.book[lib],start=(Number(page)-1)*20
        return {...scope,library:lib,revision:source?.revision??0,baseline:source?.baseline,sample:source?.sample,
          items:source?.items.slice(start,start+20).map(brief)??[],nextPage:source?.items.length>start+20?String(Number(page)+1):null}
      }
      if(remoteCall&&['capture','sync','retire'].includes(p.args[0])){
        check(s.book,'book_required')
        return {...scope,role:p.role,employeeNo,...({capture,sync,retire}[p.args[0]])(auth,s,employeeNo,p.role,p.args)}
      }
      if(s.book&&['answer_point','resolve_change','respond'].includes(p.args[0])){
        const [op,id,param,number]=p.args
        const occupied=tasks(s,team(auth,scope.projectNo).roles,employeeNo).some(t=>
          t.role===p.role&&t.id===id&&t.state==='busy'&&(
            op==='answer_point'&&t.kind==='point'&&String(t.number)===param||
            op==='resolve_change'&&t.kind==='change'&&t.ref===param||
            op==='respond'&&t.kind==='consult'&&String(t.number)===number))
        check(!occupied,'task_taken')
      }
      const result=handler.act(remoteCall&&p.args[0]==='next'?['next']:p.args)
      if(s.book&&p.args[0]==='approve'&&result.step==='confirmed')result.incremental=propagate(auth,s,result.id,handler)
      if(remoteCall&&s.book&&p.args[0]==='lookup'){
        if(p.ranked)mergeHits(s.book,result,p.ranked)
        if(['front','back'].includes(p.role)){
          const repo=components(auth,s).find(r=>gitSource(r.repository,r.branch)===session.source)
          result.repositoryKnowledge=repositoryGuide(repo,p.args[1])
        }
      }
      if(remoteCall&&s.book&&p.args[0]==='next')result.capture=captureInfo(auth,scope,employeeNo,p.role,s.book,s.inventory??{})
      if(s.book&&p.args[0]==='assist'){
        contextualize(result)
        if(result.tasks?.length){
          const row=[...s.book.sections,...(s.book.boards??[])].find(t=>t.id===p.args[1])
          voiceContext(s,row,result,result.tasks,false)
        }
      }
      if(s.book&&p.args[0]==='assist'&&result.step==='waiting'&&walkEnded(scope,p.args[1]))result.step='ended'
      if(result.document){
        const doc=result.document
        if(remoteCall&&p.args[0]==='next'){
          const teamRoles=team(auth,scope.projectNo).roles
          result.tasks=tasks(s,teamRoles,employeeNo)
          const plans=delivery(auth,s,teamRoles,employeeNo,undefined,session.source).plans
          if(plans.length)result.development={plans:plans.filter(t=>t.owner===employeeNo||t.jobs?.some(j=>j.mine)||roles.includes('devtest')).slice(0,20),next:'用 patrol_delivery 获取仓库及依赖。前端等待契约时用 patrol_next 的 focus 获取演示指引。watch 中 integration 变化时用 patrol_integration 逐接口核对联调条件，后端先核对 technical 设计。只在获授权时开发，模拟数据不得作为联调证据。'}
          result.handoffs=handoffs(s,teamRoles,employeeNo)
          // Use only an explicitly matched requirement or the caller's pending work.
          const current=[...doc.boards,...doc.sections].find(r=>p.args[1]&&r.id===p.args[1])
          const queries=current?[[current.title,current.goal,current.prototype?.title].filter(Boolean).join(' ')]:
            result.tasks.filter(t=>!t.notice).map(t=>t.question).slice(0,2)
          result.uiDesigns=designs(s.book,employeeNo).filter(r=>!current||!r.requirement||r.requirement===current.id).slice(0,30)
          result.related=[]
          for(const raw of new Set(queries)){
            const q=raw?.replace(/\s+/g,' ').trim().slice(0,120)
            if(!clean(q,1,120))continue
            const {hits}=lookup(s.book,q)
            const refs=Object.entries(hits).flatMap(([library,rows])=>rows.map(row=>({library,...row})))
            for(const row of refs.sort((a,b)=>b.score-a.score)){
              if(result.related.length===5)break
              if(!result.related.some(t=>t.topic===row.topic&&t.library===row.library))result.related.push(row)
            }
          }
        }
        doc.myRoles=roles.filter(r=>r!=='qa')
        const roster=team(auth,scope.projectNo).roles
        const mine=new Map()
        for(const row of [...doc.boards,...doc.sections])for(const r of doc.myRoles){
          for(const task of impactMine(s.book,row,roster,r,employeeNo))mine.set(task.key,task)
        }
        doc.changesForMe=[...mine.values()]
        doc.mineByRole=Object.fromEntries(doc.myRoles.map(r=>[r,doc.sections.filter(t=>r==='devtest'?t.state==='已确认':r==='product'?t.owner===employeeNo:t.assignments[r]?.includes(employeeNo)).map(t=>t.id)]))
      }
      return {...scope,role:p.role,employeeNo,...result}
    })
  })
}
async function serve(c){
  const edge=ingress(c)
  const plain=c.ca==='http'
  const lan=edge.secure||c.a!=='127.0.0.1'
  check(plain,'use_deploy')
  check(!lan||!process.env.PATROL_MODEL_CATALOG,'http_local_only')
  const ldap=c.directory?directoryConfig(c.directory):null
  prepare(root,ldap)
  const directoryApi=directory(root,ldap,grant,scope=>transact(space(scope),scope,(_,s)=>s.book?.title),edge.secure?null:c.port,createCanvas)
  const ci=ciHooks(process.env.PATROL_CI_HOOKS)
  const push=gitPush(process.env.PATROL_GIT_HOOKS)
  const rpc=remote(edge.origin,(token,scope,payload,contextId)=>dispatch(c,payload.args[0]==='visual'?'/v1/visual':'/v1/requirement',token,hash(scope),{...scope,payload},'mcp',null,contextId),example,
    scope=>transact(space(scope),scope,(_,s)=>s.book),
    (scope,fn)=>transact(space(scope),scope,(_,s)=>fn(s)))
  const worker=editor(root,space)
  worker.router=coordinator(root,space)
  const assets=new Map(['js','css'].map(ext=>['/patrol-ui.'+ext,readFileSync(new URL('./ui/app.'+ext,import.meta.url))]))
  assets.set('/excel-worker.js',readFileSync(new URL('./ui/excel-worker.js',import.meta.url)))
  const page=readFileSync(new URL('./status.html',import.meta.url))
  const script=readFileSync(new URL('./split.mjs',import.meta.url),'utf8').replaceAll('export function ','function ')+'\n'+readFileSync(new URL('./replay.js',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./annotate.js',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./design.js',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./studio.mjs',import.meta.url),'utf8').replaceAll('export function ','function ')+'\n'+readFileSync(new URL('./visual.js',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./studio.js',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./journey.js',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./prototype.js',import.meta.url),'utf8')+'\n'+readFileSync(new URL('./status.js',import.meta.url),'utf8')
  const ui=readFileSync(new URL('./vendor/tweetnacl/nacl-fast.min.cjs',import.meta.url),'utf8')+';\n'+readFileSync(new URL('./identity.js',import.meta.url),'utf8')
  const style=readFileSync(new URL('./identity.css',import.meta.url),'utf8')
  const html=page.toString().replace('<html lang="zh-CN">','<html lang="zh-CN" data-directory="'+!!ldap+'">').replace('</style>',readFileSync(new URL('./prototype.css',import.meta.url),'utf8')+readFileSync(new URL('./journey.css',import.meta.url),'utf8')+style+'</style>')
  const server=httpServer({headersTimeout:8000,requestTimeout:12000},async(req,res)=>{
    const reply=(code,body)=>{res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(body))}
    try{
      check(req.url==='/v1/stage'?edge.admin(req):edge.accepts(req),'forbidden')
      if(req.method==='GET'&&assets.has(req.url)){
        res.writeHead(200,{'content-type':(req.url.endsWith('.js')?'application/javascript':'text/css')+'; charset=utf-8','cache-control':'no-cache','x-content-type-options':'nosniff'})
        return res.end(assets.get(req.url))
      }
      if(req.url==='/hooks/ci'&&req.method==='POST'){
        if(!ci)return reply(404,{error:'disabled'})
        try{return reply(200,await ci(req))}
        catch(e){if(e.message==='forbidden')return reply(403,{error:'forbidden'});throw e}
      }
      if(req.url==='/hooks/gitlab'&&req.method==='POST'){
        if(!push)return reply(404,{error:'disabled'})
        return reply(200,await push(req))
      }
      if(req.url==='/mcp')return await rpc(req,res)
      if(lan&&req.url==='/view/personal')throw Error('http_local_only')
      if(req.method==='GET'&&(['/','/status','/status.js','/healthz'].includes(req.url)||/^\/projects(?:\/[a-zA-Z0-9_.-]{1,64}){0,6}$/.test(req.url))){
        if(req.url==='/healthz')return reply(200,{status:'Hub READY',version:'5.20.0-rc.1',uptimeSeconds:Math.floor(process.uptime())})
        const js=req.url==='/status.js'
        res.writeHead(200,{'content-type':(js?'application/javascript':'text/html')+'; charset=utf-8','cache-control':'no-store',
          'content-security-policy':"default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self' "+edge.origin.replace(/^http/,'ws')+"; img-src blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
          'x-content-type-options':'nosniff','referrer-policy':'no-referrer'})
        return res.end(js?script+'\n'+ui:ldap&&req.url!=='/status'?html:html.replace('<title>巡检台</title>','<title>巡检台 · Hub 运行状态</title>'))
      }
      if(req.method==='POST'&&req.url.startsWith('/identity/')){
        check(req.headers.origin===edge.origin&&req.headers['content-type']==='application/json','forbidden')
        const action=req.url.slice(10)
        const result=await directoryApi.web(req,res,action)
        if(action==='logout'||action==='login')worker.router.recheck()
        return reply(200,result)
      }
      if(req.method==='POST'&&['/view/open','/view/read','/view/image','/view/comment','/view/speech','/view/dictate','/view/narrate','/view/finish','/view/personal'].includes(req.url)){
        check(!req.headers.origin||req.headers.origin===edge.origin,'forbidden')
        const token=req.headers.authorization?.match(/^Bearer ([\w-]{43})$/)?.[1]
        check(token,'unauthorized')
        if(req.url==='/view/personal'){
          check(req.headers.origin===edge.origin&&req.headers['content-type']==='application/json','forbidden')
          let body=''
          req.setEncoding('utf8')
          for await(const chunk of req){body+=chunk;check(body.length<=8192,'too_large')}
          const result=readView(req.url,token,null,JSON.parse(body))
          worker.router.recheck()
          return reply(200,result)
        }
        // Recheck access to the original project before and after transcription.
        if(req.url==='/view/dictate'){
          return reply(200,await transcribe(req,token,()=>readView('/view/dictate',token)))
        }
        if(req.url==='/view/speech'){
          const target={id:req.headers['x-prototype'],version:Number(req.headers['x-version']),page:req.headers['x-page']}
          return reply(200,await transcribe(req,token,()=>readView(req.url,token,null,target)))
        }
        let input
        if(req.url==='/view/comment'){
          check(req.headers['content-type']==='application/json','invalid_request')
          if(req.headers['content-encoding']==='gzip'){
            // Large walkthroughs use bounded compressed transport. Check the
            // original product session before allocating or expanding the body.
            readView('/view/narrate',token)
            let bytes=0
            const chunks=[]
            for await(const part of req){bytes+=part.length;check(bytes<=8*1024*1024,'too_large');chunks.push(part)}
            const body=await unpack(Buffer.concat(chunks),{maxOutputLength:32*1024*1024})
            input=JSON.parse(body.toString('utf8'))
          }else{
            let text=''
            req.setEncoding('utf8')
            for await(const part of req){text+=part;check(text.length<2000000,'too_large')}
            input=JSON.parse(text)
          }
        }
        const data=readView(req.url,token,req.headers['x-design'],input,worker)
        if(typeof data==='function'){
          const result=await data()
          readView(req.url,token,null,{...input,studio:'history'})
          return reply(200,result)
        }
        if(req.url==='/view/image'){
          res.writeHead(200,{'content-type':'image/'+(data.ext==='jpg'?'jpeg':data.ext),'cache-control':'no-store','x-content-type-options':'nosniff'})
          return res.end(Buffer.from(data.data,'base64'))
        }
        return reply(200,data)
      }
      check(req.method==='POST'&&!req.headers.origin&&req.headers['content-type']==='application/json','forbidden')
      const auth=req.headers.authorization?.match(/^Bearer ([\w-]{43})$/)?.[1]
      check(auth,'unauthorized')
      let data=''
      req.setEncoding('utf8')
      for await(const piece of req){data+=piece;check(data.length<=(req.url==='/v1/visual'?5700000:40000),'too_large')}
      if(req.url==='/v1/pair'){
        const b=JSON.parse(data)
        if(['directory_start','directory_finish'].includes(b.op))return reply(200,directoryApi.device(auth,b))
      }
      reply(200,dispatch(c,req.url,auth,req.headers['x-patrol-scope'],JSON.parse(data),req.headers['x-collab-route'],()=>res.once('finish',stop)))
    }catch(e){reply(409,{error:/^[a-z_]+$/.test(e.message)?e.message:'invalid_request'})}
  })
  const stopAsr=ldap?attachAsr(server,edge,directoryApi.browserToken,(key,id)=>{
    const g=grants.get(hash(key))
    check(g?.portal&&!g.once&&g.until>Date.now(),'view_expired')
    accounts(root,db=>check(viewing(db,g.fp,g.scope)===id&&team(db,g.scope.projectNo).roles.product.includes(id),'product_only'))
  }):()=>{}
  const stopDesign=startDesignSync(space)
  const agents=agentRunner(space),notifications=relay(space)
  function stop(){stopDesign();stopAsr();agents.stop();notifications.stop();worker.stop();worker.router.stop();server.close(()=>process.exit(0));setTimeout(()=>server.closeAllConnections(),500).unref()}
  process.once('SIGTERM',stop);process.once('SIGINT',stop)
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(c.port,c.a,resolve)})
  worker.recover();worker.router.recover()
  console.log('Hub READY · v5.20.0-rc.1 · '+c.port)
}
const admin=(c,op)=>post({...c,token:c.admin},'stage',{op})
// One explicit LAN deployment. Never guess between multiple interfaces or
// replace an established project roster to make the solo demo work.
async function deploy(args,foreground=false){
  const flags=new Map()
  for(let i=0;i<args.length;){
    const k=args[i++]
    if(k==='--direct'){
      check(!flags.has(k),'invalid_deploy')
      flags.set(k,true);continue
    }
    const value=args[i++]
    check(['--directory','--ip','--solo','--team','--admin','--public-url','--gateway-ip'].includes(k)&&!flags.has(k)&&value&&!value.startsWith('--'),'invalid_deploy')
    flags.set(k,value)
  }
  check(!(flags.has('--solo')&&flags.has('--team')),'invalid_deploy')
  const teamFile=flags.get('--team')
  if(teamFile)check(existsSync(teamFile),'invalid_deploy')
  const solo=flags.has('--solo')?employee(flags.get('--solo')):null
  const prev=existsSync(file)?installation():null
  const path=flags.get('--directory')||prev?.directory||'directory.json'
  check(existsSync(path),'need_directory')
  const directory=realpathSync(path)
  const directoryHash=hash(directoryConfig(directory))
  const ips=[...new Set(addresses().filter(a=>a!=='127.0.0.1'))]
  const binding=deployment(flags,prev,ips)
  const {a,port,url,publicUrl,gatewayIp}=binding
  const entry=publicUrl||url
  check(!process.env.PATROL_MODEL_CATALOG,'http_local_only')
  const changed=prev&&(prev.url!==url||(prev.publicUrl??null)!==publicUrl||(prev.gatewayIp??null)!==gatewayIp||prev.directory!==directory||prev.directoryHash!==directoryHash)
  if(changed||!prev){
    for(const [host,testPort] of [[a,port],...(prev?[[prev.a,prev.port]]:[])])await new Promise((ok,fail)=>{
      const server=probe()
      server.once('error',e=>e.code==='EADDRNOTAVAIL'&&host!==a?ok():fail(Error('stop_hub_first')))
      server.listen(testPort,host,()=>server.close(ok))
    })
    if(!prev)await manage('init',[a,String(port)])
    else accounts(root,db=>{
      // Address/path changes do not rotate personal keys for the same directory.
      const keep=prev.directoryHash===directoryHash&&db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='mcp_keys'").get()
      db.exec(keep?'DELETE FROM sessions WHERE fingerprint NOT IN (SELECT fp FROM mcp_keys)':'DELETE FROM sessions')
      if(!keep&&db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_asr'").get())db.exec('DELETE FROM personal_asr')
      if(!keep&&db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_agents'").get())db.exec('DELETE FROM personal_agents')
      if(!keep&&db.prepare("SELECT 1 FROM sqlite_master WHERE name='subscriptions'").get())db.exec('DELETE FROM subscriptions')
      db.exec('DELETE FROM tickets')
    })
    save(file,{...binding,ca:'http',admin:secret(),directory,directoryHash})
  }
  if(flags.has('--admin'))admins(flags.get('--admin'))
  if(foreground){
    await serve(installation())
    return bootstrap(await manage('health',[]))
  }
  return bootstrap(await manage('up',[]))
  async function bootstrap(hub){
    check(hub.version==='5.20.0-rc.1'&&hub.auth==='ldap','wrong_hub_version')
    if(!solo&&!teamFile)return {...hub,web:entry+'/',mcp:entry+'/mcp'}
    const scope=['PRD-001','R15']
    const dir=space(scopeOf(...scope))
    const fresh=!existsSync(dir)
    if(fresh)await manage('book',[...scope,'巡检与运营协同'])
    else check(transact(dir,scopeOf(...scope),(_,s)=>!!s.book),'sample_conflict')
    const roster=await manage('team',[scope[0]])
    if(teamFile)await manage('team',[scope[0],teamFile])
    else if(!roster.people)await manage('solo',[scope[0],solo])
    else check(roster.roles.product.includes(solo),'sample_conflict')
    if(fresh)for(const lib of ['norms','implementation'])await manage('knowledge',[...scope,lib,new URL('../'+lib+'.example.json',import.meta.url)])
    return {...hub,project:scope.join(' / '),web:entry+'/',mcp:entry+'/mcp'}
  }
}

export async function manage(op,args){
  if(op==='deploy'||op==='serve')return deploy(args,op==='serve')
  if(op==='init'){
    const [a='127.0.0.1',portText='47830']=args,port=Number(portText)
    check(args.length<=2&&allowed(a)&&addresses().includes(a),'invalid_ip')
    check(Number.isInteger(port)&&port>=1024&&port<=65535,'invalid_port')
    check(!existsSync(root),'installed')
    mkdirSync(root,{mode:0o700})
    try{
      const ca='http'
      mkdirSync(join(root,'projects'),{mode:0o700})
      accounts(root,()=>{},true)
      save(file,{a,port,url:'http://'+a+':'+port,admin:secret(),ca})
    }catch(e){rmSync(root,{recursive:true,force:true});throw e}
    return {initialized:true,url:installation().url,port,next:'node run.mjs up'}
  }
  const c=installation()
  if(op==='admins'){check(args.length<=1,'invalid_command');return {admins:admins(args[0])}}
  if(op==='http'){
    check(!c.publicUrl,'use_direct')
    check(!args.length,'invalid_command')
    if(c.ca==='http'&&c.a==='127.0.0.1')return {url:c.url,unchanged:true}
    // Check before touching any state, including when the old cert expired.
    for(const host of new Set([c.a,'127.0.0.1']))await new Promise((ok,fail)=>{
      const server=probe()
      server.once('error',()=>fail(Error('stop_hub_first')))
      server.listen(c.port,host,()=>server.close(ok))
    })
    const url='http://127.0.0.1:'+c.port
    accounts(root,db=>db.exec('DELETE FROM sessions; DELETE FROM tickets;'))
    save(file,{a:'127.0.0.1',url,port:c.port,ca:'http',admin:secret(),directory:c.directory})
    return {url,next:'node run.mjs up',login:'重新登录'}
  }
  if(op==='directory'){
    check(c.ca==='http','use_deploy')
    check(args.length===1,'ldap_config')
    const path=realpathSync(args[0])
    directoryConfig(path)
    let offline=false
    try{await admin(c,'health')}catch(e){if(e.message==='hub_unavailable')offline=true;else throw e}
    check(offline,'stop_hub_first')
    save(file,{...c,directory:path})
    return {url:c.url,login:'LDAP',next:'node run.mjs up'}
  }
  if(op==='hub')return serve(c)
  if(op==='health'||op==='down')return admin(c,op)
  if(op==='up'){
    try{return await admin(c,'health')}catch(e){if(e.message!=='hub_unavailable')throw e}
    const fd=openSync(join(root,'hub.log'),'a',0o600)
    const child=spawn(process.execPath,[process.argv[1],'hub'],{detached:true,stdio:['ignore',fd,fd],windowsHide:true})
    closeSync(fd);child.unref()
    for(let i=0;i<30;i++){
      await delay(180)
      try{return await admin(c,'health')}catch(e){if(e.message!=='hub_unavailable')throw e}
      if(child.exitCode!==null)break
    }
    throw Error('startup_failed')
  }
  if(op==='issue'||op==='signout'){
    check(args.length===1,'invalid_command')
    const id=employee(args[0])
    const inviteFile=join(root,'login-'+hash(id).slice(0,16)+'.json')
    if(op==='signout'){
      const ended=accounts(root,db=>{
        if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='subscriptions'").get())
          db.prepare('DELETE FROM subscriptions WHERE staff=?').run(id)
        if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_asr'").get())
          db.prepare('DELETE FROM personal_asr WHERE staff=?').run(id)
        if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_agents'").get())
          db.prepare('DELETE FROM personal_agents WHERE staff=?').run(id)
        db.prepare('DELETE FROM tickets WHERE staff=?').run(id)
        return db.prepare('DELETE FROM sessions WHERE staff=?').run(id).changes
      })
      rmSync(inviteFile,{force:true})
      return {employeeNo:id,ended}
    }
    await admin(c,'health')
    check(!c.directory,'directory_required')
    const code=secret(),expires=Date.now()+1800000
    accounts(root,db=>issue(db,id,code,expires))
    save(inviteFile,{v:21,url:c.url,ca:c.ca,employeeNo:id,code,expires})
    return {employeeNo:id,inviteFile,expiresMinutes:30}
  }
  if(op==='routes'){
    check(args.length===1||args.length===2,'invalid_routes')
    const rows=args.length===2?load(args[1]):undefined
    return accounts(root,db=>routes(db,args[0],rows))
  }
  if(['team','solo','replace-team'].includes(op)){
    check(args.length===2||(op==='team'&&args.length===1),'invalid_command')
    const [projectNo,value]=args
    const bookProject=op==='solo'&&accounts(root,db=>db.prepare('SELECT version FROM versions WHERE project=?').all(projectNo))
      .some(({version})=>{const scope=scopeOf(projectNo,version);return transact(space(scope),scope,(_,s)=>!!s.book)})
    const roster=op==='solo'?Object.fromEntries(seats.map(r=>[r,r===(bookProject?'qa':'devtest')?[]:[employee(value)]])):
      value===undefined?undefined:load(value)
    return accounts(root,db=>team(db,projectNo,roster,op==='replace-team'))
  }
  check((op==='knowledge'&&[2,4].includes(args.length))||(['add','report'].includes(op)&&args.length===2)||(op==='book'&&args.length===3),'invalid_command')
  const scope=scopeOf(...args),dir=space(scope)
  if(op==='add'||op==='book'){
    const book=op==='book'?newBook(args[2]):null
    await admin(c,'health')
    check(!existsSync(dir),'scope_exists')
    mkdirSync(dir,{mode:0o700})
    transact(dir,scope,(_,s)=>{s.mode='employee-session';if(book)s.book=book},true)
    accounts(root,db=>registerVersion(db,scope.projectNo,scope.projectVersion))
    return {...scope,created:true}
  }
  check(existsSync(join(dir,'workspace.sqlite')),'scope_missing')
  if(op==='knowledge'){
    check((await admin(c,'health')).version==='5.20.0-rc.1','wrong_hub_version')
    const pack=args.length===4?JSON.parse(readFileSync(args[3],'utf8').replace(/^\uFEFF/,'')):null
    return transact(dir,scope,(_,s)=>{
      check(s.book,'book_required')
      return args.length===4?publish(s,args[2],pack):inspect(s.book)
    })
  }
  if(op==='report'){
    const out=accounts(root,auth=>transact(dir,scope,(db,s)=>s.book?
      shared(s,team(auth,scope.projectNo).roles).snapshot(true):desk(db,s,'product','local').report()))
    if(out.sections){
      const base=join(dir,'PRD-'+out.edition)
      await exportImages(out,dir,sha=>transact(dir,scope,db=>getImage(db,sha)))
      writeFileSync(base+'.md',renderBook(out),{mode:0o600})
      save(base+'.json',out)
      save(base+'.history.json',out.history)
      return {path:base+'.md',previewFiles:previews(out,dir),jsonFile:base+'.json',historyFile:base+'.history.json',requirements:out.sections.length,contributors:out.contributors,complete:out.complete}
    }
    save(join(dir,'report.json'),out)
    return {...out,path:join(dir,'report.json')}
  }
}
