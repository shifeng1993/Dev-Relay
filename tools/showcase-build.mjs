import {writeInput} from './workspace.mjs'
// Only build in an explicitly trusted checkout. Never run its build scripts or write to its source tree.
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,realpathSync,rmSync,readdirSync} from 'node:fs'
import {join,dirname,posix} from 'node:path'
import {tmpdir} from 'node:os'
import {environment,command} from './local-process.mjs'
import {dependencies} from './workspace-runner.mjs'
import {showcaseInputs} from './dev-work.mjs'
import {componentIndex} from './component-index.mjs'
import {localCSS} from './showcase-view.mjs'

// Serialized into the scratch directory to resolve the application's installed dependencies.
async function compile(tool,vue,out){
 const alias={'@':process.cwd()+'/src'}
 if(tool==='rsbuild'){
  const {createRsbuild}=await import('@rsbuild/core')
  const plugins=vue?[(await import('@rsbuild/plugin-vue')).pluginVue()]:[]
  const b=await createRsbuild({rsbuildConfig:{plugins,mode:'production',resolve:{alias},
   tools:vue?{}:{swc:{jsc:{parser:{syntax:'typescript',tsx:true},transform:{react:{runtime:'automatic'}}}}},
   source:{entry:{index:'./relay-entry.mjs'}},performance:{chunkSplit:{strategy:'all-in-one'}},
   output:{distPath:{root:out},filenameHash:false,sourceMap:false}}})
  await b.build()
 }else{
  const {build}=await import('vite')
  const plugins=vue?[(await import('@vitejs/plugin-vue')).default()]:[]
  await build({configFile:false,envFile:false,define:{'process.env.NODE_ENV':JSON.stringify('production')},plugins,resolve:{alias},esbuild:{jsx:'automatic'},
   build:{outDir:out,emptyOutDir:false,cssCodeSplit:false,lib:{entry:'relay-entry.mjs',name:'RelayDemo',cssFileName:'relay',formats:['iife']},
    rollupOptions:{output:{inlineDynamicImports:true}}}})
 }
}
// Runs only in the authorized offline HTML. Resolve the tag actually registered
// by each plugin; neither installation order nor a prefix decides ownership.
function resolveGlobals(app,plugins,tags,components){
 const matches=new Map()
 const normalize=name=>name.split('-').map(s=>s.charAt(0).toUpperCase()+s.slice(1)).join('')
 const original=app.component
 for(const [library,plugin] of plugins){
  const found=[]
  app.component=function(name,def){
   if(def&&typeof name==='string')found.push([name,def])
   return original.apply(this,arguments)
  }
  try{
   app.use(plugin)
   for(const [name,def] of found){
    const key=normalize(name)
    if(matches.has(key)&&matches.get(key)?.def!==def)matches.set(key,null)
    else if(!matches.has(key))matches.set(key,{library,def})
   }
  }catch{
   // A plugin requiring a host is not safe to assume present.
   for(const [name] of found)matches.set(normalize(name),null)
  }finally{app.component=original}
 }
 for(const [slot,name] of Object.entries(tags)){
  const match=matches.get(name)
  if(match)components[slot]=match.def
  document.getElementById('app').setAttribute('data-relay-'+slot,match?.library??'fallback')
 }
}
function entry(t,demo,used){
 const vue=t.kind==='vue3'
 const entries=Object.entries(used)
 const globals=entries.filter(([,c])=>c.global)
 const direct=entries.filter(([,c])=>!c.global)
 const tags=Object.fromEntries(globals.map(([slot,c])=>[slot,c.global]))
 const plugins=(globals[0]?.[1].plugins??[]).map((p,i)=>['plugin'+i,p])
 const providers=plugins.map(([id,p])=>'['+JSON.stringify(p.library)+','+id+']').join(',')
 const imports=[...direct,...plugins].map(([slot,file])=>{
  if(typeof file==='string')return 'import '+slot+' from '+JSON.stringify('./'+posix.relative(t.dir,file))
  const styles=(file.css??[]).map(path=>'import '+JSON.stringify(path)+'\n').join('')
  const css=file.library==='element-plus'?'import "element-plus/es/components/'+slot+'/style/css"\n':''
  return styles+css+'import { '+file.exported+' as '+slot+' } from '+JSON.stringify(file.library)
 }).join('\n')
 const prelude=imports+'\nimport {initial,view,standalone} from "./relay-view.mjs"\nconst components={'+direct.map(([slot])=>slot).join(',')+'}\nconst demo='+JSON.stringify(demo)+'\n'
 return prelude+(vue?`
import {h as element,createApp,ref} from 'vue'
const attrs=({className,...props})=>({...props,class:className})
const h=(name,props,...children)=>element(name,attrs(props),children)
const ui=standalone(h,(slot,text,props)=>components[slot]?element(components[slot],attrs(props),{default:()=>text}):h(slot==='tag'?'span':'button',props,text))
const app=createApp({setup(){
 const state=ref(initial(demo))
 return ()=>view(demo,state.value,v=>state.value=v,ui)
}})
;(${resolveGlobals.toString()})(app,[${providers}],${JSON.stringify(tags)},components)
if(components.input)ui.input=(label,value,on)=>element(components.input,{'aria-label':label,placeholder:label,
 ${used.input?.model==='modelValue'?"modelValue:value,'onUpdate:modelValue':on":"value,'onUpdate:value':on"}})
app.mount('#app')`:`
import {createElement as h,useState} from 'react'
import {createRoot} from 'react-dom/client'
const ui=standalone(h,(slot,text,props)=>h(components[slot]||(slot==='tag'?'span':'button'),props,text))
if(components.input)ui.input=(label,value,on)=>h(components.input,{'aria-label':label,placeholder:label,value,onChange:e=>on(e?.target?.value??String(e??""))})
function App(){
 const [s,set]=useState(()=>initial(demo))
 return view(demo,s,set,ui)
}
createRoot(document.getElementById('app')).render(h(App))`)
}
// At most three independent controls. Try the largest viable subset first.
function variants(controls){
 const entries=Object.entries(controls)
 const subsets=[[]]
 for(const pair of entries)subsets.push(...subsets.map(s=>[...s,pair]))
 return subsets.sort((a,b)=>b.length-a.length).map(s=>Object.fromEntries(s))
}
function bundle(out){
 const files=readdirSync(out,{recursive:true,withFileTypes:true})
 if(files.some(f=>f.isSymbolicLink()))return
 const all=files.filter(f=>f.isFile()).map(f=>join(f.parentPath,f.name))
 const js=all.filter(f=>f.endsWith('.js'))
 if(js.length!==1||all.some(f=>!/[.](js|css|html|txt)$/.test(f)))return
 const script=readFileSync(js[0])
 const css=[localCSS,...all.filter(f=>f.endsWith('.css')).map(f=>readFileSync(f,'utf8'))].join('\n')
 if(script.length+css.length>16*1024*1024)return
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src data:; style-src 'unsafe-inline' data:; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
<title>前端演示 · 模拟数据</title><link rel="stylesheet" href="data:text/css;base64,${Buffer.from(css).toString('base64')}">
<main id="app"></main><script src="data:text/javascript;base64,${script.toString('base64')}"></script></html>`
}
export async function buildShowcase(base,git,{title,screens,scenarios,stamp}){
 const {root,snapshot,target:t}=showcaseInputs(base,git)
 const demo={title,screens,scenarios}
 const keywords=screens.flatMap(p=>[p.title,...Object.values(p.kit?.widgets??{})])
 const {reusable,theme,evidence:examples}=componentIndex(snapshot,t,[title,...keywords].join(' '))
 demo.screens=screens.map(screen=>({...screen,kit:{...theme,...screen.kit}}))
 const home=realpathSync(mkdtempSync(join(tmpdir(),'relay-preview-')))
 try{
  const copy=join(home,'repo'),cwd=join(copy,t.dir),out=join(home,'out')
  for(const file of Object.keys(snapshot)){
   if(!/\.(?:[cm]?[jt]sx?|vue|css|less|sass|scss|svg|png|woff2?|json)$/.test(file)||/(?:config|rc)\.[cm]?[jt]s$/.test(file))continue
   const path=join(copy,file)
   mkdirSync(dirname(path),{recursive:true})
   writeInput(snapshot,file,path)
  }
  dependencies(root,copy,t)
  writeFileSync(join(cwd,'relay-view.mjs'),readFileSync(new URL('./showcase-view.mjs',import.meta.url)),{flag:'wx'})
  writeFileSync(join(cwd,'relay-builder.mjs'),'await ('+compile.toString()+')(...'+JSON.stringify([t.tool,t.kind==='vue3',out])+')',{flag:'wx'})
  const deadline=Date.now()+90000
  for(const used of variants(reusable)){
   if(Date.now()>=deadline&&Object.keys(used).length)continue
   rmSync(out,{recursive:true,force:true})
   const path=join(cwd,'relay-entry.mjs')
   writeFileSync(path,entry(t,demo,used),{flag:'wx'})
   const res=await command(process.execPath,['relay-builder.mjs'],cwd,environment(home),60000)
   rmSync(path)
   if(res.code!==0)continue
   const html=bundle(out)
   if(!html)continue
   showcaseInputs(base,git)
   const dir=join(base,'showcases')
   mkdirSync(dir,{recursive:true,mode:0o700})
   const file=join(mkdtempSync(join(dir,'preview-')),'index.html')
   writeFileSync(file,html,{mode:0o600,flag:'wx'})
   const evidence=Object.fromEntries(Object.keys(used).map(slot=>[slot,examples[slot]]))
   const pending=Object.fromEntries(Object.entries(used).filter(([,ref])=>ref.global))
   const linked=Object.fromEntries(Object.entries(used).filter(([,ref])=>!ref.global))
   return {mode:'mock',step:'built',file,stamp,framework:t.kind,used:linked,pending,evidence,
    fallback:Object.keys(reusable).filter(k=>!used[k]),guide:'打开本机 HTML 检查交互。pending 中的全局组件需读取 #app 的 data-relay-控件名 核对实际库名或 fallback。演示给产品后再记录 stamp，构建成功不代表通过联调。'}
  }
  throw Error('preview_build_failed')
 }finally{rmSync(home,{recursive:true,force:true})}
}
