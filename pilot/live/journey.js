function walkFlow(parent,id,p,send){
  function add(parent,tag,value='',cls=''){
    const node=document.createElement(tag)
    node.textContent=value
    node.className=cls
    parent.append(node)
    return node
  }
  function sourceButton(parent,label,fn,cls=''){
    const node=add(parent,'button',label,cls)
    node.type='button';node.onclick=fn
    return node
  }
  const readonly=!!send?.readonly,product=!!send?.product||(!send&&p.demoProduct===true)
  if(readonly)send=null
  const localAuthor={name:'本地演示',roles:product?['product']:['成员']}
  let trace=null,capture=null
  const pages=p.pages
  const outer=add(parent,'div','','journey pw')
  const controls=outer.journeyUI=window.PatrolUI?.journeyControls?.(outer)
  function button(parent,label,fn,cls=''){
    return controls?.button(parent,label,fn,cls)??sourceButton(parent,label,fn,cls)
  }
  const controlSlot=node=>node.parentElement?.classList.contains('jc-slot')?node.parentElement:node
  const banner=add(outer,'div','','j-head')
  const title=add(banner,'div')
  add(title,'small',id+'   /   v'+p.version+'   ·   '+(p.accepted?'原型已确认':'流程演练'))
  add(title,'h2',p.title)
  add(title,'div',p.note,'j-muted')
  const tools=add(banner,'nav','','j-modes')
  let operate=sourceButton(tools,'操作',()=>{mode(false);closePanel()},'j-light cv-operate')
  operate.setAttribute('aria-keyshortcuts','Z')
  operate.setAttribute('aria-label','操作')
  operate.title='按 Z 回到操作'
  let mark=sourceButton(tools,'标注',()=>{if(!capture?.waiting&&!pending&&!selecting&&panel!=='write'){closePanel();mode(true);mark.focus({preventScroll:true})}},'j-light j-annotate')
  mark.title='按 C 点选或拖框，按 Z 回到操作。'
  mark.setAttribute('aria-keyshortcuts','C Shift+C');mark.setAttribute('aria-label','标注')
  let talk=sourceButton(tools,'语音澄清',()=>capture?stopCapture(false):startCapture(),'j-light talk-flow')
  talk.hidden=!product
  talk.setAttribute('aria-pressed','false')
  talk.setAttribute('aria-label','语音澄清')
  talk.title='按住右 Alt 讲解，松开后校对。也可点击开始，再点击结束。'
  mark.hidden=readonly
  if(!product)mark.title='点选或拖框标注（C）'
  const points=add(outer,'details','','j-points')
  const summary=add(points,'summary')
  const notesButton=button(points,'全部标注',()=>notes.length?toggleNotes():compose(),'j-light j-notes-toggle')
  const pointList=add(points,'div','','j-point-list')
  const roleNames={pm:'项目经理',product:'产品经理',front:'前端',back:'后端',ui:'UI',devtest:'研发自测'}
  function status(n){
    if(n.demoRole)return ['post','预览 · '+roleNames[n.demoRole]]
    if(n.discussion)return ['post',n.replies?.length?n.replies.length+' 条回复':'讨论']
    if(n.reply)return ['done','已回复']
    const w=n.work
    if(!w)return ['ready','已记录']
    const role=roleNames[w.role]??'负责人'
    return [w.state,({paused:'已暂停',routing:'判断分工中',ready:'待修改',waiting:'等'+role,question:'等你补充',answered:role+'已答',gap:role+'缺依据',unassigned:'待指定'+role,conflict:'位置有变'})[w.state]??'待核实']
  }
  function drawPoints(){
    outer.canvas?.update(s.id,notes)
    points.hidden=false
    pointList.replaceChildren()
    const done=notes.filter(n=>n.reply).length,counts=new Map()
    const priority=n=>n.reply?2:n.work?.state==='question'?0:1
    for(const n of [...notes].sort((a,b)=>priority(a)-priority(b))){
      const [state,label]=status(n)
      if(state!=='done')counts.set(label,(counts.get(label)??0)+1)
      const item=button(pointList,'',()=>{
        if(pending||capture)return
        if(outer.canvas?.previewPoint?.(n.page)===false)return
        if(selecting)mode(false)
        if(panel==='write')closePanel()
        if(n.region||n.page!==s.id)locate(n)
        if(panel!=='detail'||focusNote?.number!==n.number)openNote(n)
      },'j-point')
      item.dataset.state=state
      item.annotation=n
      add(item,'b',String(n.number))
      const text=add(item,'span',n.text)
      text.title=n.text
      item.setAttribute('aria-pressed',String(panel==='detail'&&focusNote?.number===n.number))
      item.title=n.title+' / '+n.anchor+' · '+label
      add(item,'small',label)
    }
    summary.textContent='标注讨论'
    add(summary,'span',String(notes.length))
    summary.title=[...counts].map(([key,v])=>key+' '+v).join(' · ')
    points.dataset.pending=String(notes.filter(n=>!n.discussion&&!n.reply).length)
  }
  const tray=add(outer,'div','','j-tray')
  const grid=add(outer,'div','','j-grid')
  const main=add(grid,'div','','j-main')
  const prefKey='patrol.preview.device'
  function preferred(){
    try{const v=localStorage.getItem(prefKey);if(v==='mobile'||v==='pc')return v}catch{}
    return p.defaultDevice??'pc'
  }
  let device=p.trialDevice??preferred(),selector
  main.dataset.device=device
  function switchDevice(next,force=false){
    if(next===device)return true
    if(!force&&(capture||pending||drafts.size||answers.size||replyDrafts.size)){
      notice.textContent='请先完成讲解或标注，再切换设备。'
      selector.value=device
      return false
    }
    if(selecting)mode(false)
    device=next;main.dataset.device=device;selector.value=device
    render();outer.canvas.fit()
    return true
  }
  const track=add(main,'nav','','j-track')
  const refs=add(main,'div','','j-refs')
  const frame=add(main,'div','','j-figure')
  const screen=add(main,'div','','j-screen')
  const line=add(main,'div','','j-line')
  const rail=add(grid,'div','','j-rail')
  const top=add(rail,'div','','j-between')
  rail.hidden=true
  const panelTitle=add(top,'h3','走查意见')
  const badge=add(top,'span','','j-badge')
  const here=add(rail,'div','','j-muted')
  const target=add(rail,'select');target.setAttribute('aria-label','反馈位置')
  const location=add(rail,'div','','j-location')
  const liveEditor=window.PatrolUI?.mountCanvas?.editor?.(rail)
  const draft=liveEditor?.draft??add(rail,'textarea')
  // Programmatic restores and transcription must update the AntD draft state
  // without treating them as new user edits or splitting the draft twice.
  function setDraft(value){
    if(liveEditor)liveEditor.restore(value)
    else draft.value=value
  }
  draft.placeholder='这一步哪里不顺手？';draft.maxLength=240;draft.rows=3
  const hint=add(rail,'div','','j-hint')
  let auto,job=send?.edit,assign
  if(send?.engine==='live'||send?.owner&&send.portal){
    assign=add(rail,'select','','j-assign')
    assign.setAttribute('aria-label','由谁处理这一处')
    for(const [k,v] of Object.entries({auto:'自动分工',product:'产品 Agent 直接处理',front:'请前端核实',back:'请后端核实',ui:'请设计核实'}))add(assign,'option',v).value=k
    if(send.engine!=='live'){
      const local=add(assign,'option','仅自动改稿')
      local.value='local';assign.append(local);assign.value='auto'
    }
    assign.onchange=()=>{if(auto)auto.checked=true;remember();drawNotes();deliveryHint()}
  }
  if(send?.engine){
    const control=add(rail,'label','','j-auto')
    auto=add(control,'input')
    auto.type='checkbox';auto.checked=false
    add(control,'span',send.portal&&send.engine!=='live'?'提交后按所选方式处理':send.engine==='live'?'交给当前 Agent 修改':'提交后自动改稿')
    if(send.engine==='model')add(control,'small','页面结构和意见将发送给改稿模型。')
  }
  const progress=add(rail,'div','','j-progress')
  progress.setAttribute('role','status')
  const save=sourceButton(rail,send?'提交':'记下',submit,'j-primary')
  save.title='Ctrl / ⌘ + Enter 提交'
  const actionBar=add(rail,'div','','j-submit')
  actionBar.append(save)
  const notice=add(rail,'div','','j-muted')
  notice.setAttribute('role','status')
  const notesArea=add(rail,'div','','j-notes')
  const download=button(rail,'导出意见 (.md)',exportNotes,'j-light')
  let s,records=[],notes=[...(p.comments??[])],pending=false
  const drafts=new Map(),answers=new Map()
  let region,spoken=false,selecting=false
  let picture=null
  const board=()=>picture?frame:screen
  let localNumber=notes.length
  let serial=0,editing=null,continuous=false
  // Only a deliberate batch selection should leave an empty pin behind.
  function dropEmptyPoint(){
    const n=drafts.get(editing)
    if(n&&!n.text.trim()&&!n.recheck&&!n.trace&&n!==retarget&&!(continuous&&n.batch))drafts.delete(editing)
  }
  function park(){
    if(region){picker.stop();imagePicker.stop()}
    dropEmptyPoint()
    if(assign)assign.value='auto'
    if(auto)auto.checked=false
    editing=null;region=null;trace=null;spoken=false;setDraft('');target.value=page().title
    notice.textContent=''
  }
  function remember(){
    if(!editing&&!region&&!trace&&!draft.value.trim())return
    editing??=++serial
    const old=drafts.get(editing)
    if(old?.recheck&&old.trace){old.text=draft.value;return}
    const pg=trace?pages.find(t=>t.id===trace.steps[0].page):page()
    const path=old?.path??(trace?trace.steps.map(t=>pages.find(pg=>pg.id===t.page).title)
      .filter((title,i,list)=>title!==list[i-1]).join(' → ').slice(0,390):trail())
    drafts.set(editing,{key:editing,page:pg.id,title:pg.title,version:p.version,path,trace,
      text:draft.value,automatic:!!auto?.checked,to:assign?.value,anchor:trace?pg.title:target.value,region,spoken,batch:old?.batch??continuous,recheck:old?.recheck,number:'草稿 '+editing})
    drawTray()
  }
  function editPoint(n){
    if(capture||pending)return
    if(n.key===editing&&panel==='write'){draft.focus({preventScroll:true});return}
    mode(false);park()
    if(n.recheck){
      editing=n.key;setDraft(n.text);spoken=n.spoken
      if(auto)auto.checked=!!n.automatic
      if(assign)assign.value=n.to??'auto'
      compose()
      if(n.trace){notice.textContent='原型已改版。旧回放不能移到新版，请复制说明、删除这处草稿后重新录制。';return}
      notice.textContent='原位置「'+n.title+' / '+n.anchor+'」可能变化。请在正确页面点下方“重新框选”后再提交。'
      return
    }
    if(n.page!==s.id){
      s.stack.push(s.id);s.id=n.page;s.message='';s.route.push('标注 '+page().title)
      render()
    }
    if(!switchPicture(n.region?.image??null))return
    if(auto)auto.checked=!!n.automatic
    if(assign)assign.value=n.to??'auto'
    editing=n.key;trace=n.trace;region=n.region;target.value=n.anchor;setDraft(n.text);spoken=n.spoken
    compose()
  }
  function startMany(){
    if(capture||pending)return
    if(continuous){mode(false);return}
    closePanel()
    continuous=true
    mode(true)
    mark.focus({preventScroll:true})
  }
  function drawTray(){
    tray.replaceChildren()
    const list=[...drafts.values()],count=list.length,blank=list.filter(d=>!d.text.trim())
    const many=count>1
    reselect.hidden=!!drafts.get(editing)?.trace||!drafts.get(editing)?.recheck||panel!=='write'
    const point=panel==='write'&&!!region&&!trace
    dismiss.title=point?(draft.value.trim()?'收起并保留草稿 (Esc)':'放弃空标注 (Esc)'):'关闭意见'
    settings.hidden=(!assign||assign.hidden)&&(!autoLabel||autoLabel.hidden)
    more.hidden=!canDelete(activeNote())
    const ready=count-blank.length
    const inTray=!panel&&ready>0
    if(!outer.canvas?.form&&!inTray&&save.parentNode!==actionBar)actionBar.append(save)
    save.textContent=pending?'提交中…':send?'提交':'记下'
    save.disabled=pending||!ready
    save.title=ready?'提交已填写的 '+ready+' 处 · Ctrl / ⌘ + Enter':'请先写下标注'
    outer.canvas?.form?.(inTray,pending)
    if(!continuous&&!count)return
    if(continuous)add(tray,'strong','逐处点选或拖框，完成后填意见')
    else if(many||!panel)add(tray,'strong',[ready?'待提交 '+ready+' 处':'',blank.length?'待填写 '+blank.length+' 处':''].filter(Boolean).join(' · '))
    if(continuous||many||!panel)for(const n of list){
      const b=button(tray,(n.recheck?'! ':'')+n.key,()=>editPoint(n),'j-chip')
      b.annotation=n
      b.classList.toggle('empty',!n.text.trim())
      b.setAttribute('aria-pressed',String(n.key===editing))
      b.title=n.title+' · '+n.anchor+' · '+(n.text||'待填写')
      b.setAttribute('aria-label','编辑标注 '+n.key+' '+n.anchor)
    }
    if(inTray)tray.append(outer.canvas?.traySubmit??save)
    else if(!panel&&blank.length)button(tray,'填写意见 '+blank.length,()=>editPoint(blank[0]),'j-primary')
  }
  let retarget=null
  const reselect=button(rail,'重新框选',()=>{
    if(pending||!editing)return
    retarget=drafts.get(editing)
    closePanel();mode(true);mark.focus({preventScroll:true})
  },'j-retarget')
  const settings=sourceButton(actionBar,'',()=>{
    options.hidden=!options.hidden
    settings.setAttribute('aria-expanded',String(!options.hidden))
    queueLayout()
  },'j-options')
  settings.title='标注选项与处理方式'
  settings.setAttribute('aria-label',settings.title)
  settings.setAttribute('aria-expanded','false')
  actionBar.insertBefore(settings,save)
  const options=add(rail,'div','','j-settings')
  options.hidden=true
  if(assign)options.append(assign)
  const autoLabel=rail.querySelector('.j-auto')
  if(autoLabel)options.append(autoLabel)
  const delivery=add(rail,'div','','j-delivery')
  rail.insertBefore(delivery,actionBar)
  function deliveryHint(){
    if(panel==='write'&&trace?.divide&&trace.parts?.length){
      delivery.textContent=!send?'仅本页演示，未分发':send.personalModel?
        '个人模型 '+send.personalModel+' 可辅助分工':'按项目角色分工 · 离线待办保留'
      return
    }
    delivery.textContent=!send?'仅本页暂存，可导出意见':auto?.checked?
      (send.portal&&send.engine!=='live'&&assign?.value!=='local'?'协作待办 · '+assign.selectedOptions[0].textContent:send.engine==='live'?(assign?.value==='auto'?'当前 Agent · 自动分工':assign?.selectedOptions[0].textContent):
        send.engine==='model'?'模型改稿 · 提交后发送当前结构和意见':'本地规则改稿'):'项目成员可见 · 仅记录'
  }
  auto?.addEventListener('change',()=>{remember();deliveryHint()})
  function formatLabel(r){
    if(r.image)return '参考图 '+r.image.slot+' v'+r.image.version
    const row=r.spot?.match(/^cell-(\d+)-/)
    return (r.device==='mobile'?'移动端 · ':'')+(row?'原表第 '+(Number(row[1])+1)+' 行 · ':'')+(r.targets.join('、')||'自由区域')
  }
  function chosen(box){
    if(device==='mobile'&&!picture)box.device='mobile'
    if(capture){
      snap('mark',box)
      mode(true)
      return
    }
    if(picture)box.image=picture
    if(panel==='write'&&region){
      park()
      if(!drafts.size){serial=0;if(auto)auto.checked=false}
    }

    if(retarget){
      editing=retarget.key;setDraft(retarget.text);spoken=retarget.spoken
      if(auto)auto.checked=!!retarget.automatic
      if(assign)assign.value=retarget.to??'auto'
      drafts.delete(editing);retarget=null
    }
    region=box
    target.value=region.targets[0]??page().title
    remember()
    if(continuous){park();mode(true);drawNotes();return}
    compose()
  }
  const picker=regionPicker(screen,chosen),imagePicker=regionPicker(frame,chosen)
  const gallery=new Map()
  function switchPicture(img){
    if(pending||region||draft.value.trim()){
      notice.textContent='请先提交或清空当前草稿及选区。'
      return false
    }
    if(img&&!gallery.has(img.slot+'@'+img.version)){
      notice.textContent='原图不在此版本中，请查历史记录。'
      return false
    }
    picture=img;screen.hidden=!!picture
    frame.replaceChildren()
    if(img){
      const node=add(frame,'img')
      node.alt='设计图 '+img.slot+' v'+img.version
      node.src=gallery.get(img.slot+'@'+img.version)
    }
    mode(false)
    return true
  }
  outer.reference=(item,url)=>{
    const {slot,version}=item
    if(gallery.has(slot+'@'+version))return
    if(!gallery.size)button(refs,'返回交互原型',()=>switchPicture(null),'j-light')
    gallery.set(slot+'@'+version,url)
    button(refs,'框选参考图 · '+slot+' v'+version,()=>{if(switchPicture({slot,version}))mode(true)},'j-light')
  }
  const agentEditing=()=>!!outer.querySelector('.bs-side')
  function mode(active){
    if(pending)return
    if(active&&(readonly||capture?.waiting||agentEditing()))return
    if(!active){continuous=false;retarget=null}
    selecting=active
    drawTray()
    outer.classList.toggle('marking',active)
    queueLayout()
    mark.setAttribute('aria-pressed',String(active||panel==='write'))
    operate.setAttribute('aria-pressed',String(!active&&!panel))
    picker.stop();imagePicker.stop()
    if(active)(picture?imagePicker:picker).begin()
    else if(panel==='write'&&region&&!trace)continuePicker()
    target.disabled=active||!!picture||!!trace
    drawMark()
  }
  function drawMark(){
    board().querySelectorAll('.j-mark').forEach(t=>t.remove())
    location.replaceChildren()
    if(selecting){
      add(location,'div','单击落点，拖动框选。按 Esc 退出标注。')
    }else if(region){
      const hit=pointBox(region)
      if(hit)paintRegion(board(),hit,hit.point?'标注点':'选区')
      add(location,'strong',formatLabel(region))
    }else if(focusNote?.region&&anchored(focusNote)&&focusNote.page===s.id&&picture?.slot===focusNote.region.image?.slot){
      const hit=pointBox(focusNote.region)
      if(hit)paintRegion(board(),hit,showPins?'':'#'+focusNote.number)
    }
    if(panel==='write')target.hidden=!!region||!!trace
    outer.canvas?.syncFields?.()
  }
  // Keep one editor for text and speech, regardless of where the comment starts.
  let panel='',focusNote=null,showPins=true,raf,resumeMarking=false
  function pointBox(r,host=board()){
    if(!r)return null
    const b=host.getBoundingClientRect()
    if(!b.width||!b.height)return null
    if(!r.spot)return r
    const node=[...host.querySelectorAll('[data-spot]')].find(t=>t.dataset.spot===r.spot&&t.dataset.mark===r.targets[0])
    if(!node||node.hidden)return null
    const a=node.getBoundingClientRect(),clip=node.closest('.j-scroll')?.getBoundingClientRect()??b
    const x=Math.max(a.left,clip.left),right=Math.min(a.right,clip.right)
    if(right<=x||!a.height)return null
    if(r.point){
      if(!r.offset)return r
      const px=a.left+a.width*r.offset[0]/10000,py=a.top+a.height*r.offset[1]/10000
      if(px<x-0.1||px>right+0.1)return null
      return {...r,box:[(px-b.left)/b.width*10000,(py-b.top)/b.height*10000,1,1]}
    }
    return {...r,box:[(x-b.left)/b.width,(a.top-b.top)/b.height,(right-x)/b.width,a.height/b.height].map(t=>t*10000)}
  }
  // Across versions never project old pixel coordinates onto a different
  // layout. The Hub checks identity, the DOM must still match spot + name.
  function anchored(n){
    return n&&(!n.region||n.region.image||(n.region.device??'pc')===device)&&(n.version===p.version||n.restoredVersion===p.version||(!n.reply&&n.work?.version===p.version&&
      n.work.state!=='conflict'&&n.region?.spot&&!n.region.image))
  }
  function currentNotes(){
    return [...notes,...drafts.values()].filter(n=>!n.recheck&&n.key!==editing&&anchored(n)&&n.page===s.id&&n.region&&
      n.region.image?.slot===picture?.slot&&n.region.image?.version===picture?.version)
  }
  function place(){
    if(!panel||!outer.isConnected)return
    const root=grid.getBoundingClientRect(),rect=board().getBoundingClientRect()
    const info=pointBox(panel==='write'?region:anchored(focusNote)&&focusNote?.page===s.id?focusNote?.region:null)
    const w=rail.offsetWidth,h=rail.offsetHeight
    let x=root.width-w,y=4
    if(info){
      let [l,t,width,height]=info.box.map((n,i)=>n*(i%2?rect.height:rect.width)/10000)
      l+=rect.left-root.left
      const top=t+rect.top-root.top
      if(l+width+w+36<root.width){x=l+width+32;y=top-18}
      else if(l>w+24){x=l-w-18;y=top-18}
      else{x=l+width/2-w/2;y=top>h+16?top-h-14:top+height+14}
    }
    rail.style.left=Math.max(14,Math.min(root.width-w-14,x))+'px'
    rail.style.top=Math.max(14,Math.min(y,grid.clientHeight-h-14))+'px'
  }
  const tip=add(grid,'div','','pin-tip')
  tip.hidden=true
  function drawTraceMark(host,frame,index){
    const r=pointBox(frame.region,host)
    if(!r)return
    const [x,y,w,h]=r.box
    const overlay=add(host,'div','','trace-mark'+(r.point?' is-point':''))
    Object.assign(overlay.style,{left:x/100+'%',top:y/100+'%',width:w/100+'%',height:h/100+'%'})
    const number=add(overlay,'span',String(index))
    if(x>9500)number.style.left='-30px'
    if(y<800)number.style.top='8px'
  }
  function drawPins(){
    tip.hidden=true
    frame.querySelectorAll('.j-pin,.j-zone').forEach(t=>controlSlot(t).remove())
    screen.querySelectorAll('.j-pin,.j-zone,.trace-mark').forEach(t=>controlSlot(t).remove())
    if(!outer.isConnected)return
    const used=[],host=board(),width=host.clientWidth,height=host.clientHeight
    if(!width||!height)return
    if(!picture){
      const recording=capture??trace??(focusNote?.version===p.version?focusNote.trace:null)
      recording?.steps.filter(t=>t.region).forEach((f,i)=>{
        if(f.page===s.id)drawTraceMark(screen,f,i+1)
      })
    }
    if(capture)return
    for(const n of currentNotes()){
      if(!n.key&&!showPins)continue
      const hit=pointBox(n.region)
      if(!hit)continue
      const [x,y,w,h]=hit.box
      const area=add(host,'div','','j-zone'+(hit.point?' is-point':''))
      area.annotation=n
      area.classList.toggle('draft',!!n.key)
      Object.assign(area.style,{left:x/100+'%',top:y/100+'%',width:w/100+'%',height:h/100+'%'})
      const px=Math.max(0,Math.min(width-29,(x+w)*width/10000-5))
      let left=px,top=Math.max(0,Math.min(height-29,y*height/10000-21))
      for(let i=1;used.some(v=>Math.hypot(v.left-left,v.top-top)<30)&&i<32;i++){
        left=px-i*31
        if(left<0){left=px;top=(top+32)%Math.max(1,height-30)}
      }
      used.push({left,top})
      const open=()=>n.key?editPoint(n):openNote(n)
      const pin=button(host,String(n.key??n.number),open,'j-pin')
      pin.onpointerdown=e=>(picture?imagePicker:picker).fromPin(e,open)
      pin.annotation=n
      if(n.key){pin.classList.add('j-unsent');pin.classList.toggle('empty',!n.text.trim())}
      if(n.work)pin.dataset.state=n.work.state
      pin.setAttribute('aria-label','查看标注 '+n.number+' · '+n.anchor)
      pin.onmouseenter=pin.onfocus=()=>area.classList.add('inspect')
      pin.onmouseleave=pin.onblur=()=>area.classList.remove('inspect')
      const state=n.key?'草稿':status(n)[1]
      pin.setAttribute('aria-description',state+' · '+(n.text||'待填写'))
      const showTip=()=>{
        if(panel||selecting||!pin.isConnected)return
        const r=pin.getBoundingClientRect(),b=grid.getBoundingClientRect()
        tip.replaceChildren()
        add(tip,'strong','#'+(n.key??n.number)+'　'+state)
        add(tip,'div',n.work?.question&&!n.reply?n.work.question:n.text||'待填写')
        if(n.reply)add(tip,'small',n.reply)
        tip.hidden=false
        tip.style.left=Math.max(8,Math.min(b.width-tip.offsetWidth-8,r.left-b.left-12))+'px'
        tip.style.top=(r.bottom-b.top+tip.offsetHeight+14<b.height?r.bottom-b.top+6:r.top-b.top-tip.offsetHeight-6)+'px'
      }
      for(const event of ['mouseenter','focus'])pin.addEventListener(event,showTip)
      for(const event of ['mouseleave','blur'])pin.addEventListener(event,()=>tip.hidden=true)
      pin.classList.toggle('answered',!!n.reply)
      pin.classList.toggle('active',n===focusNote)
      Object.assign(pin.style,{left:left+'px',top:top+'px'})
    }
  }
  function queueLayout(){
    cancelAnimationFrame(raf)
    raf=requestAnimationFrame(()=>{
      if(!outer.isConnected)return
      drawMark()
      drawPins()
      place()
    })
  }
  const measure=new ResizeObserver(queueLayout)
  for(const node of [screen,frame,rail])measure.observe(node)
  screen.addEventListener('scroll',queueLayout,true)
  function showPanel(which,n=null){
    hideMenu()
    if(which!=='detail'&&resumeMarking){
      resumeMarking=false
      picker.stop();imagePicker.stop()
    }
    if(trace||spoken)draft.removeAttribute('maxlength')
    else draft.maxLength=240
    if(trace)watch.textContent=trace.steps.some(f=>f.region)?replayLabel(trace):'回放操作'
    drawSplit(which)
    watch.hidden=which!=='write'||!trace
    panel=which;focusNote=n;options.hidden=true;settings.setAttribute('aria-expanded','false')
    rail.hidden=!which;rail.dataset.panel=which
    if(which==='write'&&region&&!trace||resumeMarking)continuePicker()
    panelTitle.textContent=which==='write'?'添加标注':which==='detail'?'标注 #'+n.number:'全部标注'
    notesButton.setAttribute('aria-expanded',String(which==='detail'||which==='list'))
    mark.setAttribute('aria-pressed',String(selecting||which==='write'))
    operate.setAttribute('aria-pressed',String(!selecting&&!which))
    if(which&&which!=='write'){rail.tabIndex=-1;rail.focus({preventScroll:true})}
    rail.scrollTop=0
    drawNotes()
    queueLayout()
  }
  function continuePicker(){
    if(agentEditing())return
    // A click dismisses without activating the prototype. A drag draws the next box.
    const activePicker=picture?imagePicker:picker
    activePicker.begin(()=>closePanel(true))
  }
  grid.addEventListener('click',e=>{
    if((panel==='write'&&region||panel==='detail')&&(e.target===grid||e.target===main))closePanel(true)
  })
  function activeNote(){
    return panel==='write'?drafts.get(editing):panel==='detail'?focusNote:null
  }
  function canDelete(n){
    if(!n||readonly)return false
    if(n.key)return drafts.has(n.key)
    return n.discussion&&!n.trace&&!n.origin&&!n.work&&!n.replies?.length&&
      !replyDrafts.has(n.number)&&(send?!!send.authorId&&n.author?.id===send.authorId:n.author===localAuthor)
  }
  const pop=add(outer,'div','','j-note-menu')
  pop.setAttribute('popover','auto')
  pop.setAttribute('role','menu')
  const menuOpen=()=>pop.matches(':popover-open')
  function hideMenu(){if(menuOpen())pop.hidePopover()}
  pop.ontoggle=()=>more.setAttribute('aria-expanded',String(menuOpen()))
  const erase=button(pop,'删除标注',null,'j-erase')
  if(typeof patrolGlyph==='function')erase.prepend(patrolGlyph('trash'))
  erase.setAttribute('role','menuitem')
  function openMenu(n,x,y,right=false){
    if(capture||pending||!canDelete(n))return
    tip.hidden=true
    erase.onclick=()=>{hideMenu();deletePoint(n)}
    if(!menuOpen())pop.showPopover()
    const w=pop.offsetWidth,h=pop.offsetHeight
    pop.style.left=Math.max(6,Math.min(innerWidth-w-6,right?x-w:x))+'px'
    pop.style.top=Math.max(6,y+h+6>innerHeight?y-h-6:y)+'px'
    erase.focus({preventScroll:true})
  }
  outer.addEventListener('contextmenu',e=>{
    if(capture||pending||e.target.closest('textarea,input,select'))return
    let n=e.target.closest('.j-pin,.j-chip,.j-point,.j-comment')?.annotation
    if(!n&&board().contains(e.target)){
      const zones=[...board().querySelectorAll('.j-zone,.j-mark')].reverse()
      const hit=zones.find(z=>{
        const r=z.getBoundingClientRect()
        return e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom
      })
      if(hit)n=hit.annotation??activeNote()
    }
    if(!n&&rail.contains(e.target))n=activeNote()
    if(!n)return
    e.preventDefault()
    openMenu(n,e.clientX,e.clientY)
  })
  async function deletePoint(n){
    if(pending||capture||!canDelete(n))return
    const current=activeNote()===n
    if(n.key)drafts.delete(n.key)
    else{
      if(send){
        pending=true
        try{await send({id,version:p.version,post:n.number,origin:n.version})}
        catch{
          line.textContent=notice.textContent='标注可能已有回复或权限已变化，请刷新后核对。'
          return
        }finally{pending=false}
      }
      notes=notes.filter(t=>t.number!==n.number)
    }
    if(current)closePanel(true)
    else{drawNotes();queueLayout()}
  }
  function closePanel(continueMarking=false){
    if(pending)return
    const again=continueMarking&&(panel==='write'&&!!region&&!trace||resumeMarking)
    const restoreFocus=rail.contains(document.activeElement)
    park()
    if(!drafts.size){
      serial=0
      if(auto)auto.checked=false
    }
    showPanel('')
    if(again)mode(true)
    if(again||restoreFocus)mark.focus({preventScroll:true})
  }
  function compose(){
    if(readonly||capture||pending)return
    mode(false)
    notice.textContent=''
    showPanel('write')
    panelTitle.textContent=trace?'语音澄清':editing?'标注 '+editing:'添加意见'
    place()
    draft.focus({preventScroll:true})
    if(rail.getBoundingClientRect().bottom>innerHeight||rail.getBoundingClientRect().top<0)rail.scrollIntoView({block:'nearest'})
  }
  function openNote(n){
    if(capture||pending)return
    const resume=selecting||!!region||resumeMarking
    if(selecting)mode(false)
    if(panel==='write')closePanel()
    resumeMarking=resume
    showPanel('detail',n)
    place()
    if(rail.getBoundingClientRect().bottom>innerHeight)rail.scrollIntoView({block:'nearest'})
  }
  function toggleNotes(){
    if(capture||pending)return
    mode(false)
    if(panel==='list'||panel==='detail')return closePanel()
    park()
    showPanel('list')
  }
  let more=sourceButton(top,'…',()=>{
    if(menuOpen()){hideMenu();return}
    const r=more.getBoundingClientRect()
    openMenu(activeNote(),r.right,r.bottom+4,true)
  },'j-more')
  more.title='标注操作'
  more.setAttribute('aria-label',more.title)
  more.setAttribute('aria-haspopup','menu')
  let dismiss=sourceButton(top,'×',()=>closePanel(true),'j-x')
  dismiss.setAttribute('aria-label','关闭标注')
  const addPage=button(rail,'写整页意见',compose,'j-new')
  addPage.hidden=readonly
  rail.insertBefore(controlSlot(addPage),notesArea)
  const showAll=button(rail,'查看全部标注',()=>showPanel('list'),'j-clear')
  const visibility=button(rail,'隐藏标记',()=>{
    showPins=!showPins
    visibility.textContent=showPins?'隐藏标记':'显示标记'
    drawPins()
  },'j-light')
  outer.addEventListener('keydown',e=>{
    if(e.isComposing||outer.querySelector('dialog[open]'))return
    if(capture)return
    if(e.key==='Escape'){
      e.preventDefault()
      if(menuOpen()){hideMenu();more.focus({preventScroll:true});return}
      if(selecting)mode(false)
      else closePanel(true)
    }
    if(e.key==='Enter'&&!e.repeat&&e.target===draft&&(e.ctrlKey||e.metaKey||(spoken&&!e.shiftKey&&!e.altKey))){
      e.preventDefault()
      if(!save.disabled)submit()
    }
  })
  outer.startMany=()=>{if(!capture&&!readonly)startMany()}
  if(!window.patrolMarkKey){
    window.patrolMarkKey=true
    // Track only narration started by this physical key. A mouse-started
    // recording must survive unrelated key releases and auto-repeat.
    let heldTalk,talkTimer
    const releaseTalk=()=>{
      clearTimeout(talkTimer)
      const button=heldTalk
      heldTalk=null
      if(button?.isConnected&&button.getAttribute('aria-pressed')==='true'&&!button.disabled)button.click()
    }
    window.addEventListener('keyup',e=>{if(e.code==='AltRight')releaseTalk()},true)
    window.addEventListener('blur',releaseTalk)
    document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseTalk()})
    document.addEventListener('keydown',e=>{
      if(e.defaultPrevented||e.repeat||e.isComposing||e.keyCode===229||e.ctrlKey||e.metaKey||
        document.querySelector('dialog[open],.ant-select-dropdown:not(.ant-select-dropdown-hidden)')||
        [...document.querySelectorAll('.ant-modal-wrap,.ant-popover:not(.ant-popover-hidden),.ant-dropdown:not(.ant-dropdown-hidden)')].some(n=>n.getClientRects().length))return
      const typing=e.target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=combobox]')
      const active=(!typing&&document.querySelector('.journey:hover')||e.target.closest('.journey'))??
        (document.querySelectorAll('.journey').length===1?document.querySelector('.journey'):null)
      if(!active||active.classList.contains('read-preview'))return
      // Route right Alt back to the open editor after the user clicks on the prototype.
      const editor=active.querySelector('.bs-side')
      if(editor&&['KeyC','KeyZ','AltRight'].includes(e.code)){
        if(!typing&&!e.shiftKey&&e.code==='AltRight'&&!e.getModifierState?.('AltGraph')){
          const prompt=editor.querySelector('.cp textarea')
          if(prompt){
            e.preventDefault()
            prompt.dispatchEvent(new CustomEvent('patrol:dictate',{bubbles:true}))
          }
        }
        return
      }
      if(active.querySelector('.bs-overview')){
        if(!typing&&e.code==='Digit0')active.querySelector('.canvas-fit')?.click()
        if(!typing&&e.code==='Space'&&!e.target.closest('button,summary,a,[role=button]')){
          e.preventDefault()
          active.classList.add('space-pan')
        }
        return
      }
      const canSpeak=active.classList.contains('can-speak')
      if(e.code==='AltRight'&&canSpeak&&!editor&&!typing&&!e.shiftKey&&!e.getModifierState?.('AltGraph')){
        const button=active.querySelector('.talk-flow')
        if(!button||button.hidden||button.disabled||!button.getClientRects().length)return
        e.preventDefault()
        if(button.getAttribute('aria-pressed')!=='true'){
          talkTimer=setTimeout(()=>{
            if(!button.isConnected||button.disabled||button.getAttribute('aria-pressed')==='true'||
               !button.getClientRects().length||active.querySelector('.bs-side')||
               document.activeElement?.matches('input,textarea,[contenteditable]')||
               document.querySelector('dialog[open],.ant-modal-wrap:not([style*="display: none"])'))return
            button.click()
            if(button.getAttribute('aria-pressed')==='true')heldTalk=button
          },220)
        }
        return
      }
      // Shortcuts invoke the same controls as pointer clicks, even during narration.
      if(!typing&&(!e.altKey||heldTalk)&&!e.shiftKey){
        const tool={KeyZ:'.cv-operate',KeyC:'.j-annotate'}[e.code]
        if(tool){
          const button=active.querySelector(tool)
          if(button&&!button.hidden&&!button.disabled){e.preventDefault();button.click()}
          return
        }
      }
      if(active.classList.contains('narrating')){
        if(e.key==='Escape'&&active.classList.contains('marking')){
          e.preventDefault();active.querySelector('.cv-operate').click()
        }
        return
      }
      let action
      if(!typing&&!e.altKey){
        if(e.code==='KeyC'&&e.shiftKey){e.preventDefault();active.startMany();return}
        if(e.code==='Digit0')action='.canvas-fit'
        if(e.code==='Space'&&(!e.target.closest('button,summary,a')||active.querySelector('.j-grid:hover'))){
          e.preventDefault()
          active.classList.add('space-pan')
        }
      }
      if(action){e.preventDefault();active.querySelector(action)?.click()}
    })
    const clear=()=>document.querySelectorAll('.space-pan').forEach(el=>el.classList.remove('space-pan'))
    window.addEventListener('keyup',e=>{if(e.code==='Space')clear()})
    window.addEventListener('blur',clear)
  }

  outer.classList.toggle('can-speak',product)
  outer.classList.toggle('read-preview',readonly)
  // Page narration has its own microphone. Never disable the prototype during capture.
  const flowBar=add(outer,'div','','trace-bar')
  flowBar.hidden=true
  const transcriptHead=add(flowBar,'div','','trace-title')
  add(transcriptHead,'strong','实时转写')
  const liveStep=add(transcriptHead,'time')
  const audioControls=add(flowBar,'div','','trace-audio')
  const audioStatus=add(audioControls,'small')
  const caption=add(flowBar,'div','','trace-caption-live')
  caption.tabIndex=0
  caption.setAttribute('aria-label','转写与标注时间线')
  const traceActions=add(flowBar,'div','','trace-tools')
  const undoMark=button(traceActions,'撤销标注',()=>{
    if(!capture||capture.waiting)return
    const i=capture.steps.findLastIndex(t=>t.event==='mark')
    if(i<0)return
    capture.steps.splice(i,1)
    caption.querySelector('.trace-mention:last-of-type')?.remove()
    capture.count--
    tick();queueLayout()
  },'j-light')
  button(traceActions,'取消讲解',()=>stopCapture(true),'j-light')
  function timestamp(ms){
    const seconds=Math.floor(ms/1000)
    const clock=[Math.floor(seconds/60)%60,seconds%60]
    if(seconds>=3600)clock.unshift(Math.floor(seconds/3600))
    return clock.map(n=>String(n).padStart(2,'0')).join(':')
  }
  function timeline(text,ms,index){
    const follow=caption.scrollHeight-caption.scrollTop-caption.clientHeight<28
    const row=document.createElement(index?'aside':'p')
    row.dataset.ms=ms
    if(index)row.className='trace-mention'
    const stamp=add(row,'time',timestamp(ms))
    if(index)stamp.textContent+='　#'+index
    add(row,'span',text)
    // ASR often completes after later marks have already appeared.
    let after=caption.lastElementChild
    if(after?.classList.contains('trace-interim'))after=after.previousElementSibling
    while(after&&Number(after.dataset.ms)>ms)after=after.previousElementSibling
    if(after)after.after(row)
    else caption.prepend(row)
    if(follow)caption.scrollTop=caption.scrollHeight
  }
  function elapsed(){return Math.round(performance.now()-capture.start)}
  function tick(){
    if(!capture||capture.waiting)return
    liveStep.textContent=timestamp(elapsed())
    undoMark.title='撤销第 '+capture.count+' 处标注'
    undoMark.hidden=!capture.count
  }
  function snap(event,action){
    if(!capture||capture.waiting)return
    const {steps}=capture,pg=page()
    const query=s.filters.get(pg.id)?.trim().toLowerCase()??''
    const frame={
      page:s.id,event,...(device==='mobile'?{device}:{}),ms:steps.length?elapsed():0,
      selected:pages.map(t=>[...(s.selected.get(t.id)??[])]),
      visible:(pg.rows??[]).flatMap((r,i)=>r.join(' ').toLowerCase().includes(query)?[i]:[]),
      choices:pages.flatMap(t=>t.inputs??[]).filter(f=>f.options).map(f=>f.options.indexOf(s.values.get(f.label))),
      phase:s.phase,attempt:s.attempt,files:records.length,downloads:records[0]?.downloads??0,
      error:!!message.textContent&&event==='click'&&!s.message.startsWith('已模拟')
    }
    if(event==='click')frame.action=action
    if(event==='mark'){
      frame.region=action
      const scroll=screen.querySelector('.j-scroll')?.scrollLeft
      if(scroll)frame.scroll=Math.round(scroll)
      capture.count++
      timeline((action.point?'点标注':'框选')+' · '+(action.targets[0]??pg.title),frame.ms,capture.count)
    }
    if(['filter','input'].includes(event)&&steps.at(-1)?.event===event)steps.pop()
    steps.push(frame)
    tick()
  }
  function startCapture(){
    if(!product||pending||capture||agentEditing())return
    if(picture){line.textContent='请先回到交互原型。';return}
    closePanel()
    points.inert=tray.inert=refs.inert=true
    const session=capture={steps:[],timing:[],count:0,start:performance.now(),clock:setInterval(tick,500)}
    caption.replaceChildren()
    session.compact=outer.classList.contains('compact')
    if(session.compact)outer.canvas?.collapse(false)
    flowBar.hidden=false
    outer.classList.add('narrating')
    outer.canvas?.setNarrating?.(true)
    undoMark.disabled=false
    talk.title='结束录制并核对讲解内容'
    talk.setAttribute('aria-label','结束澄清')
    talk.lastChild.textContent='结束澄清'
    talk.setAttribute('aria-pressed','true')
    snap('start')
    const interim=document.createElement('div')
    interim.className='trace-interim'
    session.mic=narrateFlow(send,(text,last,offline,partial)=>{
      if(session!==capture)return
      audioStatus.textContent=text
      if(partial){
        const follow=caption.scrollHeight-caption.scrollTop-caption.clientHeight<28
        interim.textContent=partial
        caption.append(interim)
        if(follow)caption.scrollTop=caption.scrollHeight
      }else interim.remove()
      caption.dataset.hint=offline?'结束后请补写讲解。':'边操作边讲解，停顿时分段。'
    },(text,ms)=>{
      if(session===capture){session.timing.push({text,ms});timeline(text,ms)}
    })
  }
  async function stopCapture(cancel){
    if(!capture)return
    const session=capture
    mode(false)
    clearInterval(session.clock)
    if(cancel){
      capture=null;session.mic?.cancel();resetCapture(session);return
    }
    if(session.waiting)return
    snap('end')
    session.waiting=true
    undoMark.disabled=mark.disabled=true
    talk.disabled=true
    const result=await session.mic.stop()
    if(session===capture&&result)finishCapture(result)
  }
  function resetCapture(session){
    if(session.compact)outer.canvas?.collapse(true)
    caption.replaceChildren()
    points.inert=tray.inert=refs.inert=false
    flowBar.hidden=true;outer.classList.remove('narrating')
    outer.canvas?.setNarrating?.(false)
    talk.disabled=mark.disabled=false
    queueLayout()
    talk.title='按住右 Alt 讲解，松开后校对。也可点击开始，再点击结束。'
    talk.setAttribute('aria-label','语音澄清')
    talk.lastChild.textContent='语音澄清'
    talk.setAttribute('aria-pressed','false')
  }
  function finishCapture({text,lost}){
    const {steps,timing}=capture
    resetCapture(capture);capture=null
    trace={steps,pages,timing,divide:!send||!!send.owner&&(send.engine==='live'||send.portal)&&!drafts.size}
    draft.removeAttribute('maxlength')
    setDraft(text)
    spoken=!!draft.value
    if(auto)auto.checked=!drafts.size
    target.value=pages.find(pg=>pg.id===steps[0].page).title
    remember()
    compose()
    notice.textContent=(!spoken?'已记录操作，未取得转写。请补写说明。':lost?
      lost+' 段未转写，请按时间标记补充后再提交。':'请校对讲解和回放，再提交。')
  }
  const watch=button(rail,'回放操作',()=>playTrace(outer,{trace,version:p.version,text:draft.value},add,button,renderReplay),'trace-watch')
  rail.insertBefore(controlSlot(watch),draft)
  const split=add(rail,'section','','voice-parts')
  rail.insertBefore(split,draft.nextSibling)
  split.hidden=true
  function drawSplit(which){
    split.hidden=true
    if(controls)split.querySelector('.jc-parts')?.remove()
    else split.replaceChildren()
    if(autoLabel)autoLabel.hidden=false
    if(assign)assign.hidden=false
    if(which!=='write'||!trace||send&&!send.owner)return
    const text=draft.value.trim()
    if(trace.script!==text){
      trace.script=text
      trace.parts=planVoice(text,trace.steps,trace.timing)
    }
    if(!trace.parts.length)return
    split.hidden=false
    if(autoLabel)autoLabel.hidden=true
    if(assign)assign.hidden=true
    if(controls){
      const marks=trace.steps.filter(t=>t.region)
      const items=trace.parts.map(part=>{
        const f=marks[part.mark-1]??trace.steps[0]
        const pg=pages.find(t=>t.id===f.page)
        return {part,name:f.region?.targets.join('、')||pg.title,title:pg.title+' · '+timestamp(f.ms)}
      })
      controls.voiceSplit(add(split,'div','','jc-parts'),{
        items,divide:trace.divide,
        roles:['product','front','back','ui'].map(value=>({value,label:roleNames[value]})),
        infer(text){
          const key=routeVoice(text)
          return !text?'待核对':key?'自动 · '+roleNames[key]:send?.personalModel?'模型分工':'自动 · 产品'
        },
        toggle(v){trace.divide=v;drawSplit('write');deliveryHint();queueLayout()}
      })
      return
    }
    const toggle=add(split,'label','','split-toggle')
    const checkbox=add(toggle,'input')
    checkbox.type='checkbox';checkbox.checked=trace.divide
    add(toggle,'strong','拆成 '+trace.parts.length+' 个澄清点')
    add(toggle,'small',trace.divide?'独立推进':'仅发讨论')
    checkbox.onchange=()=>{
      trace.divide=checkbox.checked
      drawSplit('write');deliveryHint();queueLayout()
    }
    if(!trace.divide)return
    if(trace.parts.length>120){add(split,'small','点数超出原型容量，可取消拆分并保留原讲解。');return}
    const list=add(split,'div','','split-list')
    const marks=trace.steps.filter(t=>t.region)
    for(const [i,part] of trace.parts.entries()){
      const f=marks[part.mark-1]??trace.steps[0]
      const pg=pages.find(t=>t.id===f.page)
      const row=add(list,'div','','split-row')
      const name=f.region?.targets.join('、')||pg.title
      const label=add(row,'strong','#'+(i+1)+'　'+name)
      label.title=pg.title+' · '+timestamp(f.ms)
      const role=add(row,'select')
      role.setAttribute('aria-label','第 '+(i+1)+' 处分工')
      const inferred=add(role,'option')
      inferred.value='auto'
      for(const key of ['product','front','back','ui'])add(role,'option',roleNames[key]).value=key
      const entry=add(row,'textarea')
      entry.rows=1;entry.value=part.text
      entry.setAttribute('aria-label','第 '+(i+1)+' 处意见')
      entry.placeholder='未对应到原话，留给产品核对'
      const update=()=>{
        entry.style.height='auto'
        entry.style.height=Math.min(100,Math.max(36,entry.scrollHeight+2))+'px'
        const key=routeVoice(part.text)
        inferred.textContent=!part.text?'待核对':key?'自动 · '+roleNames[key]:send?.personalModel?'模型分工':'自动 · 产品'
        role.disabled=!part.text
        role.value=part.text?part.to:'auto'
        row.classList.toggle('unmatched',!part.text)
      }
      role.onchange=()=>{part.to=role.value}
      entry.oninput=()=>{part.text=entry.value.trim();update()}
      update()
    }
    add(split,'small','修改讲解会重新拆分。')
  }
  watch.hidden=true
  outer.cancelSpeech=()=>{
    window.removeEventListener('beforeunload',guardChanges)
    outer.disposeStudio?.();measure.disconnect()
    stopCapture(true);outer.querySelector('dialog[open]')?.close()
    controls?.dispose();outer.canvas?.dispose?.();liveEditor?.dispose?.()
  }
  const walkBusy=()=>!!capture||pending||picker.dragging()||imagePicker.dragging()
  const walkDirty=()=>!!(replyDrafts.size||drafts.size||answers.size)
  outer.hasUnsaved=()=>{
    const layer=outer.navigation?.()
    return walkBusy()||walkDirty()||!!layer?.dirty||!!layer?.busy
  }
  function guardChanges(event){
    if(!outer.isConnected)return
    const layer=outer.navigation?.()
    if(!walkBusy()&&!walkDirty()&&!layer?.dirty)return
    event.preventDefault()
    event.returnValue=true
  }
  if(!readonly)window.addEventListener('beforeunload',guardChanges)
  outer.busy=()=>!!outer.querySelector('dialog[open]')||outer.hasUnsaved()
  outer.canRefresh=()=>!outer.agentDraft?.()&&!capture&&!replyDrafts.size&&!outer.querySelector('dialog[open]')&&!pending&&!picker.dragging()&&!imagePicker.dragging()&&!retarget&&!!drafts.size&&!answers.size
  outer.pageId=()=>s.id
  outer.position=()=>({device,art:outer.boardPositions?.(),s:structuredClone(s),automatic:auto?.checked,pointsOpen:points.open,canvas:outer.canvas?.state(),drafts:[...drafts],pages,serial})
  outer.restore=prior=>{
    const known=k=>pages.find(pg=>pg.id===k)
    if(!prior)return
    outer.restoreBoards?.(prior.art)
    if(prior.device)switchDevice(prior.device,true)
    if(prior.drafts?.length){
      serial=prior.serial
      for(const [k,n] of prior.drafts){
        const pg=known(n.page)
        const unchanged=pg&&JSON.stringify(pg)===JSON.stringify(prior.pages.find(t=>t.id===n.page))
        if(!unchanged||n.region?.image||n.trace&&n.version!==p.version)n.recheck=true
        drafts.set(k,{...n,version:p.version})
      }
      drawNotes()
    }
    outer.canvas?.restore(prior.canvas)
    if(!known(prior.s.id))return
    if(auto&&prior.automatic!==undefined)auto.checked=prior.automatic
    points.open=!!prior.pointsOpen
    const before=prior.s
    s.id=before.id;s.stack=before.stack.filter(known)
    s.route=[page().title+'（新版复看）']
    s.phase=before.phase;s.attempt=before.attempt
    for(const pg of pages)for(const f of pg.inputs??[]){
      const v=before.values.get(f.label)
      if(v!==undefined&&(!f.options||f.options.includes(v)))s.values.set(f.label,v)
    }
    // A revised list may reorder the rows. Never transfer a selection by index.
    render()
    notice.textContent='已切到 v'+p.version+'，请核对修改。列表勾选和历史已重置。'
  }
  function locate(n){
    if(pending||capture)return
    if(n.region&&!n.region.image&&device!==(n.region.device??'pc')&&!switchDevice(n.region.device??'pc'))return
    if(!switchPicture(anchored(n)?n.region?.image??null:null))return
    if(n.page!==s.id){
      if(!pages.some(t=>t.id===n.page)){notice.textContent='此页已移除，请查看旧版。';return}
      s.stack.push(s.id);s.id=n.page;s.message='';s.route.push('复看 '+page().title)
      render()
    }
    if(!anchored(n))notice.textContent='已定位同名页面。旧选区只属于 v'+n.version+'，请核对新版。'
    else if(n.region){
      if(!pointBox(n.region)){line.textContent='当前未显示该位置，请核对筛选或横向滚动后再查看。';return}
      openNote(n)
    }
    if(!anchored(n)){line.textContent=notice.textContent;closePanel()}
    outer.canvas?.fit()
  }
  const page=()=>pages.find(t=>t.id===s.id)
  const trail=()=>s.route.slice(-8).join(' → ').slice(-390)
  const selected=()=>[...s.selected].flatMap(([key,set])=>{
    const rows=pages.find(t=>t.id===key).rows
    return [...set].map(i=>rows[i][0])
  })
  function reset(keep){
    if(!keep)records=[]
    s={id:pages[0].id,selected:new Map(),values:new Map(),filters:new Map(),route:[pages[0].title],stack:[],attempt:0,phase:'',message:''}
    for(const pg of pages)for(const f of pg.inputs??[])s.values.set(f.label,f.initial??f.options?.[0]??'')
    render()
  }

  draft.oninput=()=>{if(!draft.value)spoken=false;remember();drawSplit(panel);queueLayout()}
  target.onchange=()=>{region=null;remember();drawMark()}
  function feedback(){
    const pg=page()
    here.textContent='当前页 · '+pg.title
    target.replaceChildren()
    const option=(label,value)=>{add(target,'option',label).value=value}
    option('整页 · '+pg.title,pg.title)
    for(const f of pg.fields??[])option('列 · '+f,f)
    for(const f of pg.inputs??[])option('字段 · '+f.label,f.label)
    if(!starterReset(pg))for(const a of pg.actions)option('按钮 · '+a.label,a.label)
    park()
    mode(false)
    notice.textContent=''
    drawNotes()
  }
  const replyDrafts=new Map()
  function authorHeading(container,floor,author){
    const line=add(container,'small',floor+' 楼　'+author.name)
    if(!author.roles.length)return
    const badge=add(line,'span',' · '+(author.roles.length>1?author.roles.length+' 个角色':roleNames[author.roles[0]]??author.roles[0]))
    if(author.roles.length>1){
      badge.tabIndex=0
      badge.setAttribute('aria-label',authorLine(author))
      badge.title=authorLine(author)
      badge.style.cursor='help'
    }
  }
  const authorLine=a=>a.name+' · '+a.roles.map(r=>roleNames[r]??r).join(' / ')
  function replayLabel(t){
    const count=t.steps.filter(f=>f.region).length
    return '回放操作 · '+(t.steps.length-2-count)+' 步'+(count?' · '+count+' 处标注':'')
  }
  function conversation(card,n){
    if(n.origin){
      const parent=notes.find(t=>t.number===n.origin.parent)
      if(parent?.trace)button(card,'原讲解 · 第 '+n.origin.part+' 处',()=>playTrace(outer,parent,add,button,renderReplay,n.origin.mark),'trace-watch')
    }
    if(n.trace){
      const children=notes.filter(t=>t.origin?.parent===n.number)
      if(children.length)for(const child of children){
        button(card,'#'+child.number+' · '+child.anchor+' · '+status(child)[1],()=>openNote(child),'j-clear')
      }
    }
    if(n.trace)button(card,replayLabel(n.trace),()=>playTrace(outer,n,add,button,renderReplay),'trace-watch')
    if(panel!=='detail'){
      button(card,'打开讨论 · '+(n.replies?.length??0)+' 条回复',()=>openNote(n),'j-clear')
      return
    }
    for(const [i,r] of (n.replies??[]).entries()){
      const row=add(card,'div','','post-row')
      authorHeading(row,i+2,r.author)
      add(row,'div',r.text)
    }
    if(readonly)return
    const composer=add(card,'div','','post-compose')
    const editor=outer.canvas?.replyEditor?.(composer,replyDrafts.get(n.number)?.text??'')
    const input=editor?.input??add(composer,'textarea')
    input.rows=2;input.maxLength=240;input.placeholder='回复这条标注…'
    input.setAttribute('aria-label','回复标注 '+n.number)
    input.value=replyDrafts.get(n.number)?.text??''
    const error=add(composer,'small')
    const post=editor?.post??button(composer,'回复',null,'j-primary')
    post.onclick=async()=>{
      if(pending||capture)return
      const entry=replyDrafts.get(n.number)
      if(!entry?.text.trim()){input.focus();return}
      pending=true;input.readOnly=post.disabled=true
      try{
        if(send){
          const out=await send({id,version:p.version,parent:n.number,origin:n.version,key:entry.key,text:entry.text.trim()})
          Object.assign(n,out.note)
        }else (n.replies??=[]).push({text:entry.text.trim(),author:localAuthor})
        replyDrafts.delete(n.number)
        drawNotes();rail.scrollTop=rail.scrollHeight
      }catch{error.textContent='未发送，草稿已保留。请核对版本和权限。'}
      finally{pending=false;input.readOnly=post.disabled=false}
    }
    input.oninput=()=>input.value.trim()?replyDrafts.set(n.number,{text:input.value,key:crypto.randomUUID?.()??Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')}):replyDrafts.delete(n.number)
    input.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.isComposing){e.preventDefault();post.click()}}
  }
  function drawNotes(){
    deliveryHint()
    hint.textContent=spoken?'Enter 提交 · Shift + Enter 换行':'Ctrl / ⌘ + Enter 提交'
    drawTray()
    drawPoints()
    const states={queued:'意见已保存，等待改稿',editing:'正在修改原型，完成后自动更新',failed:'改稿未完成。可补充说明或重试。',clarify:'请在意见下补充具体改法，例如“改成导出告警”。',outdated:'版本、授权或依据已变，请核对后重新定位。'}
    progress.textContent=job?.question?('#'+job.questionNo+' · '+job.question):states[job?.state]||''
    const task=job?.state
    line.replaceChildren()
    const recent=notes.filter(n=>n.handledVersion===p.version&&n.reply)
    if(!progress.textContent&&recent.length&&!drafts.size&&!panel&&!selecting){
      add(line,'span','v'+p.version+' · 本版新增 '+recent.length+' 条回复')
      button(line,'查看回复',()=>{if(!pending&&!selecting&&!drafts.size)showPanel('list')},'j-clear')
    }
    if(progress.textContent){
      add(line,'span',progress.textContent)
      if(['clarify','failed'].includes(task))button(line,job.question?'回答这处':'补充或重试',()=>{
        const note=notes.find(n=>n.number===job.questionNo)
        if(note?.region)locate(note)
        if(note&&focusNote?.number!==note.number)openNote(note)
        if(panel!=='detail')showPanel('list')
        const input=rail.querySelector('.j-answer')
        if(input){input.focus();input.scrollIntoView({block:'nearest'})}
      },'j-clear')
    }
    outer.canvas?.clearReply?.()
    notesArea.replaceChildren()
    const unsaved=drafts.size
    badge.textContent=notes.length+' 条'+(unsaved?' · '+unsaved+' 草稿':'')
    notesButton.textContent=notes.length?'全部标注':'写整页标注'
    notesButton.hidden=readonly&&!notes.length
    drawPins()
    for(const n of [...notes].reverse()){
      if(panel==='detail'&&n.number!==focusNote.number)continue
      const card=add(notesArea,'div','','j-comment')
      card.annotation=n
      add(card,'strong','#'+n.number+' · '+n.title+(n.anchor!==n.title?' / '+n.anchor:''))
      if(n.region&&panel!=='detail'){
        add(card,'small','框选 · '+(formatLabel(n.region))+'  '+n.region.box.map(v=>Math.round(v/100)+'%').join(' '))
        button(card,anchored(n)?'查看位置':'复看新版',()=>locate(n),'j-clear')
      }
      if(n.author)authorHeading(card,1,n.author)
      add(card,'div',(n.voice?'语音 · ':'')+n.text)
      add(card,'small','v'+n.version+' · '+n.path)
      if(n.work){
        const thread=add(card,'div','','j-thread')
        add(thread,'div',n.title+' · '+status(n)[1])
        for(const e of n.work.thread??[]){
          if(e.state==='done'||(e.state==='question'&&e.text===n.work.question))continue
          const who=roleNames[e.role]+(e.to?' → '+roleNames[e.to]:'')
          add(thread,'div',who+' · '+(e.to&&n.text===e.text?'核对这一处':e.text)+(e.source?' · '+e.source:''))
        }
      }
      for(const [i,text] of (n.work?[]:n.details??[]).entries()){
        if(n.clarifications?.[i])add(card,'small','追问 · '+n.clarifications[i].question)
        add(card,'div','补充 · '+text)
      }
      if(n.reply)add(card,'small','处理说明 · '+n.reply)
      else if(send?.owner&&(n.work?.state==='question'||(!n.work&&job?.numbers.includes(n.number)&&['failed','clarify'].includes(job.state)))){
        const question=n.work?.question??job?.question
        if(question)add(card,'div',question,'j-progress')
        const input=controls?.answer(card,{defaultValue:answers.get(n.number)??'',rows:2,maxLength:240})??add(card,'textarea','','j-answer')
        input.rows=2;input.maxLength=240
        input.value=answers.get(n.number)??''
        input.placeholder=question?'只回答这处问题':'补充改法，留空重试'
        input.setAttribute('aria-label','补充意见 '+n.number)
        input.oninput=()=>input.value.trim()?answers.set(n.number,input.value):answers.delete(n.number)
        button(card,question?'发送回答':'补充或重试',async()=>{
          if(pending)return
          const detail=input.value.trim()
          if(question&&!detail){input.focus();return}
          let closeAfter=false
          pending=true;input.readOnly=true
          try{
            const out=await send({id,version:p.version,retry:n.number,questionSeq:n.work?.seq,detail:detail.trim()})
            answers.delete(n.number);job=out.edit;Object.assign(n,out.note);drawNotes();closeAfter=true
          }catch{notice.textContent='未能重新提交，请检查版本、授权和字数。'}
          finally{pending=false;input.readOnly=false;if(closeAfter)closePanel()}
        },'j-clear')
      }
      conversation(card,n)
    }
    download.disabled=!notes.length&&!drafts.size
  }
  async function submit(){
    if(readonly||capture||pending)return
    const continueAfter=selecting||!!region&&!trace
    if(selecting)mode(false)
    const list=[...drafts.values()].filter(n=>n.text.trim())
    if(!list.length){draft.focus();notice.textContent='先写下你的想法。';return}
    for(const n of list){
      if(n.recheck){editPoint(n);return}
      if((n.trace||n.spoken)&&n.text.includes('【待补 ')){
        editPoint(n);notice.textContent='请先校对待补的时间段，补充或移除标记。';return
      }
      if(!n.trace&&!n.region&&n.anchor===n.title&&/这[里个块]|那[里个块]|此处/.test(n.text)){
        editPoint(n)
        notice.textContent='你指的是哪里？请选择具体控件或重新框选。'
        return
      }
    }
    if(picture&&!region&&editing){notice.textContent='请先在参考图上框选。';return}
    if(list.some(t=>t.trace?.divide&&t.trace.parts?.length>120)){
      notice.textContent='本版单个原型最多保留 120 处协作点。请分开走查或只保存讨论。';return
    }
    // One gesture, but discussion, agent work and recordings have different Hub contracts.
    const groups=new Map()
    for(const n of list){
      let kind='discussion'
      if(n.trace?.parts?.length>=2)kind=n.trace.divide?'split':'discussion'
      else if(n.automatic)kind=(send?.engine==='live'||send?.portal&&n.to!=='local')?'collaboration':'edit'
      if(!groups.has(kind))groups.set(kind,[])
      groups.get(kind).push(n)
    }
    const saved=[]
    pending=true;mark.disabled=target.disabled=screen.inert=true
    rail.inert=true;drawTray();drawMark()
    try{
      for(const [kind,group] of groups){
        const limit=kind==='split'?1:kind==='edit'?8:120
        for(let i=0;i<group.length;i+=limit)saved.push(...await sendBatch(kind,group.slice(i,i+limit)))
      }
      if(!drafts.size)serial=0
      if(drafts.get(editing)?.batch)editing=null
      park();showPanel('')
      if(send&&window.PatrolUI?.notify)window.PatrolUI.notify('已提交 '+list.length+' 处标注')
      else if(!progress.textContent)line.textContent=send?'已提交 '+list.length+' 处':'已记下 '+saved.length+' 处 · 仅本页暂存，离开前请从「全部标注」导出。'
    }catch(e){
      if(editing&&!drafts.has(editing)){park();showPanel('')}
      const reason=e.message==='invalid_split'?'请核对讲解分工。':e.message==='edit_busy'?'上一组仍在处理。':['stale_visual','stale_section'].includes(e.message)?'版本已变化，请核对。':'请检查权限或网络。'
      drawNotes()
      notice.textContent=line.textContent=(saved.length?'部分已提交，':'')+'未完成的草稿已保留。'+reason
    }finally{
      pending=false;rail.inert=mark.disabled=screen.inert=false
      mode(continueAfter&&!panel)
    }
  }
  async function sendBatch(kind,list){
    const items=list.map(n=>{
      const item={id,version:p.version,page:n.page,anchor:n.anchor,path:n.path,text:(n.trace||n.spoken?n.text.replace(/[\r\n\t]+/g,' '):n.text).trim()}
      if(n.trace)item.steps=n.trace.steps
      if(n.to)item.to=n.to
      if(n.region||n.spoken||n.trace)item.context={...(n.region?{region:n.region}:{}),...(n.spoken||n.trace?{voice:true}:{})}
      return item
    })
    const data=items.length===1?items[0]:{id,version:p.version,items}
    if(kind==='split'){
      data.automatic=true
      data.parts=list[0].trace.parts
    }else if(kind==='discussion')data.discuss=true
    else{
      data.automatic=true
      if(send?.portal&&send.engine!=='live')data.collaborate=kind==='collaboration'
    }
    const out=send?await send(data):null
    const saved=out?(out.notes??[out.note]):items.map((item,i)=>({...item,...item.context,author:localAuthor,trace:list[i].trace,discussion:true,title:list[i].title,number:++localNumber}))
    if(!out&&data.parts){
      const parent=saved[0],marks=data.steps.filter(t=>t.region)
      for(const [i,part] of data.parts.entries()){
        const step=marks[part.mark-1]??data.steps[0]
        const pg=pages.find(t=>t.id===step.page)
        const role=part.to==='auto'?routeVoice(part.text)??'product':part.to
        saved.push({number:++localNumber,origin:{parent:parent.number,part:i+1,mark:part.mark},
          author:localAuthor,text:part.text||'待结合原讲解核对',voice:true,title:pg.title,anchor:step.region?.targets[0]??pg.title,
          page:pg.id,path:data.path,version:p.version,region:step.region,discussion:true,demoRole:role})
      }
    }
    job=out?.edit??job
    for(const n of saved)if(!notes.some(t=>t.number===n.number))notes.push(n)
    for(const n of list)drafts.delete(n.key)
    return saved
  }
  function exportNotes(){
    const lines=['# '+id+' · '+p.title+' · 原型走查意见','']
    for(const n of [...notes,...drafts.values()])lines.push('## '+n.number+' · v'+n.version+' · '+n.title+' / '+n.anchor,'','路径　'+n.path,n.region?(n.region.point?'点标注　':'框选　')+JSON.stringify(n.region):'',
      ...(n.trace?.steps.filter(t=>t.region).map((t,i)=>'#'+(i+1)+' · '+t.ms+' ms · '+t.page+' · '+JSON.stringify(t.region))??[]),n.voice?'来源　语音草稿，可经文字校对':'','','意见　'+[n.text,...(n.details??[])].join(' · 补充 '),'',n.reply?'处理　'+n.reply:'','')
    for(const n of notes)for(const [i,r] of (n.replies??[]).entries())lines.push('#'+n.number+' · '+(i+2)+' 楼　'+authorLine(r.author)+'　'+r.text,'')
    const link=add(outer,'a')
    link.download=id+'-v'+p.version+'-feedback.md'
    link.href=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/markdown;charset=utf-8'}))
    link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }
  function starterReset(pg){
    const [action]=pg.actions
    return /^step\d+$/.test(pg.id)&&pg.elements?.some(e=>e.id==='extra-brief')&&pg.actions.length===1&&
      action.op==='restart'&&action.label==='重新演练'
  }
  function move(a){
    const pg=page()
    const fail=text=>{s.message=text;message.textContent=text}
    if(a.op==='back'&&!s.stack.length)return fail('已经在起点。')
    if(a.op==='restart'||a.op==='again'){reset(a.op==='again');return}
    if(a.op==='download'){
      if(!records.length)return fail('还没有生成可用记录。')
      records[0].downloads++;s.route.push(a.label);s.message='已模拟下载，共 '+records[0].downloads+' 次。没有生成真实文件。'
      render();return
    }
    if(a.op!=='back'){
      const opensDialog=a.op==='next'&&pages.find(t=>t.id===a.to)?.presentation==='dialog'
      if(!opensDialog){
        if(pg.type==='list'&&!s.selected.get(pg.id)?.size)return fail('请先勾选至少一条记录。')
        for(const f of pg.inputs??[])if(f.required&&!s.values.get(f.label).trim())return fail('请填写'+f.label+'。')
      }
      s.stack.push(pg.id)
    }
    s.message=''
    if(a.op==='submit'||a.op==='retry'){s.phase='处理中';s.attempt++}
    if(a.op==='fail')s.phase='失败'
    if(a.op==='finish'){
      s.phase='成功'
      records.unshift({name:[...s.values.values()].filter(Boolean).join(' · ')||p.title,items:selected(),attempt:s.attempt,downloads:0})
    }
    s.id=a.op==='back'?s.stack.pop():a.to
    s.route.push(a.label+' → '+page().title)
    render()
  }
  const message=document.createElement('div')
  message.className='j-alert';message.setAttribute('role','status')
  // A decorative snapshot preserves the trigger page behind the popup. It has
  // no listeners or annotation targets. The live sheet remains the only editor.
  let backdrop
  function dialogScene(pg){
    if(pg.presentation!=='dialog'){
      backdrop?.remove();backdrop=null
      return
    }
    if(!s.stack.length)s.stack.push(pages[0].id)
    if(screen.dataset.page!==s.stack.at(-1)||screen.classList.contains('j-dialog'))return
    backdrop?.remove()
    backdrop=screen.cloneNode(true)
    backdrop.className='j-dialog-scene'
    backdrop.removeAttribute('id')
    backdrop.removeAttribute('data-page')
    backdrop.inert=true
    backdrop.setAttribute('aria-hidden','true')
    backdrop.querySelectorAll('.j-pin,.j-zone,.trace-mark,.j-actions,.j-alert,style').forEach(el=>el.remove())
    for(const el of backdrop.querySelectorAll('[id],[data-spot],[data-mark],[data-part],[name]'))
      for(const key of ['id','data-spot','data-mark','data-part','name'])el.removeAttribute(key)
    main.append(backdrop)
  }
  function render(){
    const pg=page()
    if(panel)showPanel('')
    dialogScene(pg)
    track.replaceChildren();screen.replaceChildren()
    const current=[...s.stack,s.id]
    const chain=[...new Set(current.slice(0,-1).filter(v=>v!==s.id)),s.id]
    for(const [i,key] of chain.entries()){
      const chip=add(track,'span','',key===s.id?'j-current':'')
      add(chip,'b',key===s.id?String(i+1):'✓')
      add(chip,'span',pages.find(t=>t.id===key).title)
    }
    renderSheet(screen,pg,s,message,records,selected())
    queueLayout()
    feedback()
    outer.pageChanged?.()
  }
  // Rebuild the archived version in an inert, separate sheet. Never replay a live click.
  function renderReplay(host,pages,f,marks){
    const pg=pages.find(t=>t.id===f.page)
    const sheet=add(host,'div','','j-screen')
    sheet.inert=true
    const values=new Map(),selected=new Map()
    let choice=0
    pages.forEach((t,i)=>{
      if(t.rows)selected.set(t.id,new Set(f.selected[i]))
      for(const field of t.inputs??[])values.set(field.label,field.options?field.options[f.choices[choice++]]:'自由输入已隐藏')
    })
    const chosen=f.selected.flatMap((ids,i)=>ids.map(id=>pages[i].rows[id][0]))
    const state={...f,values,selected,stack:[],filters:new Map(),message:f.error?'校验未通过':''}
    const msg=document.createElement('div')
    msg.className='j-alert'
    const files=Array.from({length:Math.min(f.files,50)},(_,i)=>({name:'模拟文件',items:[],downloads:i?0:f.downloads}))
    renderSheet(sheet,pg,state,msg,files,chosen,f,f.device??'pc')
    if(pg.presentation==='dialog')sheet.style.width=f.device==='mobile'?'354px':'520px'
    else if(f.device==='mobile')sheet.style.width='390px'
    const scroll=sheet.querySelector('.j-scroll')
    if(scroll)scroll.scrollLeft=f.scroll??0
    for(const {frame,number} of marks)drawTraceMark(sheet,frame,number)
    const scale=Math.min(1,host.clientWidth/sheet.offsetWidth,f.device==='mobile'?Math.max(.48,(innerHeight*.43)/sheet.offsetHeight):1)
    if(f.device==='mobile'||pg.presentation==='dialog')sheet.style.left=Math.max(0,(host.clientWidth-sheet.offsetWidth*scale)/2)+'px'
    sheet.style.transform='scale('+scale+')'
    host.style.height=sheet.offsetHeight*scale+'px'
  }
  function renderSheet(screen,pg,s,message,records,chosen,frame,platform=device){
    screen.dataset.page=pg.id
    const popup=pg.presentation==='dialog'
    screen.classList.toggle('j-dialog',popup)
    if(popup){
      screen.setAttribute('role','dialog')
      screen.setAttribute('aria-label',pg.title)
    }else{
      screen.removeAttribute('role')
      screen.removeAttribute('aria-label')
    }
    screen.dataset.device=platform
    const kit=pg.kits?.[platform]
    const rgb=kit?.primary?.slice(1).match(/../g)?.map(v=>parseInt(v,16)/255).map(v=>v<.04045?v/12.92:((v+.055)/1.055)**2.4)
    screen.style.setProperty('--kit-text',rgb&&.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]>.179?'#101522':'#fff')
    screen.dataset.density=kit?.density??''
    screen.dataset.kit=kit?'yes':''
    for(const [name,value] of [['--kit-color',kit?.primary],['--kit-radius',kit?.radius!==undefined?kit.radius+'px':null]]){
      if(value)screen.style.setProperty(name,value)
      else screen.style.removeProperty(name)
    }
    for(const k of ['heading','body','actions'])screen.dataset[k]=pg.design?.[k]??'paper'
    screen.dataset.cards=pg.type==='list'&&(kit?.list?kit.list==='card':platform==='mobile'||screen.dataset.body==='mint')?'yes':'no'
    const heading=add(screen,'div','','j-between')
    Object.assign(add(heading,'h3',pg.title).dataset,{mark:pg.title,spot:'title'})
    if(s.phase)add(heading,'span',s.phase+' · 第 '+s.attempt+' 次',s.phase==='失败'?'j-badge j-failed':'j-badge')
    add(screen,'div',pg.hint,'j-muted')
    const actions=pg.actions.length&&!starterReset(pg)?add(screen,'div','','j-actions'):null
    function updateActions(){
      if(!actions)return
      let primary=true
      if(controls){
        const buttons=pg.actions.map((a,i)=>{
          const hidden=!!a.when&&s.values.get(a.when.field)!==a.when.equals
          const main=primary&&partLock(pg,'action-'+i)?.primary!==false
          if(!hidden)primary=false
          return {label:a.label,hidden,primary:main,disabled:(a.op==='back'&&!s.stack.length)||(a.op==='download'&&!records.length)}
        })
        controls.actions(actions,buttons,i=>{if(!frame){move(pg.actions[i]);snap('click',i)}})
        return
      }
      for(const [i,a] of pg.actions.entries()){
        const node=actions.children[i]
        node.hidden=!!a.when&&s.values.get(a.when.field)!==a.when.equals
        node.className=primary&&partLock(pg,'action-'+i)?.primary!==false?'j-primary':'j-light'
        if(!node.hidden)primary=false
      }
    }
    if(pg.type==='list')list(pg,screen,s,message,frame,kit)
    else{
      const facts=add(screen,'div','','j-summary')
      if(chosen.length){
        add(facts,'strong','已选 '+chosen.length+' 项')
        add(facts,'div',chosen.join('、'))
      }
      for(const [name,value] of s.values)if(!pg.inputs?.some(i=>i.label===name))add(facts,'div',name+'　'+(value||'—'))
      if(pg.type==='form'){
        const fields=add(screen,'div','','j-fields')
        if(controls)controls.fields(fields,pg.inputs,s.values,(f,value)=>{
          if(frame)return
          s.values.set(f.label,value);updateActions();message.textContent='';snap('input')
        })
        else for(const f of pg.inputs){
          const label=add(fields,'label',f.label+(f.required?' *':''))
          label.dataset.mark=f.label;label.dataset.spot='input-'+pg.inputs.indexOf(f)
          const entry=add(label,f.options?'select':'input')
          if(f.options)for(const opt of f.options)add(entry,'option',opt)
          entry.value=s.values.get(f.label);entry.setAttribute('aria-label',f.label)
          if(!f.options)entry.maxLength=80
          if(!frame)entry.oninput=()=>{s.values.set(f.label,entry.value);updateActions();message.textContent='';snap('input')}
        }
      }
      if(pg.type==='history'){
        for(const [i,item] of records.entries()){
          const record=add(screen,'div','','j-record')
          add(record,'strong',item.name)
          add(record,'div',item.items.join('、'))
          add(record,'small',(item.downloads?'已下载 '+item.downloads+' 次':'已生成 · 待下载')+(i===0?' · 最新一条':''))
        }
        if(!records.length)add(screen,'div','暂无记录','j-muted')
      }
    }
    for(const item of pg.elements??[]){
      const t=add(screen,'div',item.text,'ve-item ve-'+item.kind)
      t.dataset.part=item.id
      if(kit?.widgets?.[item.kind])t.dataset.component=kit.widgets[item.kind]
    }
    message.textContent=s.message
    screen.append(message)
    if(actions)screen.append(actions)
    if(actions&&!controls)for(const [i,a] of pg.actions.entries()){
      const node=button(actions,a.label,frame?null:()=>{move(a);snap('click',i)},i===0?'j-primary':'j-light')
      node.dataset.mark=a.label;node.dataset.spot='action-'+i
      if(a.op==='back')node.disabled=!s.stack.length
      if(a.op==='download')node.disabled=!records.length
    }
    updateActions()
    const map={button:'.j-actions button',input:'input:not([type=checkbox],.ant-select-selection-search-input)',select:'select,.ant-select',form:'.j-fields',table:'.j-scroll',card:'.j-record',tag:'.j-badge',alert:'.j-alert',empty:'.j-muted:last-child'}
    for(const [key,name] of Object.entries(kit?.widgets??{}))
      for(const item of screen.querySelectorAll(map[key]))item.dataset.component=name
    screen.children[1].dataset.part='hint'
    for(const node of screen.querySelectorAll('[data-spot]')){
      const key=node.dataset.spot
      if(key==='title'||/^(input|action)-/.test(key))node.dataset.part=key
    }
    const table=screen.querySelector('.j-scroll')
    if(table)table.dataset.part='list'
    for(const node of screen.querySelectorAll('[data-part]')){
      const key=node.dataset.part
      placeComponent(node,pg.placements?.[platform]?.[key])
      if(partLock(pg,key))Object.assign(node.style,{position:'relative',zIndex:'2'})
    }
    for(const [i,child] of [...screen.children].entries())
      child.dataset.block=i<2?'heading':child===actions?'actions':'body'
  }
  function list(pg,screen,s,message,frame,kit){
    if(!s.selected.has(pg.id))s.selected.set(pg.id,new Set())
    const set=s.selected.get(pg.id)
    const tools=add(screen,'div','','j-between')
    const filter=controls?.search(tools,s.filters.get(pg.id)??'')??add(tools,'input');filter.placeholder='搜索列表';filter.type='search';filter.setAttribute('aria-label','搜索列表')
    filter.value=s.filters.get(pg.id)??''
    const count=add(tools,'span','','j-muted')
    const wrapper=add(screen,'div','','j-scroll')
    function refresh(){
      const visible=pg.rows.map((r,i)=>({r,i})).filter(t=>frame?frame.visible.includes(t.i):t.r.join(' ').toLowerCase().includes(filter.value.trim().toLowerCase()))
      const toggle=(i,v)=>v?set.add(i):set.delete(i)
      const order=pg.columnOrder??pg.fields.map((_,i)=>i)
      count.textContent='共 '+visible.length+' 项　已选 '+set.size+' 项'
      if(controls){
        controls.rows(wrapper,{pg,visible,order,selected:set,card:screen.dataset.cards==='yes'?kit?.widgets?.card:undefined,
          change(ids,v){
            if(frame)return
            ids.forEach(i=>toggle(i,v));message.textContent='';refresh();snap('choose')
          }
        })
        if(!frame)queueLayout()
        return
      }
      wrapper.replaceChildren()
      const table=add(wrapper,'table')
      const header=add(add(table,'thead'),'tr')
      function box(cell,name,checked,fn){
        const item=add(cell,'input')
        item.type='checkbox';item.checked=checked;item.setAttribute('aria-label',name)
        if(!frame)item.onchange=()=>{fn(item.checked);message.textContent='';refresh();snap('choose')}
        return item
      }
      box(add(header,'th'),'全选当前结果',visible.length>0&&visible.every(t=>set.has(t.i)),v=>visible.forEach(t=>toggle(t.i,v))).disabled=!visible.length
      for(const i of order)Object.assign(add(header,'th',pg.fields[i]).dataset,{mark:pg.fields[i],spot:'field-'+i})
      const body=add(table,'tbody')
      for(const {r,i} of visible){
        const tr=add(body,'tr')
        if(screen.dataset.cards==='yes'&&kit?.widgets?.card)tr.dataset.component=kit.widgets.card
        box(add(tr,'td'),'选择 '+r[0],set.has(i),v=>toggle(i,v))
        for(const j of order)Object.assign(add(tr,'td',r[j]).dataset,{mark:pg.fields[j],spot:'cell-'+i+'-'+j})
      }
      if(!frame)queueLayout()
      if(!visible.length)add(wrapper,'div','没有匹配的记录，请修改搜索条件。','j-muted')
    }
    if(!frame)filter.oninput=()=>{s.filters.set(pg.id,filter.value);set.clear();refresh();snap('filter')}
    refresh()
  }
  draft.addEventListener('input',drawNotes)
  if(p.changedPages?.length)add(title,'div','本版修改 · '+p.changedPages.map(k=>pages.find(pg=>pg.id===k)?.title??'已移除页面').join('、'),'j-changed')
  reset(false)
  if(typeof styleJourney==='function'){
    styleJourney(outer,p,send)
    outer.canvas=desktopCanvas({outer,main,banner,title,tools,points,grid,tray,add,button,pages,queueLayout,
      device,switchDevice,notice,fields:{target,assign,auto,autoLabel,save,actionBar,settings,options,top,more,dismiss},
      bindControls(controls){({operate,mark,talk,selector,more,dismiss}=controls)},
      jump(pg){
        if(pending)return
        closePanel();mode(false);switchPicture(null)
        if(pg.id!==s.id){
          s.stack.push(s.id);s.id=pg.id;s.message=''
          s.route.push('跳至 '+pg.title);snap('jump')
          render()
        }
        outer.canvas.fit()
      }})
    points.open=true
    outer.canvas.update(s.id,notes)
    if(outer.canvas.form)drawTray()
    if(!selector){
      selector=add(outer.querySelector('.canvas-zoom'),'select','','device-choice')
      selector.setAttribute('aria-label','走查设备')
      add(selector,'option','PC 端').value='pc'
      add(selector,'option','移动端').value='mobile'
      selector.value=device
      selector.onchange=()=>switchDevice(selector.value)
      selector.parentElement.prepend(selector)
    }
    outer.openPoint=number=>{
      const item=[...pointList.querySelectorAll('.j-point')].find(el=>String(el.annotation?.number)===String(number))
      if(!item||pending||capture)return false
      outer.canvas?.discussion?.()
      item.click()
      return true
    }
    if(!outer.closest('.art-trial'))(outer.canvas.setupStudio??mountStudio)({
      trial(spec,platform){
        const overlay=add(outer,'dialog','','art-trial')
        const top=add(overlay,'div','','art-bar')
        button(top,'退出试走',()=>overlay.close(),'j-light')
        add(top,'b','试走方案')
        overlay.showModal()
        walkFlow(overlay,id,{...spec,trialDevice:platform,layout:'flow',version:p.version+1},{readonly:true})
        overlay.onkeydown=e=>e.stopPropagation()
        overlay.oncancel=e=>e.stopPropagation()
        overlay.onclose=()=>{overlay.querySelector('.journey')?.cancelSpeech();overlay.remove()}
      },outer,id,p,send,add,button:sourceButton,walkBusy,walkDirty,
      leaveMarking(){
        closePanel()
        mode(false)
      },
      discardWalk(){
        closePanel();mode(false);drafts.clear();replyDrafts.clear();answers.clear()
        park();drawNotes()
      },
      currentDevice:()=>device,preferred,switchDevice:next=>switchDevice(next,true),setDefault(next){localStorage.setItem(prefKey,next)},edit:send?.studio||(!readonly&&!send&&product),
      ready(){
        if(capture||pending||drafts.size||replyDrafts.size||answers.size){
          notice.textContent='请先结束讲解，提交或清空草稿。'
          return false
        }
        closePanel();mode(false)
        return true
      },
      draw(host,pg,flow,platform){
        const sheet=add(host,'div','','j-screen')
        sheet.inert=true
        const values=new Map()
        for(const item of flow.pages)for(const f of item.inputs??[])
          if(item===pg||['task','result','history','summary'].includes(pg.type))
            values.set(f.label,f.initial??f.options?.[0]??'')
        const state={values,selected:new Map(),filters:new Map(),stack:[],message:'',phase:'',attempt:0}
        const msg=document.createElement('div')
        msg.className='j-alert'
        renderSheet(sheet,pg,state,msg,[],[],{visible:(pg.rows??[]).map((r,i)=>i)},platform)
        return sheet
      },
      jump(key){outer.querySelectorAll('.canvas-nav button')[pages.findIndex(t=>t.id===key)]?.click()},
      local(spec,versions){
        const prior=outer.position()
        outer.cancelSpeech()
        const host=outer.parentElement
        outer.remove()
        walkFlow(host,id,{...p,...spec,comments:notes,accepted:undefined,feedback:undefined,version:p.version+1,demoVersions:versions})
        host.lastElementChild.restore(prior)
      }})
    outer.canvas.attachStudio?.(outer.querySelector('.canvas-zoom>.art-open'),outer.openLinks)
  }
  outer.syncNotes=(items,edit)=>{
    job=edit;notes=[...items]
    if(focusNote){
      focusNote=notes.find(n=>n.number===focusNote.number)
      if(!focusNote){closePanel();return}
    }
    drawNotes()
  }
}
