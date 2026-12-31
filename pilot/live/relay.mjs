// Destinations and personal worker binaries come only from the Linux operator.
// Never send question text, credentials or repository locations to the group.
import {agenda} from './today.mjs'
import {statSync} from 'node:fs'
import {join} from 'node:path'
import {createHmac,randomBytes} from 'node:crypto'
import {spawn} from 'node:child_process'
import {isAbsolute} from 'node:path'
import {check,hash,load,root,scopeOf,secret,transact} from './core.mjs'
import {profileFor,online} from './background.mjs'
import {accounts,team} from './accounts.mjs'
import {tasks,retain,lease,attachResearch,references,basis,packet} from './collab.mjs'

export function prepareRelay(db){
  db.exec('CREATE TABLE IF NOT EXISTS ding_refs(digest TEXT PRIMARY KEY,project TEXT,version TEXT,events TEXT,expires INTEGER); CREATE INDEX IF NOT EXISTS ding_expiry ON ding_refs(expires)')
  db.exec('CREATE TABLE IF NOT EXISTS subscriptions(project TEXT,version TEXT,staff TEXT,setting TEXT,PRIMARY KEY(project,version,staff))')
}
const params=(scope,id)=>[scope.projectNo,scope.projectVersion,id]
function settings(db,scope,id){
  const row=db.prepare('SELECT setting FROM subscriptions WHERE project=? AND version=? AND staff=?').get(...params(scope,id))
  return row?JSON.parse(row.setting):{ding:false,offline:false,delay:120}
}
function validateBot({webhook,keyword,signSecret}){
  const url=new URL(webhook)
  check(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&!url.hash,'bad_destination')
  if(keyword)check(typeof keyword==='string'&&keyword.length<=20&&!/[\r\n]/.test(keyword),'bad_keyword')
  if(signSecret)check(typeof signSecret==='string'&&signSecret.length<=1024,'bad_secret')
}
function groups(){
  try{
    const list=load(process.env.PATROL_CHANNELS).groups
    return Array.isArray(list)?list.filter(c=>c&&typeof c.projectNo==='string'):[]
  }catch{return []}
}
function groupFor(scope,list=groups()){
  const matches=list.filter(c=>c.projectNo===scope.projectNo&&(c.projectVersion===undefined||c.projectVersion===scope.projectVersion))
  if(matches.length!==1)return
  try{validateBot(matches[0]);return matches[0]}catch{}
}
function config(scope,id){
  const file=process.env.PATROL_CHANNELS
  if(!file)return {}
  try{
    const list=(load(file).channels??[]).filter(c=>c.staff===id&&c.projectNo===scope.projectNo&&c.projectVersion===scope.projectVersion)
    if(list.length!==1)return {}
    const {webhook,signSecret,worker,keyword}=list[0]
    if(worker)check(isAbsolute(worker),'bad_file')
    if(signSecret)check(typeof signSecret==='string'&&signSecret.length<=1024,'bad_secret')
    if(webhook)validateBot(list[0])
    return {webhook,signSecret,worker,keyword}
  }catch{return {}}
}
function publicPrefs(db,scope,id){
  const cfg=config(scope,id),p=settings(db,scope,id)
  const valid=p.binding===hash(cfg)
  return {group:!!groupFor(scope),canDing:!!cfg.webhook,external:!!cfg.worker,worker:!!cfg.worker&&valid&&p.offline&&!p.local,wait:p.wait??60,canOffline:true,ding:valid&&p.ding,offline:valid&&p.offline,delay:p.delay}
}
export function preferences(db,scope,id,data){
  if(data){
    const cfg=config(scope,id),input=data
    // Partial forms never resubmit the other setting from an old browser tab.
    const prior=settings(db,scope,id)
    const keep=prior.binding===hash(cfg)
    const dingSeq=keep&&data.op==='offline'?(prior.dingSeq??prior.seq):secret()
    const offlineSeq=keep&&data.op==='ding'?(prior.offlineSeq??prior.seq):secret()
    if(data.op==='ding'||data.op==='offline'){
      const previous=publicPrefs(db,scope,id)
      data=data.op==='ding'?{ding:data.ding,delay:data.delay,offline:previous.offline,external:previous.external}
        :{ding:previous.ding,delay:previous.delay,offline:data.offline,external:data.external}
    }
    const {ding,offline,delay}=data
    const wait=input.op==='ding'?(prior.wait??60):(input.wait??60)
    const local=input.op==='ding'?!!prior.local:input.local===true
    check([15,60,180].includes(wait),'bad_channel')
    if(offline)check(data.external===!!cfg.worker,'bad_channel')
    check(typeof ding==='boolean'&&typeof offline==='boolean'&&[0,120,600].includes(delay)&&(!ding||cfg.webhook),'bad_channel')
    if(!ding&&!offline)db.prepare('DELETE FROM subscriptions WHERE project=? AND version=? AND staff=?').run(...params(scope,id))
    else db.prepare('INSERT OR REPLACE INTO subscriptions VALUES(?,?,?,?)').run(...params(scope,id),JSON.stringify({ding,offline,delay,wait,local,binding:hash(cfg),seq:secret(),dingSeq,offlineSeq}))
  }
  return publicPrefs(db,scope,id)
}

const labels={front:'前端',back:'后端',product:'产品',ui:'设计',devtest:'研发自测'}
const actions={deployment_hold:'部署变化',conflict:'开发冲突',peer_question:'待答复',resume:'答复已到',repair:'待修复',integrate:'可联调',selftest:'可自测',
  contract:'接口设计',front:'可开发',back:'可开发',showcase:'可演示',review:'待评审',blocked:'有阻塞',review_design:'设计变更'}
function issueNotice(db,scope,entries){
  const code='DR-'+randomBytes(8).toString('hex').toUpperCase()
  const events={},categories=new Set(),distinct=new Set()
  for(const {who,item:t} of entries){
    ;(events[hash(who)]??=[]).push(t.event)
    categories.add(labels[t.role]+'·'+(actions[t.kind]??'协作待办'))
    distinct.add(hash([t.role,t.kind,t.id,t.key]))
  }
  db.prepare('DELETE FROM ding_refs WHERE expires<=?').run(Date.now())
  db.prepare('INSERT INTO ding_refs VALUES(?,?,?,?,?)').run(hash(code),scope.projectNo,scope.projectVersion,JSON.stringify(events),Date.now()+7*86400000)
  return {code,count:distinct.size,categories:[...categories].join('、')}
}
async function sendDing(cfg,scope,{code,count,categories},signal){
  const url=new URL(cfg.webhook)
  if(cfg.signSecret){
    const time=String(Date.now())
    const sign=createHmac('sha256',cfg.signSecret).update(time+'\n'+cfg.signSecret).digest('base64')
    url.searchParams.set('timestamp',time)
    url.searchParams.set('sign',sign)
  }
  const content='【'+(cfg.keyword||'巡检台')+'】'+scope.projectNo+' / '+scope.projectVersion+' · '+count+' 项待办\n'+categories+
    '\n复制下一行到 Agent 对话\n用当前工作区调用 patrol_today，code='+code
  const r=await fetch(url,{method:'POST',redirect:'manual',signal,headers:{'Content-Type':'application/json'},
    body:JSON.stringify({msgtype:'text',text:{content},at:{isAtAll:false}})})
  if(!r.ok){await r.body?.cancel();return r.status>=500||r.status===408?'unknown':'rejected'}
  const chunks=[]
  let size=0
  for await(const piece of r.body){size+=piece.length;if(size>16384)return 'unknown';chunks.push(piece)}
  const reply=JSON.parse(Buffer.concat(chunks).toString())
  return reply.errcode===0?'sent':typeof reply.errcode==='number'?'rejected':'unknown'
}
async function invoke(exe,payload,signal){
  const text=await new Promise((resolve,reject)=>{
    const c=spawn(exe,[],{signal,killSignal:'SIGKILL',stdio:['pipe','pipe','ignore'],env:{PATH:process.env.PATH,LANG:'C.UTF-8'}})
    let raw=''
    const fail=()=>reject(Error('worker_failed'))
    c.once('error',fail);c.stdin.on('error',fail)
    c.stdout.setEncoding('utf8')
    c.stdout.on('data',v=>{raw+=v;if(raw.length>8192)c.kill('SIGKILL')})
    c.once('close',code=>code===0&&raw.length<=8192?resolve(raw):fail())
    c.stdin.end(JSON.stringify(payload))
  })
  const out=JSON.parse(text)
  check(out&&Object.keys(out).sort().join(',')==='answer,result,source','bad_result')
  return out
}
export function selectJob(s,team,who,p,cfg,now,started,extra=[]){
  const list=tasks(s,team,who),notices=[]
  for(const t of list){
    const m=retain(s,t.key)
    if(t.state==='busy')continue
    const wait=p.wait??60
    if(p.offline&&!t.notice&&now>=Math.max(started,m.born)+wait*1000&&!online(s.scope,who,'*',wait)){
      const rev=hash(basis(s))
      if(m.prepared!==rev){
        if(cfg.worker&&!p.local){
          const attempt=hash([rev,p.offlineSeq??p.seq])
          if(m.workerAttempt!==attempt){
            const claim=lease(s,t,'offline',65000)
            m.workerAttempt=attempt
            return {type:'worker',claim,key:t.key}
          }
        }else{
          const refs=references(packet(s,t).hits)
          const firstNorm=refs.find(r=>r.library==='norms')
          m.leads=firstNorm?[...refs.filter(r=>r!==firstNorm).slice(0,2),firstNorm]:refs.slice(0,3)
          m.prepared=rev
          delete m.failed
        }
      }
    }
    if(!p.ding||now<m.born+p.delay*1000)continue
    if(m.ding==='sending'&&now-m.at>30000)m.ding='unknown'
    if(!m.ding||m.ding==='rejected'&&m.attempts<3&&now>=m.at+30000*m.attempts)notices.push(t.key)
  }
  for(const item of extra){
    const m=retain(s,item.event)
    if(now<m.born+p.delay*1000)continue
    if(!m.ding||m.ding==='rejected'&&m.attempts<3&&now>=m.at+30000*m.attempts)notices.push(item.event)
  }
  if(!notices.length)return
  const group=hash(cfg.webhook)
  if((s.lastDing?.[group]??0)>now-10000)return
  ;(s.lastDing??={})[group]=now
  for(const k of notices){
    const m=retain(s,k)
    Object.assign(m,{ding:'sending',at:now,attempts:(m.attempts??0)+1})
  }
  return {type:'ding',keys:notices}
}
export function relay(space){
  const running=new Map(),started=Date.now()
  let stopped=false,start=0
  // Only inspect a group's project after a workspace or routing/roster
  // change. The existing Hub relay runs independently of any Agent/model.
  const scanned=new Map(),throttle=new Map()
  async function processGroup(scope,cfg,ctrl){
    const channel=hash(cfg.webhook)
    if((throttle.get(channel)??0)>Date.now())return
    const key=hash([scope,channel])
    const notice=accounts(root,auth=>{
      const members=team(auth,scope.projectNo).roles
      const file=statSync(join(space(scope),'workspace.sqlite'),{bigint:true})
      const stamp=hash([String(file.mtimeNs),members,auth.prepare('SELECT * FROM repo_routes WHERE project=? AND version=?').all(scope.projectNo,scope.projectVersion)])
      const cached=scanned.get(key)
      if(cached?.stamp===stamp&&cached.until>Date.now())return
      let until=Infinity
      const out=transact(space(scope),scope,(_,s)=>{
        if(!s.book)return
        const previous=s.groupDing?.channel===channel?s.groupDing.sent:{}
        // An unconfirmed edit temporarily hides the plan. Keep a bounded
        // history so unchanged ready jobs do not alert the group again.
        const now=Date.now()
        // A lease expiring changes eligibility even without a database write.
        for(const plan of Object.values(s.delivery??{}))for(const job of plan.jobs){
          if(!job.result&&job.claim?.until>now)until=Math.min(until,job.claim.until)
        }
        const recent=Object.entries(previous).filter(([,v])=>v.at&&now-v.at<7*86400000)
        const entries=[],sent=Object.fromEntries(recent.slice(-4096))
        const people=new Set(Object.keys(labels).flatMap(role=>members[role]))
        for(const who of people){
          for(const item of agenda(auth,s,members,who)){
            if(!item.notify)continue
            const prior=previous[item.event]
            if(prior)sent[item.event]={at:now,...prior}
            if(!prior||prior.outcome==='rejected'&&prior.attempts<3){
              entries.push({who,item})
              sent[item.event]={at:now,outcome:'unknown',attempts:(prior?.attempts??0)+1}
            }
          }
        }
        s.groupDing={channel,sent}
        if(!entries.length)return
        return {message:issueNotice(auth,scope,entries),ids:entries.map(e=>e.item.event)}
      })
      if(!out)scanned.set(key,{stamp,until})
      return out
    })
    if(!notice)return
    throttle.set(channel,Date.now()+6000)
    let outcome='unknown'
    try{outcome=await sendDing(cfg,scope,notice.message,AbortSignal.any([ctrl.signal,AbortSignal.timeout(8000)]))}catch{}
    if(stopped)return
    if(outcome==='rejected')throttle.set(channel,Date.now()+30000)
    transact(space(scope),scope,(_,s)=>{
      if(s.groupDing?.channel!==channel)return
      for(const id of notice.ids)if(s.groupDing.sent[id])s.groupDing.sent[id].outcome=outcome
    })
  }
  async function processOne(subscription,ctrl){
    if(subscription.group)return processGroup(subscription.scope,subscription.group,ctrl)
    const {project,version,staff:who,setting}=subscription
    const scope=scopeOf(project,version),cfg=config(scope,who),p=JSON.parse(setting)
    if(p.binding!==hash(cfg))return
    let channel
    const visit=fn=>accounts(root,auth=>{
      const latest=settings(auth,scope,who)
      const unchanged=channel?(latest[channel]??latest.seq)===(p[channel]??p.seq):latest.seq===p.seq
      const roles=team(auth,project).roles
      if(!Object.entries(roles).some(([k,v])=>k!=='qa'&&v.includes(who))||!unchanged||latest.binding!==p.binding)return
      if(p.offline&&profileFor(auth,scope,who).active)p.offline=false
      return transact(space(scope),scope,(db,s)=>fn(db,s,roles,auth))
    })
    const job=visit((_,s,roles,auth)=>{
      const personal=p.ding&&groupFor(scope)?.webhook!==cfg.webhook
      const items=personal?agenda(auth,s,roles,who).filter(t=>t.notify):[]
      const extra=items.filter(t=>!t.key||!Object.hasOwn(t,'notice'))
      const job=selectJob(s,roles,who,{...p,ding:personal},cfg,Date.now(),started,extra)
      if(job?.type==='ding'){
        const selected=items.filter(t=>job.keys.includes(Object.hasOwn(t,'notice')?t.key:t.event))
        if(!selected.length)return
        job.message=issueNotice(auth,scope,selected.map(item=>({who,item})))
      }
      return job
    })
    if(!job)return
    channel=job.type==='ding'?'dingSeq':'offlineSeq'
    if(job.type==='ding'){
      let outcome='unknown'
      try{outcome=await sendDing(cfg,scope,job.message,AbortSignal.any([ctrl.signal,AbortSignal.timeout(8000)]))}catch{}
      if(!stopped)visit((_,s)=>{for(const k of job.keys)if(s.dispatch?.[k]?.ding==='sending')s.dispatch[k].ding=outcome})
      return
    }
    const {claim,key}=job
    let reply
    try{
      reply=await invoke(cfg.worker,{...scope,task:claim.task},AbortSignal.any([ctrl.signal,AbortSignal.timeout(45000)]))
    }catch{}
    let saved=false
    try{
      check(!stopped&&reply&&hash(config(scope,who))===p.binding,'worker_failed')
      visit((_,s,roles)=>{
        check(p.offline&&!online(scope,who,'*',p.wait??60),'worker_failed')
        const index=references(claim.task.hits).findIndex(r=>r.library==='implementation'&&r.level!=='doc'&&
          r.source===reply.source&&r.text===reply.answer)
        check(reply.result==='gap'||reply.result==='fact'&&index>=0,'unsupported_claim')
        attachResearch(s,roles,who,claim,'offline',reply.result==='gap'?[]:[index+1])
        saved=true
      })
    }catch{
      // Never save free-form worker output.
    }finally{
      if(!saved)transact(space(scope),scope,(_,s)=>{
        const m=s.dispatch?.[key]
        if(m?.proof!==hash(claim.ticket))return
        m.until=0
        delete m.proof
        if(online(scope,who,'*',p.wait??60)||stopped)delete m.workerAttempt
        else m.failed=true
      })
    }
  }
  function pump(){
    if(stopped)return
    let subscriptions
    try{
      const list=groups()
      subscriptions=accounts(root,db=>{
        const rows=db.prepare('SELECT * FROM subscriptions').all()
        if(list.length)for(const {project,version} of db.prepare('SELECT * FROM versions').all()){
          const scope=scopeOf(project,version),group=groupFor(scope,list)
          if(group)rows.push({scope,group})
        }
        return rows
      })
    }catch{return}
    if(!subscriptions.length)return
    for(let i=0;i<subscriptions.length&&running.size<8;i++){
      const sub=subscriptions[start%subscriptions.length]
      start=(start+1)%subscriptions.length
      const id=hash(sub)
      if(running.has(id)||running.size>=8)continue
      const ctrl=new AbortController()
      running.set(id,ctrl)
      processOne(sub,ctrl).catch(()=>console.error('collaboration_retry')).finally(()=>running.delete(id))
    }
  }
  const timer=setInterval(pump,3000)
  timer.unref()
  return {stop(){stopped=true;clearInterval(timer);for(const c of running.values())c.abort()}}
}
