import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync,existsSync} from 'node:fs'
import {deflateRawSync} from 'node:zlib'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {scanKnowledge} from './project-knowledge.mjs'
import {validateCatalog,templateShape} from './knowledge-files.mjs'
const root=mkdtempSync(join(tmpdir(),'relay-knowledge-'))
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
const write=(path,body)=>{
 mkdirSync(dirname(join(root,path)),{recursive:true})
 writeFileSync(join(root,path),body)
}
function wordFixture(){
 const name=Buffer.from('word/document.xml')
 const body=Buffer.from('<w:document><w:body>'+['接口契约','回退方案','研发自测'].map(t=>'<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>'+t+'</w:t></w:r></w:p>').join('')+'</w:body></w:document>')
 const payload=deflateRawSync(body)
 const local=Buffer.alloc(30),central=Buffer.alloc(46),end=Buffer.alloc(22)
 local.writeUInt32LE(0x04034b50);local.writeUInt16LE(8,8);local.writeUInt16LE(name.length,26)
 central.writeUInt32LE(0x02014b50);central.writeUInt16LE(8,10);central.writeUInt32LE(payload.length,20);central.writeUInt32LE(body.length,24);central.writeUInt16LE(name.length,28)
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,10);end.writeUInt32LE(30+name.length+payload.length,16)
 return Buffer.concat([local,name,payload,central,name,end])
}
try{
 git('init','-qb','main')
 write('AGENTS.md','# 基础约定\n每页 20 条\n')
 write('CLAUDE.md','每页 20 条')
 write('CODEBUDDY.md','统一通过请求封装调用')
 write('apps/orders/AGENTS.md','每页 50 条')
 write('apps/admin/AGENTS.md','其他项目不得出现')
 write('.cursor/rules/vue.mdc','---\nglobs: ["apps/**/*.vue"]\n---\n必须使用表格封装')
 write('.cursor/rules/java.mdc','---\nglobs: "**/*.java"\n---\n其他项目不得出现')
 write('.agents/skills/order-query/SKILL.md','---\nname: order-query\ndescription: 工单查询规范\n---\n仅使用已有服务\n```sh\ntouch marker\n```')
 write('.claude/skills/order-query/SKILL.md','---\nname: order-query\ndescription: 工单查询规范\n---\n仅使用已有服务\n```sh\ntouch marker\n```')
 write('.agents/skills/other/SKILL.md','---\nname: billing\ndescription: 财务报销\n---\n其他项目不得出现')
 write('docs/codewiki/order.md','# 工单查询\n按负责人过滤工单\n')
 write('docs/codewiki/unsafe.md','# 工单查询\napi_key=should-not-appear')
 write('docs/templates/后端技术设计模板.md','# 团队模版\n## 接口设计\n## 存储设计\n## 自测方案\n')
 write('apps/orders/View.vue','<script setup>const options={pageSize: 75}</script>')
 write('ignored/README.md','工单查询 不采集')
 if(process.platform!=='win32')symlinkSync(join(root,'ignored/README.md'),join(root,'ignored/AGENTS.md'))
 git('add','.')
 git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','test')
 const lookup=()=>scanKnowledge(git,{file:'apps/orders/View.vue',query:'工单查询'})
 const {context,catalog}=lookup()
 assert.equal(context.commit,git('rev-parse','HEAD'))
 assert(context.items.some(x=>x.file==='apps/orders/AGENTS.md'&&x.line===1))
 assert(context.items.some(x=>x.file.endsWith('vue.mdc')&&x.line===4))
 assert(context.items.some(x=>x.file.endsWith('order.md')&&x.line===2))
 assert.equal(context.items.filter(x=>x.kind==='skill').length,1)
 assert(context.conflicts.some(c=>c.key==='pageSize'))
 assert(context.conflicts.some(c=>c.current.file==='apps/orders/View.vue'&&c.current.value==='75'))
 assert.doesNotMatch(JSON.stringify(context),/其他项目|should-not|touch marker|不采集/)
 assert(!existsSync(join(root,'marker')))
 assert.doesNotMatch(JSON.stringify(catalog),/按负责人|请求封装|should-not|touch marker/)
 assert.deepEqual(validateCatalog(catalog),catalog)
 assert.deepEqual(templateShape(catalog).sections,['interfaces','storage','tests'])
 assert.throws(()=>validateCatalog([{...catalog[0],file:'../AGENTS.md'}]),/invalid_inventory/)
 assert.throws(()=>validateCatalog([{...catalog[0],text:'arbitrary'}]),/invalid_inventory/)
 assert.throws(()=>scanKnowledge(git,{file:'../AGENTS.md'}))
 assert.equal(lookup().context.stats.parsed,0)
 write('docs/codewiki/order.md','工单查询变更后的说明')
 const edited=lookup().context
 assert.equal(edited.stats.parsed,1)
 assert.match(JSON.stringify(edited),/变更后的说明/)
 assert.doesNotMatch(JSON.stringify(edited),/按负责人/)
 rmSync(join(root,'docs/codewiki/order.md'))
 assert.doesNotMatch(JSON.stringify(lookup().context),/变更后的说明/)
 write('docs/templates/architecture-template.md','## 风险\n## 数据库')
 git('add','docs/templates')
 assert.equal(templateShape(lookup().catalog),undefined)
 write('docs/templates/设计模板.docx',wordFixture())
 write('docs/templates/接口模板.docx','not-a-document')
 git('add','docs/templates')
 assert.deepEqual(lookup().catalog.find(r=>r.file.endsWith('设计模板.docx'))?.sections,['interfaces','risk','tests'])
 for(let i=0;i<260;i++)write('codewiki/'+i+'.md','模块说明 '+i)
 git('add','codewiki')
 const large=lookup()
 assert.equal(large.catalog.length,256)
 assert(large.catalog.some(r=>r.file.endsWith('设计模板.docx')))
 assert.equal(large.context.stats.truncated,true)
 console.log('PASS · 分层规范、路径过滤、Skill 去重、案例检索、冲突、模板歧义、增量和删除')
}finally{rmSync(root,{recursive:true,force:true})}

const {trial}=await import('./local-trial.mjs')
await trial(async({call,repos,restart})=>{
 const hints={repository:repos.back,branch:'main'}
 const sync=async(before,commit)=>{
  const {capture}=await call('back','next')
  await call('back','sync',{...hints,commit,before,baseRevision:String(capture.baseRevision),changedTopics:'[]'})
 }
 const commit='b'.repeat(40),id='REQ-1'
 await sync('',commit)
 const manifest={names:[],calls:[],routes:[],provides:[],knowledge:[
  {kind:'template',file:'docs/design-template.md',line:1,digest:'e'.repeat(24),sections:['tests','interfaces','context']}
 ]}
 const inventory=metadata=>call('back','inventory',{...hints,commit,metadata:JSON.stringify(metadata)})
 await assert.rejects(inventory({...manifest,knowledge:[{...manifest.knowledge[0],text:'untrusted'}]}),/invalid_inventory/)
 await inventory(manifest)
 const doc=(await call('product','next')).document.sections.find(r=>r.id===id)
 await call('product','approve',{id,stamp:doc.stamp})
 const get=async()=> (await call('product','delivery')).plans[0]
 const {stamp,proposal}=await get()
 await call('product','plan',{id,stamp,spec:'auto',apply:proposal.review})
 const task=(await get()).jobs.find(j=>j.role==='back'&&j.status==='ready')
 const taken=await call('back','build_take',{...hints,id,key:task.key,requestId:'initial_work_123'})
 assert.equal(taken.repositoryKnowledge.commit,commit)
 assert.equal(taken.technical.templateSource.file,manifest.knowledge[0].file)
 assert(taken.technical.markdown.indexOf('## 研发自测')<taken.technical.markdown.indexOf('## 接口契约'))
 await sync(commit,'c'.repeat(40))
 assert.equal((await call('back','lookup',{query:'接口'})).repositoryKnowledge,undefined)
 await restart()
 assert.equal((await call('back','technical',{id})).documents[0].templateSource.commit,commit)
 console.log('PASS · 已推送目录、技术设计自动套用、版本失效和历史快照')
},{requirement:{boundary:'告警前端调用告警后端的接口，告警后端支持新增筛选条件。'}})
