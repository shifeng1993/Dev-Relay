// Destinations and personal worker binaries come only from the Linux operator.
// Never send question text, credentials or repository locations to the group.
import {createHmac} from 'node:crypto'
import {spawn} from 'node:child_process'
import {isAbsolute} from 'node:path'
import {check,hash,load,root,scopeOf,secret,transact} from './core.mjs'
import {profileFor,online} from './background.mjs'
import {accounts,team} from './accounts.mjs'
import {tasks,retain,lease,attachResearch,references,basis,packet} from './collab.mjs'

export function prepareRelay(db){
  db.exec('CREATE TABLE IF NOT EXISTS subscriptions(project TEXT,version TEXT,staff TEXT,setting TEXT,PRIMARY KEY(project,version,staff))')
}
const params=(scope,id)=>[scope.projectNo,scope.projectVersion,id]
function settings(db,scope,id){
  const row=db.prepare('SELECT setting FROM subscriptions WHERE project=? AND version=? AND staff=?').get(...params(scope,id))
  return row?JSON.parse(row.setting):{ding:false,offline:false,delay:120}
}
function config(scope,id){
  const file=process.env.PATROL_CHANNELS
  if(!file)return {}
  try{
    const list=load(file).channels.filter(c=>c.staff===id&&c.projectNo===scope.projectNo&&c.projectVersion===scope.projectVersion)
    if(list.length!==1)return {}
    const {webhook,signSecret,worker,keyword}=list[0]
    if(worker)check(isAbsolute(worker),'bad_file')
    if(signSecret)check(typeof signSecret==='string'&&signSecret.length<=1024,'bad_secret')
    if(webhook){
      const url=new URL(webhook)
      check(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&!url.hash,'bad_destination')
      if(keyword)check(typeof keyword==='string'&&keyword.length<=20&&!/[\r\n]/.test(keyword),'bad_keyword')
    }
    return {webhook,signSecret,worker,keyword}
  }catch{return {}}
}
function publicPrefs(db,scope,id){
  const cfg=config(scope,id),p=settings(db,scope,id)
  const valid=p.binding===hash(cfg)
  return {canDing:!!cfg.webhook,external:!!cfg.worker,worker:!!cfg.worker&&valid&&p.offline&&!p.local,wait:p.wait??60,canOffline:true,ding:valid&&p.ding,offline:valid&&p.offline,delay:p.delay}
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

async function sendDing(cfg,scope,count,signal){
  const url=new URL(cfg.webhook)
  if(cfg.signSecret){
    const time=String(Date.now())
    const sign=createHmac('sha256',cfg.signSecret).update(time+'\n'+cfg.signSecret).digest('base64')
    url.searchParams.set('timestamp',time)
    url.searchParams.set('sign',sign)
  }
  const content='【'+(cfg.keyword||'巡检台')+'】'+scope.projectNo+' / '+scope.projectVersion+' 有 '+count+' 项协作待办，请登录巡检台查看「我的协作」。'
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
export function selectJob(s,team,who,p,cfg,now,started){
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
  async function processOne(subscription,ctrl){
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
      return transact(space(scope),scope,(db,s)=>fn(db,s,roles))
    })
    const job=visit((_,s,roles)=>selectJob(s,roles,who,p,cfg,Date.now(),started))
    if(!job)return
    channel=job.type==='ding'?'dingSeq':'offlineSeq'
    if(job.type==='ding'){
      let outcome='unknown'
      try{outcome=await sendDing(cfg,scope,job.keys.length,AbortSignal.any([ctrl.signal,AbortSignal.timeout(8000)]))}catch{}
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
    try{subscriptions=accounts(root,db=>db.prepare('SELECT * FROM subscriptions').all())}catch{return}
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
