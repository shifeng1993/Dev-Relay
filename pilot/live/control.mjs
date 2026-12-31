import {projectDocuments,recentWork} from './project-documents.mjs'
import {ciVersions} from './ci.mjs'
import {webShowcases} from './delivery.mjs'
import {technicalControl,template,setTemplate} from './technical.mjs'
import {components,baselines,pin} from './baseline.mjs'
import {designs,designAction} from './designs.mjs'
import {advance,move,origins,state,syncPlan,validHead,trackKey} from './git-context.mjs'
import {profileFor,setAgent,online,touch} from './background.mjs'
import {tasks,operate,handoffs} from './collab.mjs'
import {preferences} from './relay.mjs'
// Project management uses the browser's LDAP identity. A model key can never
// manage grants, repository mappings, or project standards.
import {existsSync,mkdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {root,load,save,scopeOf,check,hash,transact} from './core.mjs'
import {employee,team} from './accounts.mjs'
import {newBook} from './book.mjs'
import {routes,repository,branch} from './routing.mjs'
import {publish,inspect,validate,brief,lookup} from './knowledge.mjs'
const file=join(root,'administrators.json')
export function admins(ids){
  if(ids!==undefined){
    const list=[...new Set(ids.split(',').map(s=>employee(s.trim())))]
    save(file,list)
  }
  return existsSync(file)?load(file):[]
}
// PM is an organizational assignment. It never substitutes for product ownership.
const roles=['pm','product','front','back','ui','devtest']
const technical=['front','back','ui','devtest']
const fields=['team','version','routes','norms','implementation','capture','upload']
function defaults(allowCapture){
  return Object.fromEntries(roles.map(role=>[role,Object.fromEntries(fields.map(k=>[k,role==='pm'||(k==='capture'&&allowCapture)]))]))
}
export function prepareControl(db){
  const upgrading=!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='project_policy'").get()
  db.exec(`CREATE TABLE IF NOT EXISTS technical_templates(project TEXT PRIMARY KEY,name TEXT,text TEXT,revision INTEGER);
    CREATE TABLE IF NOT EXISTS project_access(project TEXT,staff TEXT,mode TEXT,PRIMARY KEY(project,staff,mode));
    CREATE TABLE IF NOT EXISTS project_policy(project TEXT PRIMARY KEY,rules TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS project_audit(seq INTEGER PRIMARY KEY,project TEXT,actor TEXT,action TEXT,at TEXT,detail TEXT);`)
  // Snapshot existing projects once. Never infer project managers from old admin grants.
  if(upgrading)db.prepare('INSERT INTO project_policy SELECT DISTINCT project, ? FROM versions').run(JSON.stringify(defaults(false)))
}
const ids=(db,no,mode)=>db.prepare('SELECT staff FROM project_access WHERE project=? AND mode=? ORDER BY staff').all(no,mode).map(r=>r.staff)
const space=scope=>join(root,'projects',hash(scope))
const libs=['norms','implementation']
function rulesFor(db,no){
  const row=db.prepare('SELECT rules FROM project_policy WHERE project=?').get(no)
  if(!row)return defaults(true)
  const rules=JSON.parse(row.rules)
  // Preserve previous access when loading a policy saved before upload-only grants.
  for(const role of roles)rules[role].upload??=false
  return rules
}
function capabilities(db,no,who,global=false){
  const rules=rulesFor(db,no)
  const assigned=db.prepare('SELECT role FROM grants WHERE project=? AND staff=?').all(no,who).map(r=>r.role).filter(r=>roles.includes(r))
  const legacy=db.prepare('SELECT mode FROM project_access WHERE project=? AND staff=?').all(no,who).map(r=>r.mode)
  const admin=global||(assigned.length>0&&legacy.includes('manage'))
  const captureRoles=assigned.filter(r=>rules[r].capture||(legacy.includes('capture')&&technical.includes(r)))
  const rights=Object.fromEntries(fields.map(k=>[k,k==='capture'?captureRoles.length>0:admin||assigned.some(r=>rules[r][k])]))
  return {rights,captureRoles}
}
function configuration(db,no){
  const roster={pm:[],...team(db,no).roles}
  const config={roster,managers:ids(db,no,'manage'),writers:ids(db,no,'capture'),rules:rulesFor(db,no),routes:routes(db,no)}
  return {...config,stamp:hash(config)}
}
function normalizeRules(input){
  const valid=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k))
  check(valid(input,roles)&&roles.every(r=>valid(input[r],fields)&&fields.every(k=>typeof input[r][k]==='boolean')),'invalid_grant')
  return Object.fromEntries(roles.map(r=>[r,Object.fromEntries(fields.map(k=>[k,input[r][k]]))]))
}
export function captureAccess(db,scope,who){
  const {captureRoles}=capabilities(db,scope.projectNo,who)
  const mapped=routes(db,scope.projectNo).some(r=>r.projectVersion===scope.projectVersion)
  return {roles:captureRoles,mapped}
}
function audit(db,no,who,op,detail){
  db.prepare('INSERT INTO project_audit(project,actor,action,at,detail) VALUES(?,?,?,?,?)').run(no,who,op,new Date().toISOString(),detail)
}
function catalog(db,me,global){
  const entries=[]
  for(const {project,version} of db.prepare('SELECT * FROM versions ORDER BY project,version').all()){
    const {rights}=capabilities(db,project,me.employeeNo,global)
    const manage=rights.team
    if(!manage&&!me.projects.some(p=>p.projectNo===project&&p.roles.some(r=>r!=='qa')))continue
    const scope=scopeOf(project,version)
    const title=transact(space(scope),scope,(_,s)=>s.book?.title)
    if(title)entries.push({...scope,title,manage,rights})
  }
  return {entries,global}
}
export function registerVersion(db,no,version){
  const existing=db.prepare('SELECT 1 FROM versions WHERE project=?').get(no)
  db.prepare('INSERT INTO versions VALUES(?,?)').run(no,version)
  if(!existing&&db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='project_policy'").get()){
    const rules=defaults(true)
    rules.front.upload=rules.back.upload=true
    db.prepare('INSERT OR IGNORE INTO project_policy VALUES(?,?)').run(no,JSON.stringify(rules))
  }
}
function create(db,scope,title,staff,copy,inherit){
  const {projectNo:no,projectVersion:v}=scope
  const book=newBook(title),dir=space(scope)
  check(!existsSync(dir),'scope_exists')
  let norms
  if(copy){
    const from=scopeOf(no,copy.version)
    check(db.prepare('SELECT 1 FROM versions WHERE project=? AND version=?').get(no,from.projectVersion),'no_access')
    norms=transact(space(from),from,(_,s)=>s.book?.norms)
    check(norms&&!norms.sample&&norms.revision===copy.revision,'stale_library')
  }
  let inherited
  if(inherit){
    const from=scopeOf(no,inherit)
    check(db.prepare('SELECT 1 FROM versions WHERE project=? AND version=?').get(no,inherit),'no_access')
    const all=routes(db,no),rows=all.filter(r=>r.projectVersion===inherit)
    inherited=transact(space(from),from,(_,s)=>{
      const tracks={},inventory={}
      for(const r of components(db,s)){
        const k=trackKey(r.repository,r.branch)
        if(r.commit)tracks[k]={repository:r.repository,branch:r.branch,head:r.commit,via:'inherit',history:[]}
        if(r.facts)inventory[k]=s.inventory[k]
      }
      return {tracks,inventory,baselines:s.baselines}
    })
    registerVersion(db,no,v)
    routes(db,no,[...all,...rows.map(r=>({...r,projectVersion:v}))])
  }else registerVersion(db,no,v)
  mkdirSync(dir,{mode:0o700})
  try{
    transact(dir,scope,(_,s)=>{
      s.mode='employee-session';s.book=book
      if(inherited){
        s.book.gitTracks=inherited.tracks
        s.inventory=inherited.inventory
        s.baselines=inherited.baselines
      }
      if(norms){
        commit(s,'norms',0,norms.baseline,norms.items,staff,'admin')
        s.book.journal.at(-1).record.copiedFrom={version:copy.version,revision:copy.revision}
      }
    },true)
    audit(db,no,staff,'create',v+' · '+title)
  }catch(e){rmSync(dir,{recursive:true,force:true});throw e}
}
function saveConfig(db,no,who,body,global){
  const prev=configuration(db,no)
  check(body.stamp===prev.stamp,'stale_config')
  if(body.op==='routes'){
    check(Array.isArray(body.rows),'invalid_routes')
    routes(db,no,body.rows)
    audit(db,no,who,'routes',body.rows.length+' 条映射')
  }else if(body.op==='permissions'){
    const rules=normalizeRules(body.rules)
    db.prepare('INSERT OR REPLACE INTO project_policy VALUES(?,?)').run(no,JSON.stringify(rules))
    db.prepare('DELETE FROM project_access WHERE project=?').run(no)
    const changes=roles.flatMap(r=>fields.filter(k=>rules[r][k]!==prev.rules[r][k]).map(k=>r+' '+(rules[r][k]?'+':'-')+k))
    audit(db,no,who,'permissions',changes.join('、')+(prev.managers.length+prev.writers.length?' 已切换为按角色授权':''))
  }else{
    check(body.roster&&body.managers===undefined&&body.writers===undefined,'invalid_team')
    const updated=team(db,no,{...body.roster,qa:prev.roster.qa},true)
    const members=new Set(Object.entries(updated.roles).filter(([k])=>k!=='qa').flatMap(([,v])=>v))
    audit(db,no,who,'team',members.size+' 位成员 · '+(updated.roles.pm?.length??0)+' 位项目经理')
  }
  if(body.op!=='routes')check(global||capabilities(db,no,who).rights.team,'remove_self')
  return {ok:true}
}
function guard(item){
  for(const str of Object.values(item))check(typeof str==='string'&&!/(?:password|passwd|token|api[_-]?key|secret|密码|密钥)\s*[:=：]|(?:[A-Z]:[\\/]|\/Users\/|\/home\/)|-----BEGIN|\bsk-[\w-]{10,}/i.test(str),'private_data')
}
function commit(s,lib,base,baseline,items,who,role){
  const old=s.book[lib]
  check((old?.revision??0)===base,'stale_library')
  check(Array.isArray(items),'invalid_library')
  guard({baseline})
  // The full document has a dedicated validator allowing Markdown links and line breaks.
  for(const item of items)guard(brief(item))
  const data={...s.scope,library:lib,revision:base+1,baseline,sample:false,items}
  validate(s.scope,lib,data)
  if(old&&!old.sample&&hash(old.items)===hash(items)&&baseline===old.baseline)return {step:'unchanged',revision:base}
  const result=publish(s,lib,data)
  const event=s.book.journal.at(-1)
  event.employeeNo=who;event.role=role
  return {step:result.step,revision:data.revision,touched:result.touched,changed:event.record.changed}
}
export function control(db,me,body){
  const who=me.employeeNo,global=admins().includes(who)
  const {op,projectNo:no,projectVersion:v}=body
  if(op==='catalog')return catalog(db,me,global)
  const scope=scopeOf(no,v),{rights}=capabilities(db,no,who,global),manage=rights.team
  const member=me.projects.find(p=>p.projectNo===no&&p.versions.includes(v)&&p.roles.some(r=>r!=='qa'))
  check(manage||member||(op==='create'&&rights.version),'no_access')
  if(op==='create'){
    const exists=!!db.prepare('SELECT 1 FROM versions WHERE project=?').get(no)
    check(exists?rights.version&&body.existing===true:global&&body.existing===false,'project_conflict')
    if(body.inherit)check(exists&&rights.routes,'no_access')
    create(db,scope,body.title,who,body.copy,body.inherit)
    return {ok:true}
  }
  check(db.prepare('SELECT 1 FROM versions WHERE project=? AND version=?').get(no,v),'no_access')
  if(op==='tech_template'){
    check(rights.norms,'no_access')
    const result=setTemplate(db,no,body)
    audit(db,no,who,op,'技术设计模板 · '+result.revision)
    return result
  }
  if(['presence','research','mine','settings','ding','offline','seen','assign','agent'].includes(op)){
    check(member,'no_access')
    if(op==='presence'){
      touch(scope,who,'*')
      return {ok:true}
    }
    if(op==='research'&&body.remove===true){
      if(profileFor(db,scope,who).active)preferences(db,scope,who,{op:'offline',offline:false})
      setAgent(db,scope,who,{remove:true})
    }else if(op==='research'){
      const {mode,wait,destination,sealed}=body
      check(['off','library','worker','model'].includes(mode),'agent_settings')
      const external=preferences(db,scope,who).external
      check(mode!=='worker'||external,'bad_channel')
      setAgent(db,scope,who,mode==='model'?{wait,destination,sealed}:{manualOnly:true})
      preferences(db,scope,who,{op:'offline',offline:['library','worker'].includes(mode),wait,external,local:mode==='library'})
    }
    if(op==='agent')setAgent(db,scope,who,body)
    const agent=profileFor(db,scope,who)
    agent.online=member.roles.filter(r=>online(scope,who,r,agent.wait))
    const prefs=preferences(db,scope,who,['settings','ding','offline'].includes(op)?body:null)
    const roster=team(db,no).roles
    return transact(space(scope),scope,(store,s)=>{
      if(op==='seen'||op==='assign'){
        check(member.roles.includes('product'),'no_access')
        operate(store,s,roster,who,'product','web',[op,body.key,body.member])
      }
      const items=tasks(s,roster,who)
      for(const item of items){
        const m=s.dispatch?.[item.key]
        if(m)item.delivery=m.ding,item.attempts=m.attempts,item.workerFailed=m.failed
        if(item.kind.startsWith('assign_')){
          const row=[...s.book.sections,...s.book.boards??[]].find(r=>r.id===item.id)
          const assigned=row?.assignments?.[item.target]
          item.people=roster[item.target].filter(id=>!assigned?.length||assigned.includes(id))
        }
      }
      return {prefs,items,agent,handoffs:s.book?handoffs(s,roster,who):[]}
    })
  }
  if(['team','routes','permissions'].includes(op)){
    check(op==='routes'?rights.routes:rights.team,'no_access')
    return saveConfig(db,no,who,body,global)
  }
  return transact(space(scope),scope,(store,s)=>{
    const b=s.book
    if(op==='documents'){
      check(b,'book_required')
      // Only an authorized browser session can read project management changes.
      const audit=manage?db.prepare('SELECT actor,action,at,detail FROM project_audit WHERE project=? ORDER BY seq').all(no):[]
      return projectDocuments(db,s,team(db,no).roles,who,undefined,audit)
    }
    if(['technical','tech_version','tech_review'].includes(op)){
      check(b,'book_required')
      const canReview=manage||member?.roles.some(r=>['pm','front','back','devtest'].includes(r))
      const result=technicalControl(s,body,who,canReview)
      if(op!=='technical')return result
      const {name,revision}=template(db,no)
      return {...result,canReview,canImport:rights.norms,template:{name,revision}}
    }
    if(op==='showcase'){
      check(b&&typeof body.id==='string'&&body.id,'missing_section')
      const allowed=manage||member?.roles.some(r=>['front','back','devtest'].includes(r))
      return {demos:webShowcases(db,s,team(db,no).roles,body.id,allowed)}
    }
    if(op==='baseline'){
      check(rights.routes,'no_access')
      const result=pin(s,components(db,s),body.product,body.stamp)
      audit(db,no,who,'baseline',v+' · '+(body.product||'默认产品')+' · '+result.components+' 个组件')
      return result
    }
    if(op==='search')return {...scope,...lookup(b,body.query)}
    if(op==='design'){
      const writer=manage||member?.roles.some(r=>['pm','ui','product'].includes(r))
      return designAction(store,s,who,!!writer,{...body,source:'manual'})
    }
    check(b,'book_required')
    if(op==='read'){
      const full=(manage||rights.routes)?configuration(db,no):null
      const config=manage?{...full,routes:rights.routes?full.routes:[]}:rights.routes?{routes:full.routes,stamp:full.stamp}:null
      const people=manage?Object.fromEntries([...new Set(roles.flatMap(r=>config.roster[r]))].map(id=>
        [id,db.prepare('SELECT name,department FROM directory_people WHERE staff=?').get(id)??{}])):{}
      const audit=manage?db.prepare('SELECT * FROM project_audit WHERE project=? ORDER BY seq DESC LIMIT 16').all(no):[]
      return {...scope,showcases:s.delivery?webShowcases(db,s,team(db,no).roles):[],...(rights.routes?{baselines:ciVersions(s,baselines(s,components(db,s)))}:{}),designUpdates:designs(b,who).filter(x=>x.unread).length,title:b.title,manage,rights,config,people,knowledge:inspect(b,true),maintenance:{
          pending:b.recheck??[],sources:Object.values(b.gitTracks??{}).map(({history,...info})=>info)
        },norms:b.norms,implementation:b.implementation,
        history:b.journal.filter(x=>x.op==='knowledge').slice(-24).reverse(),
        audit,...(body.includeRecentWork===true?{recentWork:recentWork(db,b,who,[...audit].reverse())}:{})}
    }
    if(op==='adopt'){
      check(rights.norms,'no_access')
      check(!libs.some(k=>b[k]?.sample),'sample_readonly')
      check((b.norms?.revision??0)===body.base&&(b.implementation?.revision??0)===body.implementationRevision,'stale_library')
      const r=inspect(b,true).index.suggestions.find(r=>r.id===body.id&&r.line===body.line&&r.library===body.library)
      check(r&&!r.conflict&&!b.norms?.items.some(t=>t.topic===r.topic),'stale_library')
      const source=r.source.slice(0,280)+' · L'+r.line
      const text=({ 'display.pageSize':'每页 '+r.value+' 条','technical.timeout':'请求超时 '+r.value+' 秒',
        'business.retention':'保留 '+r.value+' 天' })[r.topic]??r.topic+' = '+r.value
      const item={topic:r.topic,value:r.value,applies:body.applies,level:r.level,text,source}
      return commit(s,'norms',body.base,b.norms?.baseline||v+' · 项目规范',[item,...b.norms?.items??[]],who,'admin')
    }
    if(op==='upload'){
      // Clients may only append reference documents. Existing evidence, rules
      // and the baseline always come from the transaction's current snapshot.
      const old=b.implementation, additions=body.items
      check(rights.upload&&body.lib==='implementation','no_access')
      check(!b.norms?.sample&&!old?.sample,'sample_readonly')
      check(Array.isArray(additions)&&additions.length>0&&additions.every(r=>
        r?.level==='doc'&&r.topic?.startsWith?.('technical.u1_')&&typeof r.document==='string'),'invalid_document')
      const occupied=new Set([...b.norms?.items??[],...old?.items??[]].map(r=>r.topic))
      check(additions.every(r=>!occupied.has(r.topic)),'duplicate_topic')
      return commit(s,body.lib,body.base,old?.baseline||v+' · 项目资料',
        [...additions,...old?.items??[]],who,'member')
    }
    check(libs.includes(body.lib)&&rights[body.lib],'no_access')
    check(op==='publish'&&libs.includes(body.lib),'invalid_command')
    const old=b[body.lib]
    check(!old?.sample,'sample_readonly')
    return commit(s,body.lib,body.base,body.baseline,body.items,who,'admin')
  })
}

export function captureInfo(db,scope,who,role,book,inventory){
  const enabled=capabilities(db,scope.projectNo,who).captureRoles.includes(role)&&!libs.some(lib=>book[lib]?.sample)
  if(!enabled)return {enabled:false}
  const sources=routes(db,scope.projectNo).filter(r=>r.projectVersion===scope.projectVersion)
  const plan=syncPlan(book,sources)
  if(inventory)for(const r of plan){
    if(validHead(r.head)&&!r.deleted&&!r.gap&&!r.mixed&&inventory[trackKey(r.repository,r.branch)]?.commit!==r.head)
      r.inventoryPending=true
  }
  return {enabled:true,sources:plan,baseRevision:book.implementation?.revision??0,
    instruction:'在已授权的当前仓库匹配 repository、branch。只读核对已推送的分支提交。与 head 不同或 gap、mixed 为真时，先按 patrol_sync 说明增量核查。优先用 patrol_capture 补齐 pending，确认已删除且无替代时用 patrol_retire；初次仅采集任务相关实现。已授权且本地与已推送的 head 一致时，若 inventoryPending 为真且本轮未采集，调用一次 patrol_sync（before 和 commit 均填 head，changedTopics 填 []）。sync 或 capture 后检查 inventory 回执。没有自动索引时从当前提交的静态路由和接口定义提取元数据，调用 patrol_inventory，仅传核实过的完整结构摘要。无仓库或无权限跳过，不要求用户维护。'}
}
export function capture(db,s,who,role,args){
  const info=captureInfo(db,s.scope,who,role,s.book)
  check(info.enabled,'capture_denied')
  const [,base,rawRepo,rawBranch,commitId,raw]=args
  const repo=repository(rawRepo),ref=branch(rawBranch)
  check(info.sources.some(r=>r.repository===repo&&r.branch===ref),'unmapped_source')
  check(validHead(commitId)&&/^(0|[1-9]\d*)$/.test(base),'invalid_evidence')
  let rows
  try{rows=JSON.parse(raw)}catch{throw Error('invalid_evidence')}
  check(Array.isArray(rows)&&rows.length>0&&rows.length<=30,'invalid_evidence')
  const refs=origins(s.book)
  const {head,mixed,deleted}=state(s.book,repo,ref,refs)
  check(!info.sources.find(r=>r.repository===repo&&r.branch===ref).gap&&!deleted&&!mixed&&(!head||head===commitId),'stale_head')
  const seen=new Set(),old=s.book.implementation
  const map=new Map((old?.items??[]).map(i=>[i.topic,i]))
  const updates=[]
  for(const r of rows){
    check(r&&typeof r==='object'&&typeof r.path==='string'&&/^[\p{L}\p{N}_.@/-]+#[\p{L}\p{N}_.$:-]+$/u.test(r.path)&&
      !r.path.startsWith('/')&&!r.path.split('/').includes('..')&&!/(^|\/)\.env|\.(pem|key)#/i.test(r.path)&&!seen.has(r.topic),'invalid_evidence')
    seen.add(r.topic)
    check(Object.keys(r).sort().join() === 'applies,level,path,text,topic,value','invalid_evidence')
    const {path,...fields}=r
    const source=repo+'@'+commitId+' '+path
    check(source.length<=300,'source_length')
    const item={...fields,source}
    guard(item)
    const pending=s.book.recheck?.find(t=>t.topic===item.topic)
    check(!pending||pending.repository===repo&&pending.branch===ref,'source_conflict')
    const prior=map.get(item.topic)
    if(prior){
      check(refs.get(item.topic)?.repository===repo&&refs.get(item.topic)?.branch===ref,'source_conflict')
      if(refs.get(item.topic).path===path&&['text','value','level','applies'].every(k=>item[k]===prior[k]))continue
    }
    map.set(item.topic,item)
    updates.push({topic:item.topic,path})
  }
  check(Number(base)===info.baseRevision||!updates.length,'stale_library')
  if(!updates.length)return {step:'unchanged',revision:info.baseRevision}
  const result=commit(s,'implementation',Number(base),'Git · '+commitId.slice(0,12),[...map.values()],who,role)
  if(!head)move(s.book,repo,ref,commitId,'capture')
  s.book.journal.at(-1).record.capture={repository:repo,branch:ref,commit:commitId,updates}
  return result
}

export function sync(db,s,who,role,args){
  const [,base,rawRepo,rawBranch,before,after,raw]=args
  const repo=repository(rawRepo),ref=branch(rawBranch)
  const info=captureInfo(db,s.scope,who,role,s.book)
  check(info.enabled,'capture_denied')
  check(info.sources.some(r=>r.repository===repo&&r.branch===ref),'unmapped_source')
  let topics
  try{topics=JSON.parse(raw)}catch{throw Error('invalid_evidence')}
  return advance(s,repo,ref,{base,before,after,topics,via:'mcp'},
    (n,items)=>commit(s,'implementation',n,'Git · '+after.slice(0,12),items,who,role))
}
// A source disappearing is not proof of an opposite business fact. Retire only
// suspended references. This action never re-confirms a decision or a test.
export function retire(db,s,who,role,args){
  const [,base,rawRepo,rawBranch,head,raw]=args
  const repo=repository(rawRepo),ref=branch(rawBranch)
  const info=captureInfo(db,s.scope,who,role,s.book)
  check(info.enabled,'capture_denied')
  const track=info.sources.find(r=>r.repository===repo&&r.branch===ref)
  check(track,'unmapped_source')
  check(validHead(head)&&track.head===head&&!track.deleted&&!track.gap,'stale_head')
  check(String(info.baseRevision)===base,'stale_library')
  let topics
  try{topics=JSON.parse(raw)}catch{throw Error('invalid_evidence')}
  check(Array.isArray(topics)&&topics.length>0&&topics.length<=30&&topics.every(t=>track.pending.some(r=>r.topic===t)),'invalid_evidence')
  const b=s.book
  b.recheck=b.recheck.filter(r=>!topics.includes(r.topic))
  b.sequence++
  b.journal.push({op:'retire',id:'implementation',revision:info.baseRevision,employeeNo:who,role,
    time:new Date().toISOString(),record:{repository:repo,branch:ref,head,topics}})
  return {step:'retired',topics,revision:info.baseRevision}
}
export function receivePush(db,scope,repo,ref,event){
  check(routes(db,scope.projectNo).some(r=>r.projectVersion===scope.projectVersion&&r.repository===repo&&r.branch===ref),'unmapped_source')
  return transact(space(scope),scope,(_,s)=>{
    check(s.book&&!libs.some(k=>s.book[k]?.sample),'capture_denied')
    return advance(s,repo,ref,{...event,via:'push'},(n,items)=>
      commit(s,'implementation',n,'Git · '+event.after.slice(0,12),items,'git','push'))
  })
}
