// Optional --real runs three isolated, synthetic Git projects using installed toolchains.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,cpSync,realpathSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {discover,editable,selectTarget,workspaceInputs} from './workspace.mjs'
import {allowDev,startDev} from './dev-work.mjs'
import {runWorkspace,commands} from './workspace-runner.mjs'
const home=realpathSync(mkdtempSync(join(tmpdir(),'relay57-')))
const real=process.argv.includes('--real')
function repo(name,files){
 const root=join(home,name)
 mkdirSync(root)
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
 git('init','-q','-b','main')
 git('remote','add','origin','https://example.invalid/demo.git')
 const put=(f,content)=>{
  mkdirSync(dirname(join(root,f)),{recursive:true})
  writeFileSync(join(root,f),content)
  git('add','--',f)
 }
 for(const [f,v] of Object.entries(files))put(f,v)
 git('-c','user.name=Fixture','-c','user.email=dev@example.invalid','commit','-qm','fixture')
 const run=async()=>{
  const result=await runWorkspace(root,workspaceInputs(git,true),selectTarget(git))
  assert(!JSON.stringify(result).includes(root))
  console.log(name,result.step,result.reason||result.passed,result.stages)
  return result
 }
 return {root,git,put,run}
}
const pkg=scripts=>JSON.stringify({dependencies:{vue:'^3.5.0',qiankun:'2.0.0','@rsbuild/core':'1'},scripts})
try{
 const multi=repo('multi',{'ui/package.json':pkg({'build:pc':'tool','build:web':'tool',test:'tool'}),'api/go.mod':'module demo','data/pom.xml':'<project/>','.env':'ignored','key.pem':'ignored'})
 const report=discover(multi.git)
 assert.equal(report.status,'needs_choice')
 assert.equal(report.targets.length,4)
 assert.throws(()=>selectTarget(multi.git),/needs_choice/)
 const ui=report.targets.find(t=>t.build==='build:pc')
 assert(ui.microFrontend&&ui.tool==='rsbuild')
 assert.equal(commands(selectTarget(multi.git,ui.id))[1].command,'npm run build:pc')
 assert(!editable(ui,'ui/src/demo.spec.ts')&&!editable(ui,'other/src/x.vue')&&editable(ui,'ui/src/组件.vue'))
 assert(!workspaceInputs(multi.git).meta.some(m=>/pem|env/.test(m.file)))
 multi.put('ui/package.json',pkg({'build:pc':'tool','build:x && echo':'bad'}))
 assert.equal(discover(multi.git).targets.length,3)
 const variant=repo('variant',{'package.json':pkg({build:'node scripts/build.js'}),'scripts/build.js':'import prompts from "prompts"'})
 assert(selectTarget(variant.git).interactive)
 assert.throws(()=>allowDev(join(home,'choice'),variant.git),/interactive_build/)
 const selector=`const inquirer=require('inquirer')
 const channels=['pc','mobile']
 async function build(){
  const answer=await inquirer.prompt([
   {type:'list',name:'platform',choices:channels},
   {type:'list',name:'business',choices:[{name:'Product A',value:'a'},'b','c']}
  ])
  if(answer.platform!=='pc'||answer.business!=='b') throw Error('wrong build')
 }
 build()`
 const matrix=repo('matrix',{'package.json':pkg({build:'node scripts/build.cjs',test:'node --test unit.cjs'}),
  'scripts/build.cjs':selector,'unit.cjs':"require('node:test')('smoke',()=>{})"})
 const options=discover(matrix.git,{})
 assert.equal(options.status,'needs_choice')
 assert.equal(options.targets.length,6)
 const chosen=discover(matrix.git,{BUILD_PLATFORM:'pc',BUSINESS:'b'})
 const selected=selectTarget(matrix.git,chosen.selected)
 assert.deepEqual(selected.variant,{platform:'pc',business:'b'})
 assert.equal(discover(matrix.git,{BUILD_PLATFORM:'tv',BUSINESS:'b'}).status,'needs_choice')
 if(process.env.RELAY_INQUIRER_MODULES){
  cpSync(process.env.RELAY_INQUIRER_MODULES,join(matrix.root,'node_modules'),{recursive:true})
 }else{
 mkdirSync(join(matrix.root,'node_modules/inquirer'),{recursive:true})
 writeFileSync(join(matrix.root,'node_modules/inquirer/index.js'),"exports.prompt=async (questions,answers)=>{if(!answers)throw Error('interactive');return answers}")
 }
 const result=await runWorkspace(matrix.root,workspaceInputs(matrix.git,true),selected)
 assert.equal(result.step,'passed',JSON.stringify(result))
 assert.equal(matrix.git('status','--porcelain','-uno'),'')
 matrix.put('scripts/build.cjs',selector.replace("choices:channels","choices:load()"))
 assert(selectTarget(matrix.git).interactive)
 const named=repo('named',{'package.json':JSON.stringify({dependencies:{react:'19'},scripts:{'build:pc:a':'vite build','build:pc:b':'vite build'}})})
 assert.equal(selectTarget(named.git,discover(named.git,{PLATFORM:'pc',PRODUCT:'a'}).selected).build,'build:pc:a')
 console.log('PASS · Vue 交互构建六种组合、React 命名脚本、隔离预选、动态选项阻塞')
 const nested=repo('nested',{'go.mod':'module example','nested/go.mod':'module nested'})
 const outer=discover(nested.git).targets.find(t=>t.dir==='.')
 assert(!editable(outer,'nested/x.go'))
 const sub=(...args)=>nested.git('-C','nested',...args)
 assert.equal(selectTarget(sub).dir,'nested')
 console.log('PASS · 跨栈多目标、构建选择、敏感文件排除、可改路径')
 const go=repo('Go',{'go.mod':'module demo\n\ngo 1.20\n','calc.go':'package demo\nfunc Count() int { return 1 }\n',
  'calc_test.go':'package demo\nimport "testing"\nfunc TestCount(t *testing.T){if Count()!=1{t.Fail()}}\n'})
 assert.equal(selectTarget(go.git).kind,'go')
 const base=join(home,'guard')
 allowDev(base,go.git)
 assert.throws(()=>startDev(base,go.git,{},'front'),/wrong_target_role/)
 writeFileSync(join(base,'identity'),'fixture')
 assert.equal(startDev(base,go.git,{},'back').plan.scope.target.kind,'go')
 writeFileSync(join(go.root,'calc.go'),'package demo')
 assert.throws(()=>startDev(base,go.git,{},'back'),/dev_scope_changed/)
 go.git('restore','calc.go')
 assert(!editable(selectTarget(go.git),'calc_test.go'))
 const plugins=[['resources','3.3.1'],['compiler','3.14.1'],['surefire','3.5.6'],['jar','3.4.2']].map(([n,v])=>'<plugin><groupId>org.apache.maven.plugins</groupId><artifactId>maven-'+n+'-plugin</artifactId><version>'+v+'</version></plugin>').join('')
 const java=repo('Java Maven',{'pom.xml':'<project><modelVersion>4.0.0</modelVersion><groupId>demo</groupId><artifactId>calc</artifactId><version>1</version><properties><maven.compiler.release>17</maven.compiler.release></properties><dependencies><dependency><groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId><version>5.12.2</version><scope>test</scope></dependency></dependencies><build><plugins>'+plugins+'</plugins></build></project>',
 'src/main/java/Count.java':'public class Count {static int get(){return 1;}}',
 'src/test/java/CountTest.java':'class CountTest {@org.junit.jupiter.api.Test void ok(){org.junit.jupiter.api.Assertions.assertEquals(1,Count.get());}}'})
 assert.equal(selectTarget(java.git).java,'17')
 assert(!editable(selectTarget(java.git),'src/test/java/CountTest.java'))
 const vite=JSON.stringify({dependencies:{vue:'^3.5.0'},devDependencies:{vite:'6','@vitejs/plugin-vue':'5'},scripts:{build:'vite build',test:'node --test'}})
 const vue=repo('Vue3',{'package.json':vite,'index.html':'<script type="module" src="/src/main.js"></script>',
 'vite.config.mjs':'import vue from "@vitejs/plugin-vue";export default {plugins:[vue()]}',
 'src/main.js':'import App from "./App.vue";import {createApp} from "vue"; createApp(App).mount("#app")',
 'src/App.vue':'<template><p>Hi</p></template>',
 'src/count.mjs':'export const count=1',
 'test/count.test.mjs':'import {count} from "../src/count.mjs";import test from "node:test";test("count",()=>{if(count!==1||process.env.PATROL_MCP_KEY) throw Error("bad count")})'})
 assert.equal(selectTarget(vue.git).role,'front')
 assert.equal(selectTarget(vue.git).tool,'vite')
 assert.equal((await vue.run()).reason,'dependencies_missing')
 if(real){
  cpSync(realpathSync(process.env.RELAY_VUE_MODULES),join(vue.root,"node_modules"),{recursive:true,verbatimSymlinks:true})
  for(const [project,file,broken] of [
   [vue,'src/count.mjs','export const count=2'],
   [java,'src/main/java/Count.java','public class Count {static int get(){return 2;}}'],
   [go,'calc.go','package demo\nfunc Count() int {return 2}\n']]){
   assert.equal((await project.run()).step,'passed')
   project.put(file,broken)
   assert.equal((await project.run()).step,'failed')
  }
  vue.put('src/count.mjs','export const count=1')
  vue.put('rsbuild.config.mjs','import {pluginVue} from "@rsbuild/plugin-vue";export default {plugins:[pluginVue()],source:{entry:{index:"./src/main.js"}}}')
  vue.put('package.json',pkg({build:'rsbuild build',test:'node --test'}))
  assert.equal(selectTarget(vue.git).tool,'rsbuild')
  const rs=await vue.run()
  assert.equal(rs.step,'passed')
  console.log('PASS · Vue3 + Rsbuild')
  vue.put('package.json',pkg({build:'vite build'}))
  assert.equal((await vue.run()).reason,'no_tests')
  go.put('calc_test.go','package demo\n')
  assert.equal((await go.run()).reason,'no_tests')
 }
}finally{rmSync(home,{recursive:true,force:true})}
