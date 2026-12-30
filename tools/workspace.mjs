// Inspect tracked inputs only. Never source a project config or import its code here.
import {lstatSync,readFileSync} from 'node:fs'
import {join,posix,resolve} from 'node:path'
import {createHash} from 'node:crypto'
const fail=reason=>{throw Error(reason)}
const sha=data=>createHash('sha256').update(data).digest('hex')
const under=(dir,f)=>dir==='.'||f.startsWith(dir+'/')
const skip=/(^|\/)(?:\.git|node_modules|target|dist|coverage|\.cache|\.idea|\.vscode|\.gradle|\.env(?:\..*)?|\.npmrc|\.netrc|\.yarnrc.*|settings\.xml|credentials(?:\..*)?|id_rsa|id_ed25519)(\/|$)|\.(?:pem|pfx|p12|key|jks|keystore)$/i
const testPath=/(^|\/)(?:__tests__|tests?|fixtures?|mocks?|e2e|scripts?|vendor|generated|build|testdata|__mocks__)(\/|$)|(?:^|[./_-])(?:test|spec|config)\.|\.pb\.go$|_gen\.go$/i
function inventory(git){
 const root=resolve(git('rev-parse','--show-toplevel'))
 const paths=[]
 for(const entry of git('-C',root,'ls-files','--stage','-v','-z').split('\0')){
  if(!entry)continue
  const match=/^H (100644|100755) [a-f0-9]+ 0\t([^\0-\x1f\\:]+)$/.exec(entry)
  if(!match||match[2].split('/').some(p=>!p||p==='.'||p==='..'||/[. ]$/.test(p)))fail('unsupported_git_entry')
  if(!skip.test(match[2]))paths.push(match[2])
 }
 if(paths.length>60000)fail('dev_scope')
 return {root,paths}
}
function bytes(root,f,max){
 let path=root,stat
 for(const part of f.split('/')){
  path=join(path,part)
  stat=lstatSync(path)
  if(stat.isSymbolicLink())fail('code_path')
 }
 if(!stat.isFile()||stat.nlink!==1||stat.size>max)fail('code_path')
 return {data:readFileSync(path),mode:stat.mode&0o777}
}
function vue(pkg){
 const deps={...pkg.peerDependencies,...pkg.devDependencies,...pkg.dependencies}
 return /^(\D*3(?:[.xX\s]|$)|workspace:|catalog:)/.test(String(deps.vue??''))||
  (!deps.vue&&!!(deps['@vue/compiler-sfc']||deps['@vitejs/plugin-vue']||deps['@rsbuild/plugin-vue']))
}
export function discover(git){
 const {root,paths}=inventory(git)
 const targets=[]
 for(const f of paths){
  if(!/(^|\/)(package\.json|pom\.xml|go\.mod)$/.test(f)||/(^|\/)(vendor|testdata|fixtures?|__tests__)\//.test(f))continue
  const dir=posix.dirname(f)
  const add=(kind,options={})=>{
   const target={kind,dir,role:['vue3','react'].includes(kind)?'front':'back',...options}
   targets.push({...target,id:sha(JSON.stringify(target)).slice(0,12)})
  }
  const raw=bytes(root,f,2**21).data.toString('utf8').replace(/^\uFEFF/,'')
  if(f.endsWith('go.mod')){
   const go=raw.match(/^go\s+(\d+\.\d+(?:\.\d+)?)/m)?.[1]
   add('go',{...(go?{go}:{}),goFrame:/github\.com\/gogf\/gf\/v2\s/.test(raw)})
   continue
  }
  if(f.endsWith('pom.xml')){
   const xml=raw.replace(/<!--[\s\S]*?-->/g,'')
   const java=xml.match(/<(?:java\.version|maven\.compiler\.(?:release|source))>\s*(?:1\.)?(\d+)\s*</)?.[1]
   add('maven',{...(java?{java}:{}),aggregate:/<modules>/.test(xml)})
   continue
  }
  let pkg
  try{pkg=JSON.parse(raw)}catch{fail('invalid_package_json')}
  if(!pkg)continue
  const deps={...pkg.peerDependencies,...pkg.devDependencies,...pkg.dependencies}
  const frontend=[]
  if(vue(pkg))frontend.push('vue3')
  if(deps.react&&(!deps['react-native']||deps['react-dom']))frontend.push('react')
  if(!frontend.length)continue
  const scripts=pkg.scripts??{}
  const names=Object.keys(scripts).filter(k=>typeof scripts[k]==='string'&&scripts[k].trim())
  const builds=names.filter(k=>/^build(?::[a-zA-Z0-9_-]+)*$/.test(k))
  const test=['test:unit','test'].find(k=>names.includes(k)&&!/no test specified/i.test(scripts[k]))
  const manager=['pnpm','yarn','npm'].find(m=>String(pkg.packageManager).startsWith(m+'@'))??
    (paths.includes(posix.join(dir,'pnpm-lock.yaml'))||paths.includes('pnpm-lock.yaml')?'pnpm':
     paths.includes(posix.join(dir,'yarn.lock'))||paths.includes('yarn.lock')?'yarn':'npm')
  if(builds.length>64)fail('dev_scope')
  for(const build of builds.length?builds:[undefined]){
   // A selector hidden behind a Node script may otherwise build the wrong variant.
   const script=build&&scripts[build].match(/^node\s+(?:\.\/)?([a-zA-Z0-9_./-]+\.[mc]?js)(?:\s|$)/)?.[1]
   const entry=script&&posix.join(dir,script)
   const interactive=entry&&paths.includes(entry)&&/['"](?:@inquirer\/[^'"]+|inquirer|prompts|enquirer|readline(?:\/promises)?|node:readline(?:\/promises)?)['"]/.test(bytes(root,entry,2**21).data.toString('utf8'))
   for(const kind of frontend)add(kind,{manager,...(interactive?{interactive:true}:{}),...(test?{test}:{}),...(build?{build}:{}),
    tool:/\brsbuild\b/.test(scripts[build])?'rsbuild':/\bvite\b/.test(scripts[build])?'vite':
     /@rsbuild\/core/.test(raw)?'rsbuild':/"vite"/.test(raw)?'vite':'package',
    microFrontend:/qiankun/.test(raw)})
  }
 }
 if(targets.length>512)fail('dev_scope')
 // A root target must not grant edit permissions in nested applications.
 for(const t of targets){
  const exclude=[...new Set(targets.filter(n=>n.dir!==t.dir&&under(t.dir,n.dir)&&
   !(t.aggregate&&n.kind==='maven')).map(n=>n.dir))]
  if(exclude.length)t.exclude=exclude
 }
 const cwd=git('rev-parse','--show-prefix').replace(/\/$/,'')
 const here=targets.filter(t=>t.dir!=='.'&&(cwd===t.dir||under(t.dir,cwd))).sort((a,b)=>b.dir.length-a.dir.length)
 const candidates=here.length?here.filter(t=>t.dir===here[0].dir):targets
 const aggregator=candidates.find(t=>t.dir==='.'&&t.aggregate)
 const choice=candidates.length===1?candidates[0]:
  aggregator&&candidates.every(t=>t.kind==='maven')?aggregator:null
 return {status:!targets.length?'unrecognized':choice?'ready':'needs_choice',selected:choice?.id,targets}
}
export function selectTarget(git,id){
 const report=discover(git)
 if(!id&&report.status==='unrecognized')return
 const selected=report.targets.find(t=>t.id===(id||report.selected))
 if(!selected)fail(id?'unknown_target':'needs_choice')
 return selected
}
export function editable(target,f){
 if(!under(target.dir,f)||testPath.test(f)||/(?:Test|Tests|IT)\.java$/.test(f)||target.exclude?.some(dir=>under(dir,f))||f.length>=220||!/^[\p{L}\p{N}_./ -]+$/u.test(f)||
    f.split('/').some(p=>/^[. ]|[. ]$/.test(p)))return false
 if(target.role==='front')return (target.kind==='vue3'||!f.endsWith('.vue'))&& /(^|\/)src\/.*\.(?:vue|[cm]?[jt]sx?|css|scss)$/.test(f)
 if(target.kind==='maven')return /(^|\/)src\/main\/java\/.+\.java$/.test(f)
 return f.endsWith('.go')&&!/(?:^|\/)zz_generated/.test(f)
}
export function workspaceInputs(git,withData=false,include){
 const {root,paths}=inventory(git),meta=[],snapshot=Object.create(null)
 let size=0
 for(const file of paths){
  if(include&&!include(file))continue
  const {data,mode}=bytes(root,file,32*1024*1024)
  size+=data.length
  if(size>384*1024*1024)fail('dev_scope')
  meta.push({file,mode,hash:sha(data)})
  if(withData)snapshot[file]=data
 }
 return {meta,snapshot}
}
