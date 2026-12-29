import {semantic} from './semantic.mjs'
import {asrSettings,configured} from './asr.mjs'
import {prepareAgents,forTest,testAgent} from './background.mjs'
import {prepareRelay} from './relay.mjs'
import {admins,prepareControl,control,captureAccess} from './control.mjs'
import {prepareKeys,keyAction} from './remote.mjs'
// ldapts 9.3.11, MIT. Direct employee bind using plain LDAP. Never log a bind request.
import {Client} from './vendor/ldapts/index.mjs'
import {readFileSync} from 'node:fs'
import {isAbsolute} from 'node:path'
import {check,hash,load,secret,scopeOf} from './core.mjs'
import {accounts,employee,permissions,session} from './accounts.mjs'

export function directoryConfig(path){
  check(isAbsolute(path),'ldap_config')
  const c=load(path)
  const url=new URL(c.url)
  check(url.protocol==='ldap:'&&url.hostname&&!url.username&&!url.password&&!url.search&&!url.hash&&!url.pathname.replace('/',''),'ldap_url')
  check(typeof c.bind==='string'&&c.bind.split('{id}').length===2&&typeof c.base==='string'&&c.base.length>0,'ldap_config')
  for(const k of ['number','name','department'])check(typeof c[k]==='string'&&/^[a-zA-Z][a-zA-Z0-9-]{0,62}$/.test(c[k]),'ldap_config')
  check(!['caFile','tlsOptions','startTLS','startTls','hubCertFile','hubKeyFile'].some(k=>k in c),'ldap_config')
  return c
}
async function authenticate(c,id,password){
  employee(id)
  check(typeof password==='string'&&password.trim()&&password.length<=512&&!password.includes('\0'),'login_failed')
  const client=new Client({url:c.url,timeout:6000,connectTimeout:4000})
  try{
    // employee() permits only ASCII letters, digits, dot, underscore and dash.
    await client.bind(c.bind.replace('{id}',id),password)
    const {searchEntries:rows}=await client.search(c.base,{scope:'sub',filter:'('+c.number+'='+id+')',
      attributes:[c.number,c.name,c.department],sizeLimit:2,timeLimit:5})
    check(rows.length===1,'login_failed')
    function value(k){
      const v=Object.entries(rows[0]).find(([a])=>a.toLowerCase()===k.toLowerCase())?.[1]
      return typeof v==='string'&&v.length<=120&&!/[\x00-\x1f]/.test(v)?v.trim():''
    }
    check(value(c.number)===id,'login_failed')
    return {staff:id,name:value(c.name)||id,department:value(c.department)}
  }catch(e){
    throw Error(e.code===49||e.message==='login_failed'?'login_failed':'directory_unavailable')
  }finally{await client.unbind().catch(()=>{})}
}
export function prepare(root,ldap){
  accounts(root,db=>{
    db.exec(`CREATE TABLE IF NOT EXISTS directory_people(staff TEXT PRIMARY KEY,name TEXT,department TEXT);
      CREATE TABLE IF NOT EXISTS directory_sessions(fp TEXT PRIMARY KEY,kind TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS login_children(parent TEXT NOT NULL,child TEXT PRIMARY KEY);
      CREATE TRIGGER IF NOT EXISTS invalidate_children AFTER DELETE ON sessions BEGIN
        DELETE FROM sessions WHERE fingerprint IN (SELECT child FROM login_children WHERE parent=OLD.fingerprint);
        DELETE FROM login_children WHERE parent=OLD.fingerprint OR child=OLD.fingerprint;
        DELETE FROM directory_sessions WHERE fp=OLD.fingerprint;
      END;
      CREATE TABLE IF NOT EXISTS personal_asr(staff TEXT PRIMARY KEY,destination TEXT,generation TEXT,nonce TEXT,encrypted TEXT);
      CREATE TABLE IF NOT EXISTS provider(id INTEGER PRIMARY KEY,ldap INTEGER NOT NULL);`)
    prepareKeys(db)
    prepareControl(db)
    prepareRelay(db)
    prepareAgents(db)
    db.prepare('INSERT OR REPLACE INTO provider VALUES(1,?)').run(ldap?1:0)
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now())
    db.exec('DELETE FROM directory_sessions WHERE fp NOT IN (SELECT fingerprint FROM sessions)')
  })
}
function mint(db,staff,kind,token,expires){
  const fp=hash(token)
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(fp,staff,expires)
  db.prepare('INSERT INTO directory_sessions VALUES(?,?)').run(fp,kind)
}
const profile=(db,staff)=>db.prepare('SELECT staff,name,department FROM directory_people WHERE staff=?').get(staff)
export function displayIdentity(db,id){
  const who=profile(db,id)
  if(who)return {name:who.name,department:who.department}
}
export function directory(root,c,grant,isBook,localPort=null,createCanvas){
  const devices=new Map(),limits=new Map()
  let active=0
  function device(auth,b){
    check(c,'ldap_disabled')
    const now=Date.now()
    for(const [k,v] of devices)if(v.end<=now)devices.delete(k)
    const key=hash(auth)
    if(b.op==='directory_start'){
      check(devices.size<128&&!devices.has(key),'device_busy')
      check(Number.isInteger(b.port)&&b.port>1023&&b.port<=65535,'invalid_target')
      devices.set(key,{port:b.port,end:now+180000})
      return {ready:true}
    }
    const entry=devices.get(key)
    check(entry&&entry.end>now&&entry.staff&&entry.proof===hash(b.proof),'device_expired')
    devices.delete(key)
    return accounts(root,db=>{
      const owner=db.prepare('SELECT * FROM sessions WHERE fingerprint=?').get(entry.browser)
      check(owner?.staff===entry.staff&&owner.expires>now,'login_required')
      const token=secret()
      mint(db,owner.staff,'cli',token,owner.expires)
      db.prepare('INSERT INTO login_children VALUES(?,?)').run(entry.browser,hash(token))
      return {employeeNo:owner.staff,token}
    })
  }
  const name=localPort?'patrol-local-'+localPort:'__Host-patrol'
  function browserToken(req){
    const raw=req.headers.cookie?.split(/;\s*/).find(t=>t.startsWith(name+'='))?.slice(name.length+1)
    return raw&&/^[\w-]{43}$/.test(raw)?raw:null
  }
  async function web(req,res,grantPath){
    check(c,'ldap_disabled')
    let text=''
    req.setEncoding('utf8')
    for await(const part of req){text+=part;check(text.length<=(grantPath==='design'?5700000:grantPath==='workspace'?2*1024*1024:grantPath==='canvas'?128000:4096),'too_large')}
    const body=JSON.parse(text)
    const token=browserToken(req)
    const cookie=(value,age)=>res.setHeader('Set-Cookie',name+'='+value+'; Path='+(localPort?'/identity/':'/; Secure')+'; HttpOnly; SameSite=Strict; Max-Age='+age)
    if(grantPath==='login'){
      const now=Date.now(),id=employee(body.staff)
      for(const [k,v] of limits)if(v.until<=now)limits.delete(k)
      const bucket=limits.get(id.toLowerCase())??{until:now+60000,n:0}
      check(active<8&&limits.size<512&&bucket.n<5,'rate_limited')
      bucket.n++;limits.set(id.toLowerCase(),bucket)
      active++
      let user
      try{user=await authenticate(c,id,body.password)}finally{active--}
      const t=secret()
      accounts(root,db=>{
        if(token)db.prepare('DELETE FROM sessions WHERE fingerprint=?').run(hash(token))
        db.prepare('INSERT OR REPLACE INTO directory_people VALUES(?,?,?)').run(id,user.name,user.department)
        mint(db,id,'web',t,Date.now()+8*3600000)
      })
      cookie(t,8*3600)
      return {ok:true}
    }
    check(token,'login_required')
    if(grantPath==='agent_test'){
      const cfg=accounts(root,db=>{
        const me=session(db,token,{op:'whoami'},'web')
        check(me.projects.some(p=>p.projectNo===body.projectNo&&p.versions.includes(body.projectVersion)&&p.roles.some(r=>r!=='qa')),'no_access')
        return forTest(db,body,me.employeeNo)
      })
      return testAgent(cfg)
    }
    if(grantPath==='semantic'){
      const read=op=>accounts(root,db=>control(db,session(db,token,{op:'whoami'},'web'),{...body,op}))
      const query=read('search')
      const ranked=await semantic(query)
      const current=read('read')
      const valid=Array.isArray(ranked)&&['norms','implementation'].every(k=>current[k]?.revision===query.knowledge[k]?.revision)
      return {hits:valid?ranked:[],available:valid}
    }
    return accounts(root,db=>{
      const me=session(db,token,{op:'whoami'},'web')
      const user=profile(db,me.employeeNo)
      if(grantPath==='asr'){
        check(body.recentScope===hash(['recent',token]).slice(0,20),'login_required')
        const {recentScope,...input}=body
        return asrSettings(db,me.employeeNo,input)
      }
      if(grantPath==='design')return control(db,me,{...body,op:'design'})
      if(grantPath==='workspace')return control(db,me,body)
      if(grantPath==='logout'){
        session(db,token,{op:'logout'},'web');cookie('',0);return {ok:true}
      }
      if(grantPath==='local'){
        const entry=devices.get(body.request)
        check(entry&&entry.end>Date.now()&&!entry.staff,'device_expired')
        const proof=secret()
        entry.staff=user.staff;entry.browser=hash(token)
        entry.proof=hash(proof);entry.end=Date.now()+20000
        return {port:entry.port,proof}
      }
      if(grantPath==='me'){
        const projects=me.projects.filter(p=>p.roles.some(r=>r!=='qa')).map(p=>({...p,roles:p.roles.filter(r=>r!=='qa'),
          versions:p.versions.map(v=>({id:v,title:isBook(scopeOf(p.projectNo,v))})).filter(v=>v.title)
        })).filter(p=>p.versions.length)
        return {user,projects,asr:configured(db,me.employeeNo),global:admins().includes(me.employeeNo),recentScope:hash(['recent',token]).slice(0,20)}
      }
      check(['open','key_status','key_read','key_issue','key_reset','key_revoke','canvas'].includes(grantPath),'invalid_command')
      if(grantPath.startsWith('key_')&&body.projectNo===undefined&&body.projectVersion===undefined){
        check(['key_status','key_revoke'].includes(grantPath)||me.projects.some(p=>p.roles.some(r=>r!=='qa')&&
          p.versions.some(v=>isBook(scopeOf(p.projectNo,v)))),'no_access')
        return keyAction(db,grantPath,me.employeeNo)
      }
      const scope=scopeOf(body.projectNo,body.projectVersion)
      const access=permissions(db,token,scope,'web')
      check(access.roles.some(r=>r!=='qa')&&isBook(scope),'no_access')
      if(grantPath==='canvas'){
        check(access.roles.includes('product'),'product_only')
        return createCanvas(scope,db,me.employeeNo,body)
      }
      if(grantPath!=='open')return {...keyAction(db,grantPath,me.employeeNo),capture:captureAccess(db,scope,me.employeeNo)}
      if(body.recentScope!==undefined)check(body.recentScope===hash(['recent',token]).slice(0,20),'login_required')
      return {ticket:grant({scope,portal:true,discuss:true,walk:access.roles.includes('product'),fp:hash(token),once:true},60000)}
    })
  }
  return {device,web,browserToken}
}
