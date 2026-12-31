import {buildOptions,selectVariant} from './build-matrix.mjs'
// Inspect tracked inputs only. Never source a project config or import its code here.
import {lstatSync,readFileSync,openSync,readSync,closeSync,writeFileSync,fstatSync} from 'node:fs'
import {join,posix,resolve} from 'node:path'
import {createHash} from 'node:crypto'
const fail=reason=>{throw Error(reason)}
const sha=data=>createHash('sha256').update(data).digest('hex')
const under=(dir,f)=>dir==='.'||f.startsWith(dir+'/')
const skip=/(^|\/)(?:\.git|node_modules|target|dist|coverage|\.cache|\.idea|\.vscode|\.gradle|\.env(?:\..*)?|\.npmrc|\.netrc|\.yarnrc.*|settings\.xml|credentials(?:\..*)?|id_rsa|id_ed25519)(\/|$)|\.(?:pem|pfx|p12|key|jks|keystore)$/i
const testPath=/(^|\/)(?:__tests__|tests?|fixtures?|mocks?|e2e|scripts?|vendor|generated|build|testdata|__mocks__)(\/|$)|(?:^|[./_-])(?:test|spec|config)\.|\.pb\.go$|_gen\.go$/i
function note(stats,reason){
 if(stats){
  const skipped=stats.skipped??={}
  skipped[reason]=(skipped[reason]??0)+1
 }
}
function inventory(git,stats){
 const root=resolve(git('rev-parse','--show-toplevel'))
 const paths=[],ids=new Map()
 for(const entry of git('-C',root,'ls-files','--stage','-v','-z').split('\0')){
  if(!entry)continue
  if(stats&&/^H (120000|160000) [a-f0-9]+ 0\t/.test(entry)){note(stats,'link');continue}
  const match=/^H (100644|100755) ([a-f0-9]+) 0\t([^\0-\x1f\\:]+)$/.exec(entry)
  if(!match||match[3].split('/').some(p=>!p||p==='.'||p==='..'||/[. ]$/.test(p)))fail('unsupported_git_entry')
  if(!skip.test(match[3])){paths.push(match[3]);ids.set(match[3],match[2])}
 }
 if(!stats&&paths.length>60000)fail('dev_scope')
 return {root,paths,ids}
}
function inspect(root,f){
 let path=root,stat
 for(const part of f.split('/')){
  path=join(path,part)
  stat=lstatSync(path,{bigint:true})
  if(stat.isSymbolicLink())return null
 }
 if(!stat.isFile()||stat.nlink!==1n)return null
 return {path,stat}
}
function bytes(root,f,max){
 const checked=inspect(root,f)
 if(!checked||checked.stat.size>max)fail('code_path')
 return {data:readFileSync(checked.path),mode:Number(checked.stat.mode)&0o777}
}
function vue(pkg){
 const deps={...pkg.peerDependencies,...pkg.devDependencies,...pkg.dependencies}
 return /^(\D*3(?:[.xX\s]|$)|workspace:|catalog:)/.test(String(deps.vue??''))||
  (!deps.vue&&!!(deps['@vue/compiler-sfc']||deps['@vitejs/plugin-vue']||deps['@rsbuild/plugin-vue']))
}
export function discover(git,env=process.env){
 const stats={}
 const {root,paths}=inventory(git,stats)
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
   const code=entry&&paths.includes(entry)?bytes(root,entry,2**21).data.toString('utf8'):''
   for(const option of buildOptions(build,entry,code))
    for(const kind of frontend)add(kind,{manager,...option,...(test?{test}:{}),...(build?{build}:{}),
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
 const matched=selectVariant(candidates,env)
 const choice=matched.length===1?matched[0]:
  aggregator&&candidates.every(t=>t.kind==='maven')?aggregator:null
 return {status:!targets.length?'unrecognized':choice?'ready':'needs_choice',selected:choice?.id,targets,...(stats.skipped?{skipped:stats.skipped}:{})}
}
export function selectTarget(git,id){
 const report=discover(git)
 if(!id&&report.status==='unrecognized')return
 const selected=report.targets.find(t=>t.id===(id||report.selected))
 if(!selected)fail(id?'unknown_target':'needs_choice')
 return selected
}
export function editable(target,f){
 if(f===target.selector?.entry||!under(target.dir,f)||testPath.test(f)||/(?:Test|Tests|IT)\.java$/.test(f)||target.exclude?.some(dir=>under(dir,f))||f.length>=220||!/^[\p{L}\p{N}_./ -]+$/u.test(f)||
    f.split('/').some(p=>/^[. ]|[. ]$/.test(p)))return false
 if(target.role==='front')return (target.kind==='vue3'||!f.endsWith('.vue'))&& /(^|\/)src\/.*\.(?:vue|[cm]?[jt]sx?|css|scss)$/.test(f)
 if(target.kind==='maven')return /(^|\/)src\/main\/java\/.+\.java$/.test(f)
 return f.endsWith('.go')&&!/(?:^|\/)zz_generated/.test(f)
}
// Read-only scans use a metadata pass, then load just one relevant file
// at a time. No skipped entry can enter a write grant through this path.
export function *indexFiles(git,stats,include,max,target){
 const {root,paths,ids}=inventory(git,stats)
 stats.tracked=paths.length
 for(const file of paths){
  if(target&&(!under(target.dir,file)||target.exclude?.some(d=>under(d,file)))){note(stats,'otherTarget');continue}
  if(!include(file)){
   note(stats,/\.(jar|zip|war|dll|exe|so|png|jpe?g|gif|webp|pdf|gz|tar|7z|woff2?|class|bin|wasm)$/i.test(file)?'binary':'irrelevant')
   continue
  }
  let item
  try{item=inspect(root,file)}catch(e){
   if(e.code!=='ENOENT')throw e
   note(stats,'missing');continue
  }
  if(!item){note(stats,'link');continue}
  const {stat}=item
  if(stat.size>max){note(stats,'tooLarge');continue}
  const key=sha([root,file,ids.get(file),stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join('\0'))
  yield {file,key,load:()=>bytes(root,file,max).data}
 }
}

// Exclude sibling applications while keeping shared root files and parent
// build descriptors. Never use cached hashes to seal or execute a workspace.
export function targetInputs(git,target,withData=false){
 const report=discover(git)
 const excluded=[...new Set(report.targets.filter(t=>t.dir!==target.dir&&
  !under(t.dir,target.dir)&&!(target.aggregate&&t.kind==='maven'&&under(target.dir,t.dir))
 ).map(t=>t.dir))]
 return workspaceInputs(git,withData,f=>!excluded.some(d=>under(d,f)))
}

export function workspaceInputs(git,withData=false,include){
 const {root,paths}=inventory(git)
 const snapshot=Object.create(null),meta=[],entries=new Map()
 let total=0
 for(const file of paths){
  if(include&&!include(file))continue
  const item=inspect(root,file)
  if(!item)fail('code_path')
  total+=Number(item.stat.size)
  if(total>4*1024**3)fail('dev_scope')
  const mode=Number(item.stat.mode)&0o777
  const hash=streamHash(item)
  meta.push({file,hash,mode})
  if(withData){
   // A mutation after the grant was checked must never enter the test copy.
   const load=dest=>{
    const current=inspect(root,file)
    if(!current||current.stat.size!==item.stat.size||(Number(current.stat.mode)&0o777)!==mode)fail('workspace_changed')
    if(dest!==undefined){
     if(streamHash(current,dest)!==hash)fail('workspace_changed')
     return
    }
    const {data}=bytes(root,file,32*1024*1024)
    if(sha(data)!==hash)fail('workspace_changed')
    return data
   }
   Object.defineProperty(snapshot,file,{enumerable:true,get:()=>load()})
   entries.set(file,load)
  }
 }
 if(withData)sealed.set(snapshot,entries)
 return {snapshot,meta}
}


// Only files in the sealed manifest may be copied to an isolated runner.
// Keep a bounded buffer even for large tracked jars or assets.
const sealed=new WeakMap()
function streamHash({path,stat},dest){
 const fd=openSync(path,'r')
 try{
  const current=fstatSync(fd,{bigint:true})
  if(current.ino!==stat.ino||current.dev!==stat.dev||current.nlink!==1n||!current.isFile())fail('code_path')
  const h=createHash('sha256')
  const chunk=Buffer.allocUnsafe(Math.min(512*1024,Number(stat.size)+1))
  let size=0
  for(;;){
   const count=readSync(fd,chunk,0,chunk.length,null)
   if(!count)break
   size+=count
   if(size>stat.size)fail('workspace_changed')
   const data=chunk.subarray(0,count)
   h.update(data)
   if(dest!==undefined)writeFileSync(dest,data)
  }
  if(BigInt(size)!==stat.size)fail('workspace_changed')
  return h.digest('hex')
 }finally{closeSync(fd)}
}
export function writeInput(snapshot,file,path,mode=0o600){
 const entries=sealed.get(snapshot)
 if(!entries)return writeFileSync(path,snapshot[file],{mode,flag:'wx'})
 const load=entries.get(file)
 if(!load)fail('code_path')
 const dest=openSync(path,'wx',mode)
 try{load(dest)}finally{closeSync(dest)}
}
