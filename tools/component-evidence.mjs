// Collect bindings and shape only. No evaluation, module loading or prop values.
import babel from './vendor/parser/index.cjs'
import compiler from './vendor/parser/vue.cjs'

export const pascal=s=>s.split('-').map(p=>p.charAt(0).toUpperCase()+p.slice(1)).join('')
export function packageName(src){
 if(typeof src!=='string'||!/^(?:@[\w.-]+\/)?[a-zA-Z0-9][\w.-]*(?:\/[\w.-]+)*$/.test(src)||src.split('/').some(s=>/^\.{1,2}$/.test(s)))return
 return src.split('/').slice(0,src.startsWith('@')?2:1).join('/')
}
const id=n=>n?.name??n?.value
const keys=xs=>[...new Set(xs.filter(s=>typeof s==='string'&&/^[\w:@.-]{1,72}$/.test(s)))].slice(0,16)
function usage(tag,line,props,events,slots){
 return {tag,line,props:keys(props.filter(p=>!['class','className','style','key','ref'].includes(p))),events:keys(events),slots:keys(slots)}
}
function template(n,uses){
 if(n.type!==1)return
 if(/^[A-Z]|^[a-z]\w*-/.test(n.tag)){
  const props=[],events=[],slots=[]
  for(const p of n.props){
   const arg=p.arg?.isStatic?p.arg.content:undefined
   if(p.type===6)props.push(p.name)
   else if(p.name==='bind')props.push(arg)
   else if(p.name==='on'&&arg)events.push('@'+arg)
   else if(p.name==='slot')slots.push(arg||'default')
   else if(p.name==='model'&&(!p.arg||arg)){
    props.push(arg||'modelValue')
    events.push('update:'+(arg||'modelValue'))
   }
  }
  for(const child of n.children){
   const slot=child.props?.find(p=>p.type===7&&p.name==='slot')
   if(slot?.arg?.isStatic)slots.push(slot.arg.content)
   else if(!slot&&child.loc.source.trim())slots.push('default')
  }
  uses.push(usage(n.tag,n.loc.start.line,props,events,slots))
 }
 for(const child of n.children)template(child,uses)
}
function jsx(n,uses){
 const el=n.openingElement,name=el.name
 const tag=name.type==='JSXMemberExpression'?name.object.name+'.'+name.property.name:name.name
 if(!/^[A-Z]/.test(tag))return
 const props=[],events=[]
 for(const a of el.attributes){
  const k=a.name?.name
  if(k)(/^on[A-Z]/.test(k)?events:props).push(k)
 }
 uses.push(usage(tag,n.loc.start.line,props,events,n.children.length||props.includes('children')?['children']:[]))
}
function walk(root,visit){
 const stack=[root]
 while(stack.length){
  const n=stack.pop()
  visit(n)
  for(const v of Object.values(n)){
   if(Array.isArray(v)){for(const child of v)if(child?.type)stack.push(child)}
   else if(v?.type)stack.push(v)
  }
 }
}
function script(text,line,tsx,m){
 if(!/(?:import|export|\.component\s*\(|<[A-Z])/.test(text))return
 const tree=babel.parse(text,{sourceType:'unambiguous',startLine:line,errorRecovery:true,attachComment:false,
  plugins:['typescript','decorators-legacy',...(tsx?['jsx']:[])]})
 for(const n of tree.program.body){
  const src=n.source?.value
  if(n.type==='ImportDeclaration'&&n.importKind!=='type'){
   if(/\.css$/.test(src)&&packageName(src))m.css.push(src)
   for(const s of n.specifiers)if(s.importKind!=='type')m.imports.set(s.local.name,{src,
    exported:s.type==='ImportDefaultSpecifier'?'default':s.type==='ImportNamespaceSpecifier'?'*':id(s.imported)})
  }
  if(n.type==='ExportNamedDeclaration'&&n.exportKind!=='type')for(const s of n.specifiers){
   if(s.exportKind!=='type')m.exports.set(id(s.exported),src?{src,exported:id(s.local)}:{local:id(s.local)})
  }
  if(n.type==='ExportAllDeclaration'&&n.exportKind!=='type')m.stars.push(src)
 }
 const binding=n=>n?.type==='MemberExpression'&&m.imports.get(n.object.name)?.exported==='*'
  ?{src:m.imports.get(n.object.name).src,exported:id(n.property)}:m.imports.get(n?.name)
 walk(tree,n=>{
  if(n.type==='JSXElement')jsx(n,m.uses)
  if(n.type==='CallExpression'&&n.callee.type==='MemberExpression'){
   const method=id(n.callee.property),[key,val]=n.arguments
   if(method==='component'&&key?.type==='StringLiteral'&&binding(val))m.globals.push([pascal(key.value),binding(val)])
   if(method==='use'&&binding(key))m.plugins.push({ref:binding(key),end:n.end,line:n.loc.start.line,options:n.arguments.length>1})
  }
  if(n.type==='ObjectProperty'&&id(n.key)==='components'&&n.value.type==='ObjectExpression'){
   for(const p of n.value.properties)if(typeof id(p.key)==='string'&&binding(p.value))m.imports.set(pascal(id(p.key)),binding(p.value))
  }
  if(n.type==='TSInterfaceDeclaration'&&n.id.name==='GlobalComponents')for(const p of n.body.body){
   const type=p.typeAnnotation?.typeAnnotation,imp=(type?.objectType??type)?.exprName
   const exported=type?.indexType?.literal?.value??imp?.qualifier?.name
   if(typeof id(p.key)==='string'&&imp?.type==='TSImportType'&&exported)
    m.globals.push([pascal(id(p.key)),{src:imp.argument.value,exported}])
  }
 })
}
export function scanComponentFile(file,text){
 const m={imports:new Map(),exports:new Map(),stars:[],globals:[],plugins:[],css:[],uses:[]}
 try{
  if(file.endsWith('.vue')){
   const tree=compiler.parse(text,{parseMode:'sfc',comments:false,onError:()=>{}})
   for(const section of tree.children){
    if(section.tag==='template')template(section,m.uses)
    if(section.tag==='script'&&section.children[0]){
     const raw=section.children[0]
     script(raw.loc.source,raw.loc.start.line,true,m)
    }
   }
  }else script(text,1,!/\.[cm]?ts$/.test(file),m)
 }catch{m.incomplete=true}
 m.plugins.sort((a,b)=>a.end-b.end)
 m.uses.sort((a,b)=>a.line-b.line)
 return m
}

// Resolve re-exports within one application. A conflict stays unresolved.
export function bindings(modules,resolveFile){
 const globals=new Map(),plugins=new Set(),css=new Map(),registrations=[]
 function resolve(file,ref,seen=new Set()){
  if(!ref||typeof ref.src!=='string'||typeof ref.exported!=='string'||seen.size>=12)return
  const path=resolveFile(file,ref.src)
  if(!path)return packageName(ref.src)?ref:undefined
  if(seen.has(path))return
  seen.add(path)
  const mod=modules.get(path)
  const next=mod?.exports.get(ref.exported)
  if(next)return resolve(path,next.local?mod.imports.get(next.local):next,seen)
  if(ref.exported!=='default'&&mod?.stars.length===1&&resolveFile(path,mod.stars[0]))
   return resolve(path,{src:mod.stars[0],exported:ref.exported},seen)
  return {...ref,path}
 }
 for(const [file,m] of modules){
  for(const [name,ref] of m.globals){
   const resolved=resolve(file,ref),previous=globals.get(name)
   if(globals.has(name)&&(previous?.path!==resolved?.path||previous?.src!==resolved?.src||previous?.exported!==resolved?.exported))globals.set(name,null)
   else if(!globals.has(name))globals.set(name,resolved??null)
  }
  for(const {ref,line,options} of m.plugins){
   const resolved=resolve(file,ref)
   const lib=resolved&&!resolved.path&&packageName(resolved.src)
   if(!lib||/^(vue|vue-router|pinia|vuex|vue-i18n)$/.test(lib))continue
   plugins.add(lib)
   if(/(?:^|[/_.-])(?:ui|design|kit|components?|element|antd|vuetify|vant)(?:[/_.-]|$)/i.test(lib)&&registrations.length<12)
    registrations.push({file,line,library:resolved.src,exported:resolved.exported,options})
  }
  for(const src of m.css){
   const lib=packageName(src)
   if(!css.has(lib))css.set(lib,new Set())
   if(css.get(lib).size<4)css.get(lib).add(src)
  }
 }
 // A plugin may register many global tags. Require an independently observed
 // matching named export and never extrapolate from a shared prefix.
 const observed=new Map()
 if(plugins.size)for(const [file,m] of modules)for(const use of m.uses){
  const ref=resolve(file,m.imports.get(pascal(use.tag)))
  if(!ref||ref.path||!plugins.has(packageName(ref.src)))continue
  if(!/^[A-Z]\w*$/.test(ref.exported))continue
  const prev=observed.get(ref.exported)
  observed.set(ref.exported,prev===undefined||prev?.src===ref.src?ref:null)
 }
 return {globals,observed,registrations,plugins:[...plugins].slice(0,12),css,lookup(file,name){
  const [root,member]=name.split('.')
  const ref=modules.get(file).imports.get(root)
  if(!ref)return globals.get(name)
  if(member&&ref.exported!=='*')return
  return resolve(file,member?{...ref,exported:member}:ref)
 }}
}

export function patterns(examples){
 const groups=new Map()
 for(const {file,props,events,slots} of examples){
  const shape=[props,events,slots].map(a=>[...a].sort())
  const key=JSON.stringify(shape)
  if(!groups.has(key))groups.set(key,{props:shape[0],events:shape[1],slots:shape[2],pages:new Set()})
  groups.get(key).pages.add(file)
 }
 return [...groups.values()].map(({pages,...shape})=>({...shape,files:pages.size})).sort((a,b)=>b.files-a.files).slice(0,3)
}
