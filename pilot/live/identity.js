// Directory portal and one-project tickets have separate authority.
let activityDoc,selectedCanvas
function selectedScope(){
  return {projectNo:selection.project.projectNo,projectVersion:selection.version.id}
}
const directoryOn=document.documentElement.dataset.directory==='true'
const device=ticket.match(/^signin=([a-f0-9]{64})$/)?.[1]
if(device)ticket=''
const portal=directoryOn&&!ticket&&location.pathname!=='/status'
const panel=field('portal')
let account,selection,epoch=0
async function api(name,data={}){
  const res=await fetch('/identity/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(14000)})
  const result=await res.json()
  if(!res.ok)throw Error(result.error)
  return result
}
function clearScope(){
  canvasRoute=null
  epoch++
  selectedCanvas=activityDoc=null
  clearTimeout(expiry);viewer='';ticket=''
  reset()
  focusPoint=null
  field('notice').textContent=''
  studioBar.querySelectorAll('.tenant,.status-account').forEach(t=>t.remove())
}
function idle(){
  const flow=currentFlow(),layer=flow?.navigation?.()
  if(layer?.busy){window.PatrolUI.notify('请先结束录制或等待操作完成。','info');return false}
  if(layer&&layer.mode!=='walk')return !layer.dirty||flow.confirmDiscard()
  return ![...field('project').querySelectorAll('.journey')].some(t=>t.hasUnsaved?.())||window.PatrolUI.confirmExit()
}
async function logout(){
  if(!(await idle()))return
  try{await api('logout')}catch(e){if(e.message!=='login_required'){field('notice').textContent='退出失败，请重试。';return}}
  loginPage()
}
function loginPage(msg=''){
  try{sessionStorage.removeItem('patrol-recent')}catch{}
  clearScope();account=null;selection=null;document.title='巡检台 · 工号登录'
  document.body.classList.add('gate')
  view='login';routeNote=msg
  history.replaceState(null,'','/')
  paintPortal()
}
async function saveModel(payload){
  const key=viewer
  const response=await fetch('/view/personal',{method:'POST',credentials:'omit',cache:'no-store',
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)})
  if(!response.ok||key!==viewer)throw Error('model_failed')
  const result=await response.json()
  if(key!==viewer)return
  personalInfo=result
  await project()
}
// A project has its own home. The selected drawing is independent of navigation.
let view='projects',routeNote='',focusPoint=null
const allowedViews=['overview','requirements','designs',...readerViews,'technical','collab','knowledge','members','settings','canvas']
let canvasRoute=null
const modes=['walk','studio','visual','links']
const currentFlow=()=>field('project').querySelector('.flow-card:not([hidden]) > .journey')
function routeInfo(){
  return {patrol:account?.recentScope,page:view,...(selection?selectedScope():{}),...(view==='canvas'?{drawing:selectedCanvas,mode:canvasRoute?.mode??'walk',board:canvasRoute?.page}:{})}
}
function pathFor(r){
  if(!r.projectNo||r.page==='projects')return '/projects'
  const base='/projects/'+r.projectNo+'/'+r.projectVersion+'/'
  return base+(r.page==='canvas'?'requirements/'+r.drawing+'/'+r.mode+(r.board?'/'+r.board:''):r.page)
}
function pathEntry(){
  const [,prefix,projectNo,projectVersion,page,drawing,mode,board]=location.pathname.split('/')
  if(prefix!=='projects'||!projectNo||!projectVersion)return null
  if(drawing&&(page!=='requirements'||!modes.includes(mode)))return null
  return {projectNo,projectVersion,page:drawing?'canvas':page,drawing,mode,board}
}
function track(replace=false,chapter){
  if(!portal||!account)return
  const next=routeInfo(),path=pathFor(next)
  const prev=history.state
  if(location.pathname===path&&prev?.patrol===account.recentScope&&prev?.page===view)return
  if(prev?.patrol===account.recentScope)next.from=replace?prev.from:location.pathname
  const anchor=readerViews.includes(view)&&chapter&&/^[a-zA-Z0-9_.-]+$/.test(chapter)
    ? '#req-'+chapter : readerViews.includes(view)&&location.pathname===path?readerAnchor():''
  history[replace?'replaceState':'pushState'](next,'',path+anchor)
}
function readLayer(flow){
  const layer=flow?.navigation?.()
  return {mode:layer?.mode??'walk',page:layer?.page??flow?.pageId?.()}
}
function restoreLayer(){
  const flow=currentFlow()
  if(!flow?.navigate)return
  if(canvasRoute&&!flow.navigate(canvasRoute)){
    const state=flow.navigation()
    if(!state.dirty&&!state.busy)window.PatrolUI.notify('画板或编辑权限已变化，已打开可用视图。','info')
  }
  canvasRoute=readLayer(flow)
  paintPortal()
}
function onLayerChange(e){
  if(view!=='canvas'||currentFlow()!==e.target||!modes.includes(e.detail?.mode))return
  const previous=canvasRoute
  canvasRoute=readLayer(e.target)
  const sameMode=previous?.mode===canvasRoute.mode
  paintPortal()
  // Returning via an editor's close button must not push another copy of its parent.
  if(e.detail.replace&&!sameMode&&history.state?.from===pathFor(routeInfo())){
    history.back()
    return
  }
  track(e.detail.replace||sameMode&&canvasRoute.mode!=='walk')
}
function paintPortal(){
  if(!portal)return
  document.body.dataset.view=view
  const data={view,account,selection,doc:activityDoc,canvas:selectedCanvas,layer:canvasRoute,note:routeNote,
    personal:personalInfo,online:field('state').textContent?field('state').textContent==='Hub 在线':null,version:field('version').textContent}
  window.PatrolUI.render(panel,data,portalActions)
}
async function go(page,drawing,replace=false,point=null,layer=null){
  if(!account||!selection||!allowedViews.includes(page))return
  if(view==='canvas'&&(page!=='canvas'||selectedCanvas!==drawing)&&!(await idle())){track();return}
  if(view==='canvas'&&page==='canvas'&&selectedCanvas===drawing&&layer&&currentFlow()?.navigate){
    const node=currentFlow(),state=node.navigation()
    if(!node.navigate(layer)){
      if(state.busy){track();return}
      if(state.dirty){
        const discard=await (state.mode==='walk'?window.PatrolUI.confirmExit():node.confirmDiscard())
        if(!discard||currentFlow()!==node||!node.navigate(layer,{discard:true})){track();return}
      }else window.PatrolUI.notify('该画板已不存在或当前无编辑权限。','info')
    }
    canvasRoute=readLayer(node)
    paintPortal();track(replace);return
  }
  canvasRoute=page==='canvas'?layer:null
  const old=selectedCanvas
  const previous=view
  view=page;routeNote='';focusPoint=point
  if(page==='canvas')selectedCanvas=drawing
  if(previous==='canvas'&&(view!=='canvas'||old!==selectedCanvas)){
    clearCanvas()
    // Local comments may already be committed while the list still has its pre-edit deletion stamp.
    if(shownRevision!==localRevision){
      lastSnapshot='';activityDoc=null
      paintPortal();track(replace);await project();return
    }
  }
  if(activityDoc){
    if(view==='canvas'){document.body.dataset.view=view;display(activityDoc)}
    else paintPortal()
  }else paintPortal()
  track(replace,drawing)
}
function clearCanvas(){
  const host=field('project')
  for(const node of host.querySelectorAll('.journey')){
    node.cancelSpeech()
  }
  host.replaceChildren()
  field('notice').textContent=''
}
async function choose(project,version,page='overview',drawing,replace=false,layer=null){
  if(!(await idle())){track();return}
  clearScope()
  const state=epoch
  canvasRoute=layer
  selection={project,version};view=page;selectedCanvas=drawing;routeNote=''
  paintPortal()
  try{
    const next=await api('open',{projectNo:project.projectNo,projectVersion:version.id})
    if(epoch!==state)return
    ticket=next.ticket
    await refresh()
    if(state===epoch&&viewer){
      account.recent=[project.projectNo,version.id]
      try{sessionStorage.setItem('patrol-recent',JSON.stringify([project.projectNo,version.id,account.recentScope]))}catch{}
      track(replace)
    }
  }catch(e){if(epoch===state)await home('项目授权已变化，请重新选择。')}
}
async function projects(replace=false){
  if(!(await idle())){track();return}
  clearScope();selection=null;view='projects';routeNote=''
  document.title='巡检台 · 我的项目'
  paintPortal();track(replace)
}
function restoreRoute(entry,replace=true){
  if(entry?.patrol!==account.recentScope)return false
  if(['activity','changes'].includes(entry.page))entry={...entry,page:'worklog'}
  if(entry.page==='documents')entry={...entry,page:'development'}
  if(entry.page==='projects'){projects(replace);return true}
  const p=account.projects.find(p=>p.projectNo===entry.projectNo)
  const v=p?.versions.find(v=>v.id===entry.projectVersion)
  if(!v||!allowedViews.includes(entry.page))return false
  const layer=entry.page==='canvas'?{mode:modes.includes(entry.mode)?entry.mode:'walk',page:entry.board}:null
  if(selection?.project===p&&selection.version===v)go(entry.page,entry.drawing,replace,null,layer)
  else choose(p,v,entry.page,entry.drawing,replace,layer)
  return true
}
async function home(note='',entry){
  clearScope();selection=null;view='projects';routeNote=note
  const state=epoch
  try{
    const next=await api('me')
    if(state!==epoch)return
    account=next
  }catch(e){if(state===epoch)loginPage(e.message==='login_required'?'':'无法连接 Hub。');return}
  document.body.classList.remove('gate');document.title='巡检台 · 我的项目'
  if(device){
    try{
      const {port,proof}=await api('local',{request:device})
      location.replace('http://127.0.0.1:'+port+'/return/'+device+'/'+proof)
      return
    }catch{routeNote='本次 Agent 登录已失效，请在本机重新登录。'}
  }
  for(const p of account.projects)p.versions.sort((a,b)=>b.id.localeCompare(a.id,'en',{numeric:true}))
  let recent
  try{recent=JSON.parse(sessionStorage.getItem('patrol-recent'))}catch{}
  if(recent?.[2]===account.recentScope)account.recent=recent.slice(0,2)
  if(!entry&&!note&&pathEntry())entry={...pathEntry(),patrol:account.recentScope}
  if(!note&&entry&&restoreRoute(entry))return
  paintPortal();track(true);refresh()
}
async function createDrawing(data){
  if(!selection||!(await idle()))return false
  const state=epoch
  const result=await api('canvas',{...selectedScope(),...data})
  if(state!==epoch)return false
  clearCanvas()
  selectedCanvas=result.id;view='canvas';canvasRoute=null;lastSnapshot='';activityDoc=null
  paintPortal()
  await refresh()
  if(epoch===state)track()
  if(epoch!==state)return false
  window.PatrolUI.notify(data.sample?'已打开示例画布':'已创建澄清画布')
  return true
}
const portalActions={
  go:(page,id,point)=>go(page,id,false,point),
  projects:()=>projects(),choose:(p,v)=>choose(p,v),logout,
  asrChanged:(configured)=>{account.asr=configured},
  api,workspaceApi:(op,values={})=>api('workspace',{op,...values}),
  preview:(host,row)=>{
    host.replaceChildren()
    if(row.prototype&&row.prototype.layout!=='flow')renderPrototype(host,row.id,row.prototype,{readonly:true})
    for(const v of row.visuals??[])draw(host,v)
  },
  reload:()=>home('',routeInfo()),saveModel,
  openVersion:scope=>home('',{...scope,patrol:account.recentScope,page:'overview'}),
  login:async(staff,password)=>{await api('login',{staff,password});await home()},
  create:createDrawing,
  restore:async(id,ticket)=>{
    if(!selection||view!=='requirements')throw Error('missing_section')
    const state=epoch
    try{
      await api('canvas',{...selectedScope(),op:'restore',id,ticket})
    }finally{
      if(state===epoch){lastSnapshot='';await refresh()}
    }
  },
  remove:async(id,stamp)=>{
    if(!selection||view!=='requirements')throw Error('stale_section')
    const state=epoch
    try{
      await api('canvas',{...selectedScope(),op:'delete',id,stamp})
    }finally{
      if(state===epoch){lastSnapshot='';await refresh()}
    }
    if(state===epoch)window.PatrolUI.notify('已删除需求和原型')
  },
  query:async(op)=>{
    const state=epoch
    const result=await api('workspace',{...selectedScope(),op,...(op==='read'&&view==='overview'?{includeRecentWork:true}:{})})
    if(epoch!==state)throw Error('stale')
    return result
  },
  retry:()=>refresh(),
  idle
}
// Resolve the requested surface before the status layout can paint.
if(portal)document.body.classList.add('portal')
else if(!ticket)document.title='巡检台 · Hub 运行状态'
document.querySelector('main').hidden=false
if(portal){
  // Only a throttled activity signal. No text, key codes or pointer locations.
  let lastScope,lastAction=0
  function activeHere(event){
    if(!event.isTrusted||!selection||!account||document.hidden)return
    const now=Date.now()
    if(selection===lastScope&&now-lastAction<8000)return
    lastScope=selection;lastAction=now
    api('workspace',{...selectedScope(),op:'presence'}).catch(()=>{})
  }
  for(const name of ['pointerdown','keydown','wheel','focus'])window.addEventListener(name,activeHere,{capture:true,passive:true})
  field('project').addEventListener('patrol:navigate',onLayerChange)
  window.addEventListener('popstate',e=>{
    if(!account)return
    if(document.querySelector('dialog[open]:not(.art):not(.ve-dialog),.ant-drawer-open,.ant-modal-wrap:not([style*="display: none"])')){track();return}
    if(!restoreRoute(e.state))projects(true)
  })
  home('',history.state)
}else refresh()
