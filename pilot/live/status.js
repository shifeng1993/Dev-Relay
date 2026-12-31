let personalInfo
const field=id=>document.getElementById(id)
const studioBar=document.querySelector('header.studio-bar')
if(typeof patrolGlyph==='function')studioBar.querySelector('strong').prepend(patrolGlyph('logo'))
const widgets=window.PatrolUI
function showImpact(doc){
  let host=studioBar.querySelector('.status-impacts')
  if(!doc?.impacts?.length){host?.remove();return}
  host??=add(studioBar,'div','','status-impacts')
  widgets.changes(host,doc)
}
function updateBar(doc){
  if(!portal)showImpact(doc)
  personalInfo=doc?.personal
  studioBar.querySelector('.live-link')?.remove()
  if(!portal){
    studioBar.querySelector('.status-account')?.remove()
    studioBar.querySelector('.live-roles')?.remove()
    if(doc?.identity){
      widgets.identity(add(studioBar,'div','','status-account'),doc.identity)
    }
  }else if(doc?.identity&&selection){
    selection.project.roles=doc.identity.roles

  }
  field('area-title').textContent=doc?.connection?doc.title:doc?'需求与原型':'Hub'
  studioBar.querySelector('.studio-context').textContent=doc?.discuss?doc.projectNo+' / '+doc.projectVersion:''
  if(doc?.connection){
    const box=add(studioBar,'div','','live-link')
    box.dataset.state=doc.connection
    const states={connected:'当前 Agent 正在等意见',waiting:'等待原会话接收意见',processing:'意见已交给当前 Agent，等待改稿',question:'当前 Agent 需要你补充说明',ended:'走查已结束 · 意见已保留'}
    const sync=doc.designVersion&&['connected','waiting'].includes(doc.connection)
    add(box,'strong',sync?'手改 v'+doc.designVersion+(doc.designSent?' 已返回原会话':' 已保存，待原会话接收'):states[doc.connection])
    if(doc.connection!=='ended'){
      widgets.button(add(box,'span'),'结束走查',async(e)=>{
        const end=e.currentTarget
        if([...field('project').querySelectorAll('.journey')].some(t=>t.hasUnsaved())){field('notice').textContent='请先提交或清空草稿。';return}
        if(['processing','question'].includes(doc.connection)&&!await widgets.ask('结束后将停止接收改稿，已提交意见仍保留。继续吗？'))return
        end.disabled=true
        try{await read('finish',viewer);await refresh()}
        catch{end.disabled=false;field('notice').textContent='结束未成功，请重试。'}
      })
    }
  }
  const mode=studioBar.querySelector(':scope > small')
  mode.hidden=!!doc?.connection
  mode.textContent=doc?.walk?'原型走查':doc?.discuss?'项目讨论':doc?'只读预览':'服务状态 · 只读'
  document.title=doc?'巡检台 · '+doc.title:'巡检台 · Hub 运行状态'
}
let timer,healthCheck=0
async function refresh(){
  const serial=++healthCheck
  clearTimeout(timer)
  widgets.reload(field('reload'),true,refresh)
  const controller=new AbortController()
  const timeout=setTimeout(()=>controller.abort(),5000)
  try{
    const reply=await fetch('/healthz',{cache:'no-store',credentials:'omit',signal:controller.signal})
    const data=await reply.json()
    if(serial!==healthCheck)return
    if(!reply.ok||data.status!=='Hub READY')throw Error()
    field('state').textContent='Hub 在线'
    document.body.style.setProperty('--signal','#178460')
    field('version').textContent='v'+data.version
    const t=data.uptimeSeconds
    await project()
    field('duration').textContent=Math.floor(t/3600)+' 小时 '+Math.floor(t/60)%60+' 分 '+t%60+' 秒'
  }catch{
    if(serial!==healthCheck)return
    field('state').textContent='暂时无法连接 Hub'
    document.body.style.setProperty('--signal','#bc521e')
    field('version').textContent=field('duration').textContent='—'
  }finally{
    clearTimeout(timeout)
    if(serial!==healthCheck)return
    field('time').textContent=new Date().toLocaleTimeString()
    widgets.reload(field('reload'),false,refresh)
    if(portal&&account)paintPortal()
    timer=setTimeout(refresh,document.querySelector('.journey')?4000:15000)
  }
}
const roles={pm:'项目经理',product:'产品经理',devtest:'研发自测',ui:'UI',back:'后端',front:'前端',admin:'管理端'}
const ops={remove_requirement:'删除需求',restore_requirement:'恢复需求',verify:'记录研发自测',consult:'提出问题',respond:'提供依据',compose:'更新需求',flow:'生成流程',remark:'走查意见',address:'处理意见',prototype:'生成原型',feedback:'记录意见',accept:'确认原型',visual:'更新设计稿',section:'修订章节',ask:'登记问题',decide:'决策变更',review:'提交意见',approve:'定稿',knowledge:'更新资料',dependency:'关联项待重核'}
const states={confirmed:'已答复',standard:'沿用规范',linked:'跨章引用',open:'待决定',proposed:'待确认',check:'待复核'}
function add(parent,tag,text='',style=''){
  const item=document.createElement(tag)
  item.className=style
  item.textContent=text
  parent.append(item)
  return item
}
let lastSnapshot='',localRevision=0,shownRevision=0
const photos=new Map()
function reset(){
  clearCanvas()
  updateBar()
  document.querySelector('article').hidden=false
  lastSnapshot=''
  for(const url of photos.values())URL.revokeObjectURL(url)
  photos.clear()
}
async function draw(card,v){
  const figure=add(card,'figure')
  const label=(v.fidelity==='low'?'低保真 UE':'高保真 UI')+' · '+v.slot+' v'+v.version+' · '+v.caption
  add(figure,'figcaption',label)
  try{
    if(!photos.has(v.sha)){
      const res=await fetch('/view/image',{method:'POST',headers:{Authorization:'Bearer '+viewer,'X-Design':v.sha},
        cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(8000)})
      if(!res.ok)throw Error()
      const blob=await res.blob()
      if(!card.isConnected)return
      if(!photos.has(v.sha))photos.set(v.sha,URL.createObjectURL(blob))
    }
    const url=photos.get(v.sha)
    card.querySelector('.journey')?.reference(v,url)
    widgets.photo(add(figure,'div'),v,label,url)
  }catch{add(figure,'small','图片暂时不可用，下次刷新重试。')}
}
function display(doc){
  const area=field('project')
  activityDoc=doc

  const drawings=[...doc.boards,...doc.sections].filter(t=>t.prototype?.layout==='flow')
  if(!drawings.some(t=>t.id===selectedCanvas)){
    if(portal&&view==='canvas'&&selectedCanvas){
      focusPoint=null;selectedCanvas=null;view='requirements';track(true)
      window.PatrolUI.notify('原画布已不可用，请重新选择画布。','info')
    }else selectedCanvas=drawings[0]?.id
  }
  if(portal){
    updateBar(doc)
    if(view==='canvas'&&!drawings.length){view='overview';track(true)}
    paintPortal()
    if(view!=='canvas')return
  }
  const previews=new Map([...area.querySelectorAll('.pw')].map(t=>[t.dataset.key,t]))
  function questions(card,row){
    for(const q of row.consults??[]){
      const text={paused:'已暂停',fact:'已有依据',gap:'还缺依据',open:'待解答',check:'有变更，需核实'}[q.state]
      add(card,'h4',roles[q.role]+' · '+text+'　'+q.question)
      if(q.answer)add(card,'p',q.answer+'　依据 · '+q.source)
    }
  }
  function prototype(card,row){
    const p=row.prototype
    if(!p)return
    if(portal&&p.layout==='flow'&&row.id!==selectedCanvas){card.hidden=true;return}
    const key=JSON.stringify([row.id,p.version,p.accepted,p.feedback,row.canComment,doc.product,doc.discuss,doc.editing,doc.canvasAgent?.ref,doc.personal?.selected,row.visuals?.map(v=>[v.slot,v.version])])
    if(p.layout==='flow')card.classList.add('flow-card')
    if(previews.has(key)){
      const node=previews.get(key)
      card.append(node)
      node.studioStamp=row.studioStamp
      node.syncNotes?.(p.comments??[],row.edit)
    }
    else{
      const send=doc.discuss?item=>postComment(item):null
      if(send){
        send.portal=portal
        send.authorId=doc.discussionAuthorId
        send.product=doc.product
        if(portal&&send.product)Object.defineProperty(send,'stream',{get:()=>account?.asr?personalStream(true):null})
        if(send.product)send.renew=async()=>{
          const key=viewer
          const {remaining}=await read('narrate',key)
          if(viewer===key&&key)expireAfter(remaining)
        }
        send.studio=!!row.studioStamp
        send.canvasAgent=doc.canvasAgent
        send.personalModel=doc.personal?.selected
        send.refresh=async()=>{lastSnapshot='';await project()}
        send.owner=row.canComment&&!p.accepted
        if(send.owner){send.personalModel=doc.personal?.selected;send.engine=doc.editing;send.edit=row.edit}
      }
      if(send&&doc.speech)send.speech=async(pcm,signal)=>{
        const res=await fetch('/view/speech',{method:'POST',headers:{Authorization:'Bearer '+viewer,
          'content-type':'application/octet-stream','X-Prototype':row.id,'X-Version':String(p.version),
          'X-Page':node.pageId()},body:pcm,credentials:'omit',cache:'no-store',signal})
        if(!res.ok)throw Error('speech_failed')
        return (await res.json()).text
      }
      renderPrototype(card,row.id,p,send??{readonly:true})
      const node=card.lastElementChild
      node.studioStamp=row.studioStamp
      const old=[...previews].find(([k])=>k&&JSON.parse(k)[0]===row.id)?.[1]
      if(old?.position&&node.restore){old.cancelSpeech();node.restore(old.position())}
      card.lastElementChild.dataset.key=key
    }
    if(row.needsDraft)add(card,'p','原型改变，正文待更新。','warn')
  }
  const open=[...area.querySelectorAll('section .status-detail')].map(t=>t.open)
  const rulesOpen=area.querySelector('aside .status-rules')?.open
  const extraOpen=area.querySelector('.studio-extra')?.open??false
  area.replaceChildren()
  if(!portal)updateBar(doc)
  const studio=!!doc.connection||doc.discuss&&[...doc.boards,...doc.sections].some(t=>t.prototype?.layout==='flow')
  area.classList.toggle('live',studio)
  if(doc.walk||studio)document.querySelector('article').hidden=true
  const head=add(area,'div','','project-head')
  add(head,'h2',doc.title)
  const count=doc.sections.filter(t=>t.state==='已确认').length
  add(head,'div',doc.projectNo+' / '+doc.projectVersion+'　·　文档 v'+doc.edition+(doc.sections.length?'　·　已确认 '+count+' / '+doc.sections.length+' 章':''),'meta')
  const grid=add(area,'div','','grid'),left=add(grid,'div'),right=add(grid,'div')
  const flows=add(area,'div')
  area.insertBefore(flows,grid)
  const active=new Set([...doc.boards,...doc.sections].flatMap(r=>(r.visuals??[]).map(v=>v.sha)))
  for(const [sha,url] of photos)if(!active.has(sha)){URL.revokeObjectURL(url);photos.delete(sha)}
  for(const board of doc.boards){
    const card=add((board.prototype?.layout==='flow')?flows:left,'section')
    if(board.prototype?.layout!=='flow')add(card,'h3',board.id+' · 设计澄清中')
    prototype(card,board)
    questions(card,board)
    for(const v of board.visuals)draw(card,v)
  }
  if(!doc.sections.length&&!doc.boards.length){
    add(left,'section','暂无原型。登录项目首页后可以新建澄清。')
  }
  for(const [i,s] of doc.sections.entries()){
    const card=add(s.prototype?.layout==='flow'?flows:left,'section')
    const summary=doc.connection&&s.prototype?.layout==='flow'?add(card,'div','','section-brief'):card
    add(summary,'span',s.state,s.state==='已确认'?'badge':'badge hold')
    add(summary,'small',s.id+'　/　修订 '+s.revision)
    add(summary,'h3',s.title)
    add(summary,'p',s.goal)
    prototype(card,s)
    if(summary!==card)card.append(summary)
    questions(card,s)
    for(const v of s.visuals??[])draw(card,v)
    if(s.pending.length)add(card,'p','待评审　'+s.pending.map(r=>roles[r]).join('、'),'warn')
    for(const q of s.agenda.filter(q=>q.action==='resolve'))add(card,'p','待决定　'+q.text,'warn')
    for(const d of s.decisions)add(card,'p',states[d.status]+' · '+d.topic+'　'+d.value,['check','proposed','open'].includes(d.status)?'warn':'')
    const detail=widgets.fold(add(card,'div','','status-detail'),'范围和验收条件',open[i]??i===0)
    add(detail,'h4','范围');add(detail,'p',s.boundary)
    add(detail,'h4','验收条件');add(detail,'p',s.acceptance)
    if(s.devTests?.length){
      add(detail,'h4','研发自测 · 由研发提供依据')
      for(const t of s.devTests)add(detail,'p',[t.state,t.build,t.caseId,({passed:'通过',failed:'失败',blocked:'阻塞'})[t.result],t.summary,t.source].join(' · '),t.state==='当前记录'&&t.result!=='passed'?'warn':'')
    }
    for(const t of s.notes){
      add(detail,'h4',roles[t.role]+(t.result==='agree'?' · 同意':' · 有分歧'))
      add(detail,'p',t.analysis)
    }
  }
  if(!left.children.length){
    grid.classList.add('flow-only')
    if(studio){
      widgets.fold(add(area,'div','','studio-extra'),'项目上下文与最近变更',extraOpen).append(grid)
    }
  }
  if(portal&&view==='canvas')restoreLayer()
  if(portal&&focusPoint!=null){
    const point=focusPoint;focusPoint=null
    requestAnimationFrame(()=>{
      if(area.querySelector('.journey')?.openPoint?.(point))return
      const buttons=area.querySelectorAll('.j-point')
      const match=[...buttons].find(b=>String(b.annotation?.number)===String(point))
      if(match)match.click()
      else window.PatrolUI.notify('该标注已变化，请查看当前版本','info')
    })
  }
  const kb=add(right,'aside')
  add(kb,'h3','项目上下文')
  for(const [name,k] of [['项目规范','norms'],['当前实现','implementation']]){
    const lib=doc.knowledge[k]
    add(kb,'h4',name)
    add(kb,'p',lib?lib.baseline+' · '+lib.count+' 条 · r'+lib.revision+(lib.sample?' · 样本':''):'尚未导入')
  }
  if(doc.knowledge.pinned.length){
    const list=widgets.fold(add(kb,'div','','status-rules'),'必读与默认约定（'+doc.knowledge.pinned.length+'）',rulesOpen??false)
    for(const r of doc.knowledge.pinned)add(list,'p',(r.level==='must'?'必读　':'默认　')+r.text)
  }
  for(const r of doc.knowledge.differences){
    add(kb,'h4','待核对差异','warn')
    add(kb,'p','规范　'+r.normText)
    add(kb,'p','现状　'+r.implementationText)
  }
  const list=add(right,'aside')
  add(list,'h3','最近变更')
  for(const e of doc.events){
    const row=add(list,'div','','event')
    add(row,'div',e.id+'　'+(ops[e.op]??e.op))
    add(row,'small',(e.by||'')+'　'+(roles[e.role]??'项目')+'　'+new Date(e.time).toLocaleString())
  }
}
async function postComment(item){
  const session=epoch
  const headers={Authorization:'Bearer '+viewer,'content-type':'application/json'}
  let body=JSON.stringify(item)
  const large=body.length>250000&&(item.items??[item]).some(n=>n.context?.voice)
  if(large&&typeof CompressionStream==='function'){
    headers['content-encoding']='gzip'
    body=await new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
  }
  const res=await fetch('/view/comment',{method:'POST',headers,body,cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(item.studio==='generate'?98000:large?30000:5000)})
  const out=await res.json()
  if(!res.ok)throw Error(out.error)
  if(session===epoch)localRevision++
  return out
}
let viewer='',expiry,liveOpen=false
// Only the project reader uses requirement fragments. Other fragments may be view tickets.
const readerViews=['development','integration','testing','handover','worklog']
function readerAnchor(){
  const parts=location.pathname.split('/')
  return parts.length===5&&parts[1]==='projects'&&readerViews.includes(parts[4])&&/^#req-[a-zA-Z0-9_.-]+$/.test(location.hash)?location.hash:''
}
let ticket=readerAnchor()?'':location.hash.slice(1)
if(ticket)history.replaceState(null,'',location.pathname)
async function read(path,key){
  const result=await fetch('/view/'+path,{method:'POST',headers:{Authorization:'Bearer '+key},credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(5000)})
  if(!result.ok){
    const code=(await result.json().catch(()=>({}))).error
    if(code==='view_expired'&&portal)throw Error('renew')
    throw Error([401,403].includes(result.status)||['login_required','no_access','unauthorized','view_expired'].includes(code)?'denied':'unavailable')
  }
  return result.json()
}
function expireAfter(ms){
  clearTimeout(expiry)
  if(portal){
    expiry=setTimeout(()=>renewPortal(epoch,viewer),Math.max(1000,ms-60000))
    return
  }
  expiry=setTimeout(()=>{viewer='';reset();field('notice').textContent='走查已到期，请重新打开。'},ms)
}
let renewing
async function renewPortal(state,previous){
  if(!portal||state!==epoch||!selection||!account||viewer!==previous||renewing===state)return
  renewing=state
  try{
    const next=await api('open',{...selectedScope(),recentScope:account.recentScope})
    if(state!==epoch||viewer!==previous)return
    const opened=await read('open',next.ticket)
    if(state!==epoch||viewer!==previous)return
    viewer=opened.viewer;ticket=''
    expireAfter(15*60000)
  }catch(e){
    if(state!==epoch||viewer!==previous)return
    if(['login_required','no_access','denied'].includes(e.message))return home('项目访问权已变化，请重新选择。')
    field('notice').textContent='暂时无法续期，草稿已保留，将自动重试。'
    clearTimeout(expiry)
    expiry=setTimeout(()=>renewPortal(state,previous),5000)
  }finally{if(renewing===state)renewing=undefined}
}
async function project(){
  if(!ticket&&!viewer)return
  const current=epoch
  try{
    if(ticket){
      const opened=await read('open',ticket)
      if(current!==epoch)return
      viewer=opened.viewer;ticket=''
      expireAfter(15*60000)
    }
    const readingRevision=localRevision
    const doc=await read('read',viewer)
    if(current!==epoch||!viewer||readingRevision!==localRevision)return
    liveOpen=!!doc.connection&&doc.connection!=='ended'
    const project=field('project')
    if((!project.childElementCount&&(!portal||view==='canvas'))||lastSnapshot!==JSON.stringify(doc)){
      const flows=[...project.querySelectorAll('.journey')]
      if(flows.some(t=>t.busy())){
        if(doc.connection&&flows.length===1){
          const flow=flows[0]
          const [id,version]=JSON.parse(flow.dataset.key)
          const row=[...doc.boards,...doc.sections].find(r=>r.id===id)
          updateBar(doc)
          if(row?.prototype?.version!==version&&row?.canComment&&flow.canRefresh()){
            field('notice').textContent='已有新版。草稿会保留，变化的页面需要重新框选。'
            widgets.button(add(field('notice'),'span'),'带草稿看新版',()=>{
              if(!flow.canRefresh()||!viewer)return
              display(doc);lastSnapshot=JSON.stringify(doc);field('notice').textContent=''
            })
          }else field('notice').textContent=''
        }else field('notice').textContent=flows.some(t=>t.hasUnsaved())?'有新动态，当前草稿已保留。':''
        return
      }

      display(doc)
      lastSnapshot=JSON.stringify(doc)
    }
    shownRevision=readingRevision
    field('notice').textContent=''
  }catch(e){
    if(current!==epoch)return
    if(e.message==='renew')return renewPortal(current,viewer)
    if(e.message==='denied'){
      if(portal){await home('项目访问权已变化，请重新选择。');return}
      reset()
      ticket=viewer=''
      field('notice').textContent='查看授权已失效，请从项目首页重新登录。'
    }else field('notice').textContent='项目暂时无法读取，将自动重试。'
  }
}
window.addEventListener('pagehide',()=>{
  if(liveOpen&&viewer)fetch('/view/finish',{method:'POST',keepalive:true,headers:{Authorization:'Bearer '+viewer},credentials:'omit'}).catch(()=>{})
  ticket=viewer='';reset()
})

// One delegated shortcut for plain and Ant Design text controls, including portals.
// Keep all dictation local to its original field and project. Never submit it.
;(function mountGlobalDictation(){
  let current,hide
  const badge=document.createElement('div')
  badge.className='dictation-status'
  badge.role='status'
  badge.hidden=true
  document.body.append(badge)
  const message=(text,done=false)=>{
    clearTimeout(hide)
    badge.textContent=text
    badge.hidden=!text
    if(done)hide=setTimeout(()=>{badge.hidden=true},3500)
  }
  function eligible(el){
    if(!(el instanceof HTMLTextAreaElement||el instanceof HTMLInputElement&&['text','search'].includes(el.type)))return false
    if(el.readOnly||el.matches(':disabled')||
      el.closest('[inert],[aria-disabled="true"],[aria-readonly="true"],[data-no-dictation],.ant-input-password'))return false
    // Password visibility toggles can temporarily change the native type to text.
    if(/password|username|one-time-code|cc-|webauthn/i.test(el.autocomplete))return false
    const description=[el.name,el.id,el.placeholder,el.getAttribute('aria-label')].join(' ')
    return !/password|passwd|secret|token|api[_ -]?key|\bkey\b|密码|口令|密钥|验证码|凭据/i.test(description)
  }
  function valid(item){
    return current===item&&item.epoch===epoch&&item.el.isConnected&&
      document.activeElement===item.el&&eligible(item.el)&&!!item.el.getClientRects().length
  }
  function reset(note=''){
    const item=current
    if(!item)return
    current=null
    clearTimeout(item.timer)
    item.observer?.disconnect()
    item.mic?.cancel()
    item.el.removeAttribute('data-dictating')
    if(item.started)message(note,!!note)
  }
  function replace(item,text){
    const {el,start,end}=item
    el.setRangeText(text,start,end,'end')
    el.dispatchEvent(new InputEvent('input',{bubbles:true,data:text,inputType:'insertText'}))
  }
  async function finish(item){
    if(current!==item)return
    if(!valid(item)){reset();return}
    if(!item.started){reset();return}
    if(item.finishing)return
    item.finishing=true
    message('正在整理语音…')
    try{
      const result=await item.mic.stop()
      if(!valid(item)||item.el.value!==item.original||!result)return
      if(item.el.selectionStart!==item.start||item.el.selectionEnd!==item.end)
        return reset('输入位置已改变，请重新听写。')
      const limit=item.el.maxLength
      if(result.streamFailed&&!result.text)return reset('语音识别失败，请检查个人 ASR Key 和服务连接。')
      if(!result.text)return reset('未取得语音文字，请重试或使用键盘。')
      if(limit>=0&&item.original.length-item.end+item.start+result.text.length>limit)
        return reset('超出输入框长度，请分段说话或精简原文。')
      reset(result.lost?'有片段未识别，请核对待补内容。':'已转写，请核对后再发送。')
      replace(item,result.text)
    }catch{if(current===item)reset('转写失败，原文已保留。')}
    finally{if(current===item)reset()}
  }
  function begin(item){
    const {el,original,start,end}=item
    if(current!==item)return
    if(!valid(item))return reset()
    if(document.querySelector('.journey.narrating')){
      reset();message('请先结束正在进行的录音。',true);return
    }
    if(el.value!==original||el.selectionStart!==start||el.selectionEnd!==end)return reset()
    item.started=true
    el.dataset.dictating='yes'
    item.observer=new MutationObserver(()=>{if(!valid(item))reset()})
    item.observer.observe(document.body,{subtree:true,childList:true})
    item.observer.observe(el,{attributes:true,attributeFilter:['readonly','disabled','type','data-no-dictation']})
    const channel=portal&&account?.asr?{stream:personalStream(false)}:(activityDoc?.dictation||activityDoc?.speech)&&viewer?{
      async speech(pcm,signal){
        if(!valid(item))throw Error('dictation_closed')
        const response=await fetch('/view/dictate',{method:'POST',headers:{Authorization:'Bearer '+viewer,
          'content-type':'application/octet-stream'},body:pcm,credentials:'omit',cache:'no-store',signal})
        if(!response.ok)throw Error('speech_failed')
        return (await response.json()).text
      }
    }:null
    item.mic=narrateFlow(channel,(info,last,unavailable)=>{
      if(current!==item||item.finishing)return
      if(info.includes('ASR')){queueMicrotask(()=>{if(current===item)reset(info)})}
      else if(unavailable||info.includes('中断')||info.includes('断开')){
        queueMicrotask(()=>{if(current===item)reset(unavailable?info.split('。')[0]+'。':'语音输入不可用，请检查麦克风权限和转写服务。')})
      }else message((item.click?'正在听写 · 再点麦克风结束 · Esc 取消':'按住右 Alt 说话 · 松开转写 · Esc 取消')+(last?'　'+last:''))
    })
  }
  function arm(el,click=false){
    el.focus({preventScroll:true})
    if(document.activeElement!==el)return
    const item=current={el,epoch,start:el.selectionStart,end:el.selectionEnd,original:el.value,click}
    if(click)begin(item)
    else item.timer=setTimeout(()=>begin(item),220)
  }
  document.addEventListener('keydown',e=>{
    if(current){
      if(e.code==='AltRight'){e.preventDefault();return}
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();reset();return}
      if(current.started&&e.key==='Enter'){e.preventDefault();e.stopPropagation();return}
      if(!current.started)reset()
    }
    if(current||e.defaultPrevented||e.isComposing||e.keyCode===229||e.repeat||e.ctrlKey||e.metaKey||e.shiftKey||
      e.code!=='AltRight'||e.getModifierState?.('AltGraph')||!eligible(e.target))return
    e.preventDefault()
    arm(e.target)
  },true)
  document.addEventListener('patrol:dictate',e=>{
    const el=e.target
    if(!current&&eligible(el)&&el.closest('.bs-side'))arm(el)
  })
  document.addEventListener('patrol:mic',e=>{
    const el=e.target
    if(!eligible(el)||!el.closest('.bs-side .cp'))return
    if(current?.el===el&&current.started){finish(current);return}
    reset()
    arm(el,true)
  })
  window.addEventListener('keyup',e=>{if(e.code==='AltRight'&&current&&!current.click)finish(current)},true)
  document.addEventListener('beforeinput',()=>{if(current?.started)reset()},true)
  document.addEventListener('focusout',e=>{if(current?.el===e.target)reset()},true)
  window.addEventListener('blur',()=>reset())
  window.addEventListener('pagehide',()=>reset())
  document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()})
})();

// A personal stream is only opened by an explicit microphone gesture.
// The browser sends PCM to its own Hub. It never reads the saved provider key.
function personalStream(walk){
  return (sentence,partial,failed)=>{
    const ws=new WebSocket(new URL('/identity/asr-stream',location.href).href.replace(/^http/,'ws'))
    const queue=[]
    let size=0,done=false,timeout,resolve
    const finished=new Promise(r=>{resolve=r})
    function close(ok=false,cancel=false){
      if(done)return
      done=true;clearTimeout(timeout);queue.length=0
      if(!ok&&!cancel)failed()
      resolve(ok)
      ws.close()
    }
    function send(chunk){
      if(done)return
      if(ws.readyState===0){
        size+=chunk.byteLength||0
        if(size>320000)return close()
        queue.push(chunk)
      }else if(ws.readyState===1&&ws.bufferedAmount<320000)ws.send(chunk)
      else close()
    }
    const hello=JSON.stringify({session:account.recentScope,walk:walk?viewer:undefined})
    ws.onopen=()=>{
      send(hello)
      for(const chunk of queue)send(chunk)
      queue.length=0
    }
    ws.onmessage=e=>{
      if(done)return
      try{
        const {items,partial:draft,final}=JSON.parse(e.data)
        for(const item of items)sentence(item.text,item.ms)
        partial(draft??'')
        if(final)close(true)
      }catch{close()}
    }
    ws.onerror=ws.onclose=()=>close()
    return {
      send,cancel:()=>close(false,true),
      finish(){
        if(!done){timeout=setTimeout(()=>close(),16000);send('end')}
        return finished
      }
    }
  }
}
