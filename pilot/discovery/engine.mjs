import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {run,title,sourceFor} from './project/checks.mjs'
import {localDraft} from './writing.mjs'

const read=file=>readFileSync(new URL('./project/'+file,import.meta.url),'utf8')
const json=file=>JSON.parse(read(file))
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const requireThat=(value,error)=>{if(!value)throw Error(error)}
const safeText=t=>typeof t==='string'&&t.trim()&&t.length<=400&&!/[<>\x00-\x1f]/.test(t)
const unique=a=>[...new Set(a)]
export function project(){
  return {team:json('team.json'),catalog:json('catalog.json'),history:json('docs/history.json'),api:json('docs/api.json')}
}
export function candidates(catalog,text){
  return catalog.filter(t=>t.match.every(group=>group.some(word=>text.includes(word))))
}
// Only names from the maintenance-owned registry may select source files or tests.
const paths=new Set(['web/index.mjs','service/index.mjs'])
function owner(team,id,roles){
  const member=Object.hasOwn(team.members,id)&&team.members[id]
  requireThat(member&&roles.includes(member.role),'owner_unresolved')
  return member
}
function impact(data,topic,answers){
  const {team,api}=data
  const groups=new Map()
  for(const rule of topic.rules){
    if(!Object.entries(rule.when??{}).every(([k,v])=>v===answers[k]))continue
    const id=rule.module
    const m=team.modules[id]
    requireThat(m&&paths.has(m.path),'module_unresolved')
    const member=owner(team,m.owner,['front','back'])
    if(!groups.has(id))groups.set(id,{module:id,label:m.label,member,path:m.path,questions:[],checks:[],api:m.api?api[m.api]:null})
    const p=groups.get(id)
    p.questions.push(rule.ask)
    p.checks.push(...rule.checks)
  }
  requireThat(groups.size,'empty_impact')
  return [...groups.values()].map(p=>{
    p.checks=unique(p.checks)
    p.signature=digest([p,read(p.path),p.member.role==='back'?read('service/schema.sql'):null,read('checks.mjs')])
    return p
  })
}

const base=(id,text)=>({id,text,version:1,answers:{},answerVersions:{},reviews:{},qa:{},events:[],prior:[],plans:[],state:'草稿'})
function record(item,actor,what){item.events.push({version:item.version,actor,what})}
const keyFor=(i,p,kind)=>[...(i.scope?[i.scope.projectNo,i.scope.projectVersion]:[]),i.id,i.version,p.module,kind].join('/')
function pending(item){
  if(!['研发核实','待复验'].includes(item.state))return []
  const out=[]
  for(const p of item.plans){
    const reply=item.reviews[p.module]
    if(item.qa[p.module])continue
    const kind=reply?'verify':'inspect'
    const who=reply?item.tester:p.member
    out.push({id:item.id,version:item.version,title:item.title,job:keyFor(item,p,kind),owner:who.name,
      client:who.client,kind,module:p.module,label:p.label,questions:p.questions,path:p.path,checks:p.checks.map(title)})
  }
  return out
}
function refresh(item){
  if(item.plans.some(p=>!item.reviews[p.module]))item.state='研发核实'
  else if(item.plans.some(p=>!item.qa[p.module]))item.state='待复验'
  else item.state=Object.values(item.qa).some(e=>e.tests.some(t=>!t.pass))?'有差距，待产品取舍':'样例通过，待产品判断'
}
function topicOf(data,item){return data.catalog.find(t=>t.id===item.topic)}
function questions(item,topic){
  if(!topic)return ['具体要改哪个模块？请只描述一个业务目标。']
  return topic.fields.filter(f=>!item.answers[f.key]).map(f=>f.ask)
}
function snapshot(data,item,render){
  const topic=topicOf(data,item)
  const q=item.state==='已撤回'?[]:questions(item,topic)
  const material={item,topic,questions:q,plans:item.plans,history:data.history[topic?.history]}
  const draft=render(structuredClone(material))
  const field=q.length?topic?.fields.find(f=>!item.answers[f.key]):undefined
  const tests=item.plans.flatMap(p=>item.qa[p.module]?.tests??[])
  return {...structuredClone(item),draft,history:topic?.history,next:q[0],options:field?.options,
    fields:topic?.fields,queue:pending(item),passed:tests.filter(x=>x.pass).length,total:tests.length,
    candidates:candidates(data.catalog,item.text).map(t=>t.title)}
}
function publish(data,item,topic,actor){
  const plans=impact(data,topic,item.answers)
  const tester=owner(data.team,data.team.testOwner,['qa'])
  const old=item.plans
  const reviews={},qa={}
  const kept=[],affected=[]
  for(const p of plans){
    const prior=old.find(o=>o.module===p.module)
    if(prior?.signature===p.signature&&item.reviews[p.module]){
      reviews[p.module]=item.reviews[p.module]
      if(item.tester?.client===tester.client&&item.qa[p.module])qa[p.module]=item.qa[p.module]
      kept.push(p.label)
    }else affected.push(p.label)
  }
  const removed=old.filter(x=>!plans.some(p=>p.module===x.module)).map(x=>x.label)
  Object.assign(item,{reviews,qa,plans,tester,delta:{affected,kept,removed},title:topic.title})
  refresh(item)
  record(item,actor,'确认范围。需核实 '+(affected.join('、')||'无')+(kept.length?'。沿用 '+kept.join('、'):'')+(removed.length?'。停止 '+removed.join('、'):''))
}
function selectField(topic,item,p){
  const field=topic.fields.find(f=>f.key===p.field)
  requireThat(field&&field.options.includes(p.value),'unconfirmed_scope')
  return field
}
export function service(db,{data=project(),render=localDraft,recovery=false,scope=null}={}){
  db.exec('CREATE TABLE IF NOT EXISTS requirements(id TEXT PRIMARY KEY,body TEXT NOT NULL)')
  if(recovery)db.exec('CREATE TABLE IF NOT EXISTS recovery_devices(client TEXT PRIMARY KEY, binding TEXT NOT NULL)')
  const all=()=>db.prepare('SELECT body FROM requirements ORDER BY id').all().map(r=>JSON.parse(r.body))
  const get=id=>{
    const row=db.prepare('SELECT body FROM requirements WHERE id=?').get(id)
    requireThat(row,'missing_requirement')
    return JSON.parse(row.body)
  }
  const save=item=>db.prepare('INSERT OR REPLACE INTO requirements VALUES(?,?)').run(item.id,JSON.stringify(item))
  return function transact({role,client},p){
    requireThat(p&&typeof p==='object'&&!Array.isArray(p),'bad_request')
    const members=Object.values(data.team.members).filter(m=>m.role===role&&m.client===client)
    requireThat(members.length===1,'not_a_member')
    const actor=members[0].name
    const product=role==='product'
    const allowed={
      intake:['id','text'],locate:['id','version','text'],status:['id'],reply:['id','version','field','value'],confirm:['id','version'],
      correct:['id','version','field','value'],revise:['id','version','field','value'],inbox:[],read:['id','version','job'],work:['id','version','job','reference']
    }
    if(recovery)Object.assign(allowed,{register:['binding'],sync:['binding'],receipt:['id','version','job','reference'],withdraw:['id','version']})
    requireThat(Object.hasOwn(allowed,p.op)&&Object.keys(p).every(k=>k==='op'||allowed[p.op].includes(k)),'invalid_fields')
    if(p.op==='register'||p.op==='sync'){
      requireThat(typeof p.binding==='string'&&/^[a-f0-9]{64}$/.test(p.binding),'invalid_binding')
      if(p.op==='register')db.prepare('INSERT OR IGNORE INTO recovery_devices VALUES (?,?)').run(client,p.binding)
      requireThat(db.prepare('SELECT binding FROM recovery_devices WHERE client=?').get(client)?.binding===p.binding,'device_mismatch')
      return {client,role,jobs:all().flatMap(pending).filter(j=>j.client===client)}
    }
    if(p.op==='inbox')return all().flatMap(pending).filter(j=>j.client===client)
    requireThat(typeof p.id==='string'&&/^[A-Z][A-Z0-9-]{1,30}$/.test(p.id),'bad_id')
    if(p.op==='intake'){
      requireThat(product&&safeText(p.text),'product_input_only')
      if(all().some(x=>x.id===p.id)){
        const item=get(p.id)
        requireThat(p.text===item.text,'id_conflict')
        return snapshot(data,item,render)
      }
      const item=base(p.id,p.text)
      if(scope)item.scope={...scope}
      const matches=candidates(data.catalog,p.text)
      if(matches.length===1)item.topic=matches[0].id
      item.state=matches.length===1?'待澄清':'待定位'
      record(item,actor,'记录产品原话，生成草稿')
      save(item)
      return snapshot(data,item,render)
    }
    const item=get(p.id),topic=topicOf(data,item)
    if(p.op==='status'){
      requireThat(product,'product_only')
      return snapshot(data,item,render)
    }
    requireThat(p.version===item.version,'stale_version')
    if(p.op==='receipt'){
      const r=[...Object.values(item.reviews),...Object.values(item.qa)].find(r=>r.client===client&&r.job===p.job&&r.version===p.version)
      if(r){
        requireThat(r.reference===p.reference,'evidence_required')
        return {status:'committed',job:r.job,matched:r.tests.filter(t=>t.pass).length,total:r.tests.length}
      }
      requireThat(pending(item).some(j=>j.client===client&&j.job===p.job),'no_matching_job')
      return {status:'pending'}
    }
    if(p.op==='withdraw'){
      requireThat(product,'product_only')
      if(item.state!=='已撤回'){
        const {prior,events,...history}=item
        item.prior.push(structuredClone(history))
        item.version++
        item.state='已撤回'
        item.plans=[]
        item.qa={}
        item.reviews={}
        record(item,actor,'撤回需求，停止后续检查')
        save(item)
      }
      return snapshot(data,item,render)
    }
    requireThat(item.state!=='已撤回','withdrawn')
    if(p.op==='locate'){
      requireThat(product&&!topic&&safeText(p.text),'clarification_only')
      const matches=candidates(data.catalog,p.text)
      requireThat(matches.length===1,'topic_unresolved')
      item.topic=matches[0].id
      item.clarification=p.text
      item.state='待澄清'
      record(item,actor,'明确本条业务目标。'+p.text)
      save(item)
      return snapshot(data,item,render)
    }
    requireThat(topic,'topic_unresolved')
    if(['reply','correct','confirm','revise'].includes(p.op)){
      requireThat(product,'product_only')
      if(p.op==='confirm'){
        requireThat(!questions(item,topic).length,'missing_decision')
        if(!item.plans.length)publish(data,item,topic,actor)
      }else{
        const field=selectField(topic,item,p)
        const revise=p.op==='revise'
        const correct=p.op==='correct'
        if(correct)requireThat(!item.plans.length&&item.answers[field.key],'draft_answer_only')
        if(revise)requireThat(item.plans.length,'not_confirmed')
        if(item.answers[field.key]===p.value)return snapshot(data,item,render)
        if(revise||correct){
          const {prior,events,...history}=item
          item.prior.push(structuredClone(history))
          item.version++
        }else{
          requireThat(!item.plans.length&&!item.answers[field.key],'conflicting_reply')
          requireThat(topic.fields.find(f=>!item.answers[f.key])?.key===field.key,'wrong_question')
        }
        item.answers[field.key]=p.value
        item.answerVersions[field.key]=item.version
        record(item,actor,field.ask+' '+p.value)
        if(revise)publish(data,item,topic,actor)
        else if(!questions(item,topic).length)item.state='待确认范围'
      }
      save(item)
      return snapshot(data,item,render)
    }
    const j=pending(item).find(x=>x.job===p.job&&x.client===client)
    if(!j){
      const previous=[...Object.values(item.reviews),...Object.values(item.qa)].find(r=>r.job===p.job&&r.client===client)
      if(p.op==='work'&&previous&&previous.reference===p.reference)return {status:'replayed',job:previous.job}
      throw Error('no_matching_job')
    }
    const plan=item.plans.find(x=>x.module===j.module)
    const current=impact(data,topic,item.answers).find(x=>x.module===j.module)
    requireThat(current?.signature===plan.signature&&data.team.members[data.team.testOwner]?.client===item.tester.client,'project_changed')
    const reference=digest([j.job,client,plan.signature])
    if(p.op==='read')return {reference,job:j,answers:item.answers,api:plan.api,
      code:sourceFor(plan.checks),schema:plan.member.role==='back'?read('service/schema.sql'):undefined,
      review:j.kind==='verify'?item.reviews[j.module]:undefined}
    requireThat(p.reference===reference,'evidence_required')
    const tests=plan.checks.map(run)
    const receipt={version:item.version,client,job:j.job,reference,tests}
    const dest=j.kind==='verify'?item.qa:item.reviews
    dest[j.module]=receipt
    record(item,actor,plan.label+(j.kind==='verify'?'复验':'核实')+' '+tests.filter(t=>t.pass).length+'/'+tests.length+' 项符合')
    refresh(item)
    save(item)
    return {status:'applied',job:j.job,tests}
  }
}
