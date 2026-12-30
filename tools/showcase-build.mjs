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
   build:{outDir:out,emptyOutDir:false,cssCodeSplit:false,lib:{entry:'relay-entry.mjs',name:'RelayDemo',formats:['iife']},
    rollupOptions:{output:{inlineDynamicImports:true}}}})
 }
}
function entry(t,demo,used){
 const vue=t.kind==='vue3'
 const imports=Object.entries(used).map(([slot,file])=>{
  if(typeof file==='string')return 'import '+slot+' from '+JSON.stringify('./'+posix.relative(t.dir,file))
  const css=file.library==='element-plus'?'import "element-plus/es/components/'+slot+'/style/css"\n':''
  return css+'import { '+file.exported+' as '+slot+' } from '+JSON.stringify(file.library)
 }).join('\n')
 const prelude=imports+'\nimport {initial,view,standalone} from "./relay-view.mjs"\nconst components={'+Object.keys(used).join(',')+'}\nconst demo='+JSON.stringify(demo)+'\n'
 return prelude+(vue?`
import {h as element,createApp,ref} from 'vue'
const attrs=({className,...props})=>({...props,class:className})
const h=(name,props,...children)=>element(name,attrs(props),children)
const ui=standalone(h,(slot,text,props)=>components[slot]?element(components[slot],attrs(props),{default:()=>text}):h(slot==='tag'?'span':'button',props,text))
if(components.input)ui.input=(label,value,on)=>element(components.input,{'aria-label':label,placeholder:label,
 ${used.input?.library==='element-plus'?"modelValue:value,'onUpdate:modelValue':on":"value,'onUpdate:value':on"}})
createApp({setup(){
 const state=ref(initial(demo))
 return ()=>view(demo,state.value,v=>state.value=v,ui)
}}).mount('#app')`:`
import {createElement as h,useState} from 'react'
import {createRoot} from 'react-dom/client'
const ui=standalone(h,(slot,text,props)=>h(components[slot]||(slot==='tag'?'span':'button'),props,text))
if(components.input)ui.input=(label,value,on)=>h(components.input,{'aria-label':label,placeholder:label,value,onChange:e=>on(e.target.value)})
function App(){
 const [s,set]=useState(()=>initial(demo))
 return view(demo,s,set,ui)
}
createRoot(document.getElementById('app')).render(h(App))`)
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
 const {reusable,theme}=componentIndex(snapshot,t,[title,...keywords].join(' '))
 demo.screens=screens.map(screen=>({...screen,kit:{...theme,...screen.kit}}))
 const home=realpathSync(mkdtempSync(join(tmpdir(),'relay-preview-')))
 try{
  const copy=join(home,'repo'),cwd=join(copy,t.dir),out=join(home,'out')
  for(const [file,data] of Object.entries(snapshot)){
   if(!/\.(?:[cm]?[jt]sx?|vue|css|less|sass|scss|svg|png|woff2?|json)$/.test(file)||/(?:config|rc)\.[cm]?[jt]s$/.test(file))continue
   const path=join(copy,file)
   mkdirSync(dirname(path),{recursive:true})
   writeFileSync(path,data,{flag:'wx'})
  }
  dependencies(root,copy,t)
  writeFileSync(join(cwd,'relay-view.mjs'),readFileSync(new URL('./showcase-view.mjs',import.meta.url)),{flag:'wx'})
  writeFileSync(join(cwd,'relay-builder.mjs'),'await ('+compile.toString()+')(...'+JSON.stringify([t.tool,t.kind==='vue3',out])+')',{flag:'wx'})
  for(const used of Object.keys(reusable).length?[reusable,{}]:[{}]){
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
   return {mode:'mock',step:'built',file,stamp,framework:t.kind,used,
    fallback:Object.keys(reusable).filter(k=>!used[k]),guide:'在本机打开 HTML 检查交互。演示给产品后再记录 stamp，构建成功不代表通过联调。'}
  }
  throw Error('preview_build_failed')
 }finally{rmSync(home,{recursive:true,force:true})}
}
