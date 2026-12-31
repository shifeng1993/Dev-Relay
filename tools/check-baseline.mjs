// Real Hub over loopback. Generated inputs only. No company project or external services.
import {trial} from './local-trial.mjs'
import {scanServices} from './service-scan.mjs'
import {writeFileSync,mkdirSync} from 'node:fs'
import {execFileSync,spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const ui={'query.ts':"export function search(){ return axios.get('/edge/items') }"}
const gw={'application.yml':'spring:\n  application:\n    name: proxy\n  cloud:\n    gateway:\n      routes:\n        - id: items\n          uri: lb://catalog\n          predicates:\n            - Path=/edge/**\n          filters:\n            - StripPrefix=1'}
const back={'application.properties':'spring.application.name=catalog',
 'Item.java':'@RestController @RequestMapping("/items") public class Item { @GetMapping public Result list(@RequestParam(required=false) String category) { return service.query(); } }',
 'openapi.json':JSON.stringify({openapi:'3.0',paths:{'/items':{get:{responses:{200:{content:{'application/json':{schema:{type:'object',required:['count'],properties:{count:{type:'integer',example:'private value'}}}}}}}}}}})}
const go={'item.go':'type ListReq struct { g.Meta `path:"/items" method:"get"` }'}
assert.equal(scanServices(go).provides[0].method,'GET')
assert.equal(scanServices({'Calls.java':'@FeignClient(name="catalog") interface S { @GetMapping("/items") Result list(); }'}).calls[0].target,'catalog')
assert.deepEqual(scanServices(gw).routes,[{prefix:'/edge',target:'catalog',strip:1}])
assert.deepEqual(scanServices(back).provides,[{method:'GET',path:'/items',request:{category:'string?'},response:{count:'integer'}}])
const requirement={product:'运维',title:'概览页面新增分类筛选',goal:'前端页面支持分类选择，后端接口按分类查询',boundary:'前端与后端调整 GET /edge/items，经过入口网关',acceptance:'分类筛选后只返回匹配记录'}
await trial(async({call,home,base,mcp,keys,cli,repos,restart})=>{
 const {control,admins}=await import('../pilot/live/control.mjs')
 const {accounts}=await import('../pilot/live/accounts.mjs')
 const {root}=await import('../pilot/live/common.mjs')
 const {automatic}=await import('../pilot/live/planner.mjs')
 const {components,connections}=await import('../pilot/live/baseline.mjs')
 const chain=[
  ['web',ui],['gateway',gw],['catalog',{...back,'Remote.java':'@FeignClient(name="records") interface S { @GetMapping("/records") Result list(); }'}],
  ['records',{'record.go':'type Req struct { g.Meta \`path:"/records" method:"get"\` }'}]
 ].map(([key,files])=>({key,repository:'git.example/demo/'+key,alias:key==='records'?'记录服务':key,facts:scanServices(files)}))
 assert.deepEqual(connections(chain).links.map(e=>[e.from,e.to]),[['web','catalog'],['catalog','records']])
 const downstream=automatic({...requirement,title:'调整记录服务',goal:'只改后端',boundary:'修改记录服务 GET /records',acceptance:'返回字段增加'},chain,[])
 assert.deepEqual(downstream.targets?.map(t=>t.route),['records'],JSON.stringify(downstream))
 assert.deepEqual(downstream.verifyOnly.sort(),['catalog','gateway','web'])
 const ambiguous=connections([...chain,{...chain[3],key:'other'}])
 assert.equal(ambiguous.unresolved[0].reason,'ambiguous')
 console.log('PASS · 页面、网关、Java 到 Go 的跨服务追踪，调用方只联调，歧义不猜测')
 const {transact,hash}=await import('../pilot/live/core.mjs')
 const scope={projectNo:'ALERT',projectVersion:'R1'}
 admins('001')
 const admin=(op,input={},id='001')=>accounts(root,db=>control(db,{employeeNo:id,projects:[{projectNo:'ALERT',roles:['front'],versions:['R1','R2']}]},{...scope,op,...input}))
 const sources=[
  {repository:repos.front,alias:'业务前端',files:ui},
  {repository:repos.back,alias:'目录服务',files:back},
  {repository:'git.example/demo/gw',alias:'入口网关',files:gw,products:['运维']},
  {repository:'git.example/demo/other',alias:'工单服务',files:go,products:['工单']}]
 const map=sources.map(({files,...r})=>({...r,branch:'main',projectVersion:'R1'}))
 const file=join(home,'routes.json')
 writeFileSync(file,JSON.stringify(map));cli('routes','ALERT',file)
 const cwd=join(home,'work')
 mkdirSync(cwd)
 const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim()
 git('init','-q','-b','main')
 git('remote','add','origin','https://'+repos.front+'.git')
 writeFileSync(join(cwd,'AGENTS.md'),'所有查询都要基于公共请求封装')
 writeFileSync(join(cwd,'query.ts'),ui['query.ts']);git('add','.')
 git('-c','user.name=Fixture','-c','user.email=dev@example.invalid','commit','-qm','test')
 const uiHead=git('rev-parse','HEAD')
 git('update-ref','refs/remotes/origin/main',uiHead)
 const child=spawn(process.execPath,[join(base,'tools/patrol-agent.mjs'),'stdio'],{cwd,env:{PATH:process.env.PATH,HOME:home,PATROL_MCP_KEY:keys.front,PATROL_MCP_URL:mcp},stdio:['pipe','pipe','inherit']})
 const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
 const send=async(name,args)=>{
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'patrol_'+name,arguments:args}})+'\n')
  const msg=JSON.parse((await lines.next()).value)
  assert(!msg.result?.isError,JSON.stringify(msg))
  return JSON.parse(msg.result.content[0].text)
 }
 try{
  const addr={asRole:'front',repository:repos.front,branch:'main'}
  const {contextId}=await send('next',addr)
  const answer=await send('sync',{...addr,contextId,before:'',commit:uiHead,baseRevision:'0',changedTopics:'[]'})
  assert.equal(answer.inventory.step,'indexed',JSON.stringify(answer))
  assert.equal(answer.inventory.knowledge,1)
  const local=await send('lookup',{contextId,query:'查询',file:'query.ts'})
  assert.match(local.localKnowledge.items[0].text,/公共请求封装/)
  await call('front','next');await call('back','next')
  const hub=await call('front','lookup',{query:'查询'})
  assert.equal(hub.repositoryKnowledge.files[0].file,'AGENTS.md')
  assert.doesNotMatch(JSON.stringify(hub),/公共请求封装/)
  assert.equal((await call('back','lookup',{query:'查询'})).repositoryKnowledge,undefined)
 }finally{child.stdin.end()}
 const update=async(i,version,files=sources[i].files)=>{
  const hints={repository:map[i].repository,branch:'main'}
  const {capture}=await call('back','next',hints)
  const before=capture.sources.find(t=>t.repository===hints.repository).head
  const commit=version.repeat(40)
  await call('back','sync',{...hints,before,commit,baseRevision:String(capture.baseRevision),changedTopics:'[]'})
  const pending=async()=> (await call('back','next',hints)).capture.sources.find(t=>t.repository===hints.repository).inventoryPending
  assert.equal(await pending(),true)
  const indexed=await call('back','inventory',{...hints,commit,metadata:JSON.stringify(scanServices(files))})
  assert(!await pending())
  return indexed
 }
 for(let i=1;i<4;i++)await update(i,String(i))
 await assert.rejects(call('back','inventory',{branch:'main',repository:repos.front,commit:uiHead,metadata:'{}'}),/unmapped_source/)
 const view=async()=> (await call('product','baseline')).products
 const first=await view()
 assert.equal(first.length,2)
 assert(!JSON.stringify(first).includes('private value'))
 const ops=first.find(b=>b.product==='运维')
 assert.equal(ops.links.length,1)
 const edge=ops.links[0]
 assert(edge.via&&edge.contract.path==='/items')
 assert.throws(()=>admin('baseline',{product:ops.product,stamp:ops.stamp},'002'),/no_access/)
 for(const b of first)admin('baseline',{product:b.product,stamp:b.stamp})
 await update(1,'b',{...back,'Item.java':back['Item.java'].replace('String category','Long category')})
 await restart()
 const second=await view()
 for(const b of second){
  assert.equal(b.rows.filter(r=>r.status==='reuse').length,2)
  const changed=b.rows.filter(r=>r.status==='update')
  assert.equal(changed.length,1)
  assert.equal(changed[0].changes[0].change,'changed')
 }
 assert.throws(()=>admin('baseline',{product:'运维',stamp:ops.stamp}),/stale_baseline/)
 admin('baseline',{product:'运维',stamp:second.find(b=>b.product==='运维').stamp})
 const after=await view()
 assert(after.find(b=>b.product==='运维').rows.every(r=>r.status==='reuse'))
 assert(after.find(b=>b.product==='工单').rows.some(r=>r.previous==='1'.repeat(40)&&r.latest==='b'.repeat(40)))
 console.log('PASS · 自动采集、MCP 权限、共享组件按产品独立记录、契约差异、重启与过期保护')
 const id='REQ-1'
 const doc=await call('product','next')
 await call('product','approve',{id,stamp:doc.document.sections.find(t=>t.id===id).stamp})
 const {plans}=await call('product','delivery')
 const {proposal,stamp}=plans.find(t=>t.id===id)
 assert.deepEqual(proposal.verifyOnly,[edge.via],JSON.stringify(proposal))
 assert.equal(proposal.targets.length,2)
 assert.deepEqual(proposal.targets.find(t=>t.role==='front').uses,[edge.to])
 const all=accounts(root,db=>transact(join(root,'projects',hash(scope)),scope,(_,s)=>components(db,s)))
 const front=automatic({...requirement,goal:'只改前端',boundary:'只改前端文案 GET /edge/items'},all,[])
 assert.deepEqual(front.targets.map(t=>t.route),[edge.from])
 const reuse=automatic({...requirement,goal:'页面支持分类选择',boundary:'前端新增筛选，复用目录服务现有接口'},all,[])
 assert.deepEqual(reuse.targets?.map(t=>t.route),[edge.from],JSON.stringify(reuse))
 assert(reuse.verifyOnly?.includes(edge.to),JSON.stringify(reuse))
 assert(automatic({...requirement,product:'未知'},all,[]).issues)
 const same=await call('product','plan',{id,stamp,productName:'运维',spec:'auto',apply:'preview'})
 assert.equal(same.review,proposal.review)
 await assert.rejects(call('product','plan',{id,stamp,productName:'工单',spec:'auto',apply:'preview'}),/invalid_plan/)
 const plan=await call('product','plan',{id,stamp,spec:'auto',apply:proposal.review})
 assert.equal(plan.step,'scheduled')
 assert(!(await call('product','delivery')).plans[0].jobs.some(t=>t.route===edge.via))
 admin('create',{existing:true,projectVersion:'R2',inherit:'R1',title:'下一版'})
 const copy=admin('read',{projectVersion:'R2'})
 assert.equal(copy.baselines.length,2)
 assert(copy.baselines.find(b=>b.product==='工单').rows.some(r=>r.previous==='1'.repeat(40)))
 console.log('PASS · 网关仅联调、同路径跨产品隔离、仅前端不派后端、版本继承')
},{requirement})
