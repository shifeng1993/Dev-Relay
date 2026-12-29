// Fullscreen workspace. Positions and unadopted proposals belong to this
// browser view. Only the explicit commit action changes the shared prototype.
function mountStudio({outer,id,p,send,add,button,edit,draw,ready,jump,local,walkBusy,walkDirty,discardWalk,currentDevice,preferred,switchDevice,setDefault}){
  const open=button(outer.querySelector('.canvas-zoom'),'自由画布',start,'art-open')
  open.prepend(patrolGlyph('boards'))
  open.parentElement.prepend(open)
  const original=canvasSpec(p),positions=new Map(),areas=['heading','body','actions']
  const names={heading:'标题区',body:'内容区',actions:'操作区'}
  const past=p.demoVersions??[]
  outer.boardPositions=()=>[...positions].filter(([k])=>k.startsWith('base'))
  outer.restoreBoards=items=>{for(const [k,pos] of items??[])positions.set(k,pos)}
  const choices=[]
  let selected,active=null,blocks=[...areas],whole=false,skin='ink'
  const canLink=!!(edit&&window.PatrolUI?.flowLinks)
  let session,muted=false,lastWalk=outer.pageId()
  const pageExists=key=>original.pages.some(t=>t.id===key)
  outer.navigation=()=>session?.state()??{
    mode:'walk',page:outer.pageId(),dirty:walkDirty(),busy:!!(walkBusy()||outer.querySelector('dialog[open]'))
  }
  function emit(replace=false){
    if(!muted&&outer.isConnected)
      outer.dispatchEvent(new CustomEvent('patrol:navigate',{bubbles:true,detail:{...outer.navigation(),replace}}))
  }
  outer.pageChanged=()=>{
    if(lastWalk===outer.pageId())return
    lastWalk=outer.pageId()
    if(!session)emit()
  }
  outer.disposeStudio=()=>session?.dispose()
  outer.confirmDiscard=()=>session?.canLeave()??false
  // History restores are synchronous and never create an entry of their own.
  outer.navigate=({mode='walk',page}={}, {discard=false}={})=>{
    const state=outer.navigation()
    page=page??state.page
    if(!outer.isConnected||!pageExists(page)||!['walk','studio','visual','links'].includes(mode)||
      mode==='visual'&&!edit||mode==='links'&&!canLink)return false
    if(mode===state.mode&&page===state.page)return true
    if(state.busy)return false
    const preserve=mode===state.mode&&(mode==='visual'||mode==='links'||mode==='walk')
    if(!preserve&&state.dirty&&!discard)return false
    muted=true
    try{
      if(state.mode==='walk'&&mode!=='walk'&&discard&&walkDirty())discardWalk()
      if(mode==='walk'){
        session?.dispose()
        if(page!==outer.pageId())jump(page)
      }else{
        if(!session)start()
        if(!session)return false
        session.change(mode,page,discard)
      }
      const after=outer.navigation()
      return after.mode===mode&&after.page===page
    }finally{muted=false}
  }
  if(canLink)outer.openLinks=()=>{
    if(!session&&(walkBusy()||walkDirty())){ready();return}
    if(outer.navigate({mode:'links'}))emit()
  }
  function start(){
    if(session||!ready())return
    let platform=currentDevice(),width=platform==='mobile'?390:944
    const stamp=outer.studioStamp
    selected=outer.pageId()
    const win=add(outer,'dialog','','art')
    win.setAttribute('aria-label','自由画布')
    const bar=add(win,'div','','art-bar')
    const controls=window.PatrolUI?.studioControls?.(win)
    const textField=(host,area=false,cls='')=>controls?.field(host,area,cls)??add(host,area?'textarea':'input','',cls)
    function fold(host,label,cls){
      if(controls?.fold)return controls.fold(host,label,cls)
      const details=add(host,'details','',cls)
      add(details,'summary',label)
      return details
    }
    function chooseValue(host,options,initial,change,disabled=false){
      if(controls)return controls.select(host,options,initial,change,disabled)
      const select=add(host,'select')
      for(const {value,label} of options)add(select,'option',label).value=value
      select.value=initial;select.disabled=disabled
      select.onchange=()=>change?.(select.value)
      return {get value(){return select.value},get label(){return select.selectedOptions[0].textContent}}
    }
    const btn=(host,label,run,icon,cls='')=>{
      const b=controls?.button(host,label,run,'art-btn '+cls)??button(host,label,run,'art-btn '+cls)
      if(icon)b.prepend(patrolGlyph(icon))
      return b
    }
    let waiting=false,history=false,space=false,drag=null,seq=0
    let z=1,x=0,y=0,cards=[]
    let editor=null,links=null,flow=null,panelDirty=false,disposed=false,asking=false
    const draft={text:'',photo:null}
    const resetPrompt=()=>{draft.text='';draft.photo=null}
    function state(){
      const child=(editor??links)?.state()
      return {mode:editor?'visual':links?'links':'studio',page:child?.page??selected,
        dirty:!!(child?.dirty||panelDirty||active&&!history||panel.querySelector('.cp')&&(draft.text.trim()||draft.photo)),
        busy:!!(child?.busy||waiting||asking||drag||win.querySelector('.art-trial[open]'))}
    }
    function clearChild(){
      editor?.dispose();editor=null
      links?.dispose();links=null;flow=null
      win.classList.remove('linking')
    }
    function dispose(){
      if(disposed)return
      disposed=true
      clearChild()
      for(const trial of win.querySelectorAll('dialog[open]'))trial.close()
      watch.disconnect()
      session=null
      win.close();controls?.dispose();win.remove()
    }
    function finish(page){
      const wasMuted=muted
      muted=true
      try{
        dispose()
        if(page&&outer.pageId()!==page)jump(page)
      }finally{muted=wasMuted}
      emit(true)
    }
    async function ask(message,host=win){
      if(asking||disposed||!host.open)return false
      asking=true
      try{
        const answer=window.PatrolUI?.ask?await window.PatrolUI.ask(message,host):confirm(message)
        return answer&&!disposed&&host.open
      }finally{asking=false}
    }
    async function canLeave(){
      const current=state()
      return !disposed&&!current.busy&&(!current.dirty||ask('放弃当前未保存的修改并离开？',win.querySelector('.ve-dialog[open]')??win))
    }
    async function close(){if(await canLeave())finish()}
    async function returnToCanvas(){
      if(!await canLeave())return
      change('studio',selected);emit(true)
    }
    function change(mode,key,discard=false){
      if(editor&&mode==='visual'){editor.select(key,discard);return}
      if(links&&mode==='links'){chooseBoard(key);return}
      clearChild()
      selected=key;whole=false;blocks=[...areas]
      if(discard)resetPrompt()
      panelDirty=false;history=false;active=null
      render();properties()
      if(mode==='visual')openEditor()
      if(mode==='links')openLinks()
    }
    function chooseBoard(key){
      if(!pageExists(key))return
      selected=key;focus();links?.select(key);emit()
    }
    win.oncancel=e=>{
      e.preventDefault()
      if(links)returnToCanvas()
      else close()
    }
    win.onclose=()=>{if(!disposed)finish()}
    btn(bar,'返回走查',close,'arrow')
    add(bar,'b',p.title)
    add(bar,'span','v'+p.version,'art-version')
    add(bar,'span',send?'项目原型':edit?'离线试改':'只读预览','art-sub')
    const devices=add(bar,'div','','art-tabs art-devices')
    const deviceButtons=['pc','mobile'].map(key=>btn(devices,key==='pc'?'PC 端':'移动端',()=>{
      if(platform===key||waiting)return
      platform=key;width=platform==='mobile'?390:944
      switchDevice(key);deviceUI();render()
    }))
    const set=btn(bar,'设为默认',()=>{
      try{setDefault(platform);deviceUI();notice.textContent='已保存到此浏览器。'}
      catch{notice.textContent='浏览器禁止保存偏好，本次仍可切换。'}
    },null,'art-default')
    function deviceUI(){
      deviceButtons.forEach((t,i)=>t.classList.toggle('on',i===(platform==='mobile'?1:0)))
      set.disabled=preferred()===platform
      set.textContent=set.disabled?'默认端':'设为默认'
    }
    deviceUI()
    add(bar,'div','','art-space')
    function openLinks(initial=original){
      if(!canLink||links||waiting||active)return
      whole=false;blocks=[...areas]
      panel.replaceChildren()
      notice.textContent=''
      win.classList.add('linking')
      flow=canvasSpec(initial)
      const host=add(panel,'div','','art-link-host')
      links=window.PatrolUI.flowLinks({win,host,original,initial:flow,selected,platform,
        close:returnToCanvas,
        select(key){if(pageExists(key)){selected=key;focus();emit()}},
        refresh(spec,resetZoom=false){
          if(disposed||!flow)return
          flow=spec
          render(!resetZoom)
        },
        preview(spec){
          if(!links||disposed)return
          const variant={links:true,spec:canvasSpec(spec),page:'*',blocks:areas,label:'方案 '+(++serial)+' · 页面连线'}
          clearChild()
          choices.unshift(variant)
          compare(variant);emit(true)
        }
      })
      render(true)
    }
    function openEditor(){
      if(!edit||editor||waiting||active)return
      editor=visualEditor({textField,fold,controls,ask,chooseValue,win,id,original,version:p.version,selected,platform,add,btn,draw,send,names,api,
        onPage(key){selected=key;emit()},
        onLeave(key){editor=null;selected=key;focus();properties();emit(true)},
        async saved(spec,key,next){
          if(send)await api('manual',{page:'*',spec})
          switchDevice(next);finish(key)
          if(send)await send.refresh()
          else local(spec,[{version:p.version,spec:original,time:new Date().toISOString()},...past])
        },async requested(item){
          await send(item);finish(selected);await send.refresh()
        }})
    }
    const manual=async()=>{
      if(await canLeave()){panelDirty=false;resetPrompt();properties();openEditor();emit()}
    }
    const library=edit&&btn(bar,'组件库',async()=>{if(await canLeave()){panelDirty=false;resetPrompt();importKit()}},'pane')
    const create=edit&&btn(bar,'新增画板',async()=>{if(await canLeave()){panelDirty=false;resetPrompt();newBoard()}},'boards')
    const routing=canLink&&btn(bar,'页面连线',async()=>{
      if(await canLeave()){panelDirty=false;resetPrompt();openLinks();emit()}
    },'branch','art-links')
    if(routing)routing.title='调整页面顺序和按钮跳转'
    function importKit(){
      panel.replaceChildren()
      notice.textContent=''
      btn(panel,'返回设计',back,'arrow')
      add(panel,'h3','导入组件库文档')
      add(panel,'p','支持 Markdown、TXT、JSON、HTML，单份最多 1 MB。只在浏览器提取组件名和设计变量。')
      const accept='.md,.markdown,.txt,.json,.html,.htm'
      let latest
      if(controls)controls.upload(panel,accept,loadFile)
      else{
        const file=add(panel,'input','','kit-file')
        file.type='file';file.accept=accept
        file.setAttribute('aria-label','选择组件文档')
        file.onchange=()=>loadFile(file.files[0])
      }
      const input=textField(panel,true)
      input.rows=6;input.maxLength=1048576
      input.placeholder='或粘贴组件说明，如 Button、Card、主色 #087965、圆角 12px'
      const target=chooseValue(add(panel,'label','应用范围'),[{value:'both',label:'两端'},{value:'pc',label:'仅 PC 端'},{value:'mobile',label:'仅移动端'}],'both')
      const out=add(panel,'div','','kit-result')
      const present=kit=>{
        out.replaceChildren()
        if(!kit)return
        add(out,'h4','已识别的规则')
        const labels={button:'按钮',input:'输入框',select:'选择器',form:'表单',table:'表格',card:'卡片',alert:'警告',tag:'标签',empty:'空状态'}
        for(const [k,v] of Object.entries(kit.widgets??{}))add(out,'div',labels[k]+'　'+v)
        if(kit.primary){
          const row=add(out,'div','主色　'+kit.primary)
          add(row,'i').style.backgroundColor=kit.primary
        }
        if(kit.radius!==undefined)add(out,'div','圆角　'+kit.radius+' px')
        if(kit.density)add(out,'div','密度　'+({compact:'紧凑',spacious:'宽松',normal:'标准'})[kit.density])
        if(kit.list)add(out,'div','列表　'+(kit.list==='card'?'卡片':'表格'))
      }
      present(original.pages[0].kits?.[platform])
      const parse=()=>{
        try{
          const kit=parseComponents(input.value)
          present(kit);notice.textContent='';return kit
        }catch(e){present(null);notice.textContent=e.message}
      }
      input.onchange=parse
      async function loadFile(doc){
        latest=doc
        if(!doc)return
        input.value='';present(null)
        if(doc.size>1048576||!/[.](md|markdown|txt|json|html?)$/i.test(doc.name)){
          notice.textContent='请换用 1 MB 以内的受支持文档。';return
        }
        try{
          const text=await doc.text()
          if(doc!==latest||!input.isConnected)return
          input.value=text;panelDirty=true;parse()
        }catch{notice.textContent='无法读取，请另存为 UTF-8 后重试。'}
      }
      btn(panel,'按组件库生成',()=>{
        const kit=parse()
        if(!kit)return
        const spec=applyKit(original,kit,target.value)
        if(JSON.stringify(spec)===JSON.stringify(original)){notice.textContent='当前版本已使用相同规范。';return}
        if(JSON.stringify(spec).length>32000){notice.textContent='原型超过 32000 字符，请减少示例行或字段后再试。';return}
        if(target.value!=='both'&&target.value!==platform)deviceButtons[target.value==='mobile'?1:0].click()
        const variant={spec,page:'*',blocks:areas,label:'方案 '+(++serial)+' · 组件库 '+target.label}
        choices.unshift(variant);compare(variant)
      },'spark','hot wide')
      add(panel,'p','采用后替换所选端的组件映射。原文和脚本不会保存到原型。未识别的组件使用内置控件。')
    }
    function trial(){
      const overlay=add(win,'dialog','','art-trial')
      const top=add(overlay,'div','','art-bar')
      btn(top,'退出试走',()=>overlay.close(),'arrow')
      add(top,'b',active.label??'历史版本 v'+active.target)
      add(top,'span','仅模拟交互，不保存操作','art-sub')
      overlay.showModal()
      walkFlow(overlay,id,{...active.spec,trialDevice:platform,layout:'flow',version:active.target??p.version+1},{readonly:true})
      overlay.onkeydown=e=>e.stopPropagation()
      overlay.oncancel=e=>e.stopPropagation()
      overlay.onclose=()=>{overlay.querySelector('.journey')?.cancelSpeech();overlay.remove()}
    }
    function newBoard(){
      if(waiting||active)return
      const from=original.pages.find(t=>t.id===selected)
      if(original.pages.length>=12||from.actions.length>=5){
        notice.textContent='每个流程最多 12 张画板，每页最多 5 个操作。'
        return
      }
      panel.replaceChildren()
      btn(panel,'返回设计',back,'arrow')
      add(panel,'h3','新增画板')
      add(panel,'p','从「'+from.title+'」新增一个入口，打开说明页，再返回原页。现有跳转保留。')
      function field(label,value,max){
        const t=textField(add(panel,'label',label))
        t.maxLength=max;t.value=value;return t
      }
      const title=field('画板标题','操作说明',36)
      const note=field('页面说明','核对当前信息后返回继续操作。',160)
      const entry=field('入口按钮','查看说明',36)
      btn(panel,'预览新增画板',()=>{
        if([title,note,entry].some(t=>!t.value.trim()||/[<>]/.test(t.value))||from.actions.some(t=>t.label===entry.value.trim())){
          notice.textContent='请填写有效标题和说明，入口按钮不能重名。';return
        }
        let i=1
        while(original.pages.some(t=>t.id==='board'+i))i++
        const spec=canvasSpec(original),key='board'+i
        const parent=spec.pages.find(t=>t.id===selected)
        parent.actions.push({op:'next',label:entry.value.trim(),to:key})
        if(!from.actions.length)parent.actions.push({op:'restart',label:entry.value.trim()==='重新开始'?'回到起点':'重新开始'})
        spec.pages.push({id:key,title:title.value.trim(),hint:note.value.trim(),type:'summary',...(parent.kits?{kits:structuredClone(parent.kits)}:{}),actions:[{op:'back',label:'返回'}]})
        const choice={spec,page:'*',blocks:areas,label:'方案 '+(++serial)+' · 新增画板'}
        choices.unshift(choice);compare(choice)
      },'boards','hot wide')
    }
    const versionsButton=edit&&btn(bar,'版本历史',async()=>{if(history)back();else if(await canLeave()){panelDirty=false;resetPrompt();versions()}},'past')
    const visit=btn(bar,'走查此页',async()=>{if(await canLeave())finish(selected)},'eye','hot')
    const view=add(win,'div','','art-view')
    const world=add(view,'div','','art-world')
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    svg.setAttribute('class','art-arrows')
    const aside=add(win,'div','','art-aside')
    const panel=add(aside,'div','','art-properties')
    panel.addEventListener('input',e=>{if(!links&&!e.target.closest('.cp')&&e.target.matches('input,textarea'))panelDirty=true})
    const notice=add(aside,'div','','art-tip')
    notice.setAttribute('role','status')
    const tools=add(view,'div','','art-controls')
    btn(tools,'整理画板',()=>{positions.clear();render() },'boards')
    btn(tools,'−',()=>zoom(.8)).setAttribute('aria-label','缩小画布')
    const percent=btn(tools,'100%',()=>zoom(1/z))
    percent.title='原始大小'
    btn(tools,'＋',()=>zoom(1.25)).setAttribute('aria-label','放大画布')
    btn(tools,'适应全部',()=>fit(),'fit')
    const tag=add(view,'div','','art-tag')
    win.showModal()
    const watch=new ResizeObserver(()=>{if(win.open)fit()})
    watch.observe(view)
    function paint(){
      world.style.transform='translate('+x+'px,'+y+'px) scale('+z+')'
      view.style.backgroundPosition=x+'px '+y+'px'
      percent.textContent=Math.round(z*100)+'%'
      world.style.setProperty('--inv',1/z)
    }
    function zoom(k,cx=view.clientWidth/2,cy=view.clientHeight/2){
      const next=Math.min(2,Math.max(.035,z*k))
      x=cx+(x-cx)*next/z;y=cy+(y-cy)*next/z;z=next;paint()
    }
    function fit(items=cards){
      if(!items.length)return
      const left=Math.min(...items.map(c=>c.x)),top=Math.min(...items.map(c=>c.y))
      const w=Math.max(...items.map(c=>c.x+width))-left,h=Math.max(...items.map(c=>c.y+c.h))-top
      z=Math.max(.035,Math.min(1,(view.clientWidth-88)/w,(view.clientHeight-164)/h))
      x=(view.clientWidth-w*z)/2-left*z;y=(view.clientHeight-h*z)/2-top*z+4;paint()
    }
    function wires(){
      svg.replaceChildren()
      for(const a of cards){
        if(active&&!history)continue
        for(const to of new Set(a.pg.actions.map(action=>action.to).filter(Boolean))){
          const b=cards.find(t=>t.group===a.group&&t.pg.id===to)
          if(!b)continue
          const path=document.createElementNS(svg.namespaceURI,'path')
          const right=b.x>a.x,dir=right?1:-1
          const ax=a.x+(right?width:0),ay=a.y+a.h/2,bx=b.x+(right?0:width),by=b.y+b.h/2
          const bend=Math.max(55,Math.abs(bx-ax)*.48)
          let d='M'+ax+' '+ay+' C'+(ax+dir*bend)+' '+ay+' '+(bx-dir*bend)+' '+by+' '+bx+' '+by
          if(Math.abs(b.x-a.x)<width){
            const from=a.y<b.y?a.y+a.h:a.y,end=a.y<b.y?b.y:b.y+b.h
            d='M'+(a.x+width/2)+' '+from+' L'+(b.x+width/2)+' '+end
          }
          path.setAttribute('d',d)
          path.classList.toggle('focus',a.pg.id===selected)
          svg.append(path)
        }
      }
    }
    function move(c){
      c.el.style.transform='translate('+c.x+'px,'+c.y+'px)'
    }
    function render(keepZoom=false){
      cards=[]
      world.replaceChildren(svg)
      const compare=active&&!history
      const groups=compare?[original,active.spec]:[active?.spec??flow??original]
      const len=groups[0].pages.length
      const columns=compare?2:platform==='mobile'?Math.min(5,len):len<4?len:len<=6?3:4
      world.style.setProperty('--board-width',width+'px')
      const rows=[]
      groups.forEach((spec,group)=>{
        let list=spec.pages
        if(compare&&active.page!=='*')list=list.filter(t=>t.id===active.page)
        const order=compare?[...new Set(groups.flatMap(g=>g.pages.map(t=>t.id)))]:[]
        list.forEach((pg,i)=>{
          const el=add(world,'div','','art-board')
          const label=add(el,'div','','art-label')
          const index=spec.pages.indexOf(pg)
          add(label,'span',(compare?(group?'改稿 · ':'原稿 · '):'')+String(index+1).padStart(2,'0'))
          add(label,'b',pg.title)
          const count=(pg.locks?.length??0)+(pg.componentLocks?.length??0)
          if(count)add(label,'small','已锁 '+count)
          el.dataset.id=pg.id
          const sheet=draw(el,pg,spec,platform)
          const r=compare?(active.page==='*'?order.indexOf(pg.id):0):Math.floor(i/columns)
          const h=sheet.offsetHeight
          rows[r]=Math.max(rows[r]||0,h)
          cards.push({el,sheet,h,pg,group,r,col:compare?group:i%columns,key:(compare?'compare'+group:history?'history':flow?'link':'base')+platform+pg.id})
        })
      })
      for(const c of cards){
        const pos=positions.get(c.key)
        c.x=pos?.x??c.col*(width+(platform==="mobile"?104:146))
        c.y=pos?.y??rows.slice(0,c.r).reduce((v,h)=>v+h+166,0)
        move(c)
      }
      tag.textContent=history?'历史预览  /  v'+active.target:compare?'原稿与改稿  /  '+active.label:'自由画布  /  '+len+' 张画板'
      visit.hidden=!!active||!!flow
      if(create)create.hidden=library.hidden=!!active||!!flow
      if(routing)routing.hidden=!!active||!!flow
      if(versionsButton)versionsButton.hidden=!!flow
      devices.inert=!!flow
      focus()
      if(keepZoom)paint();else fit()
    }
    function focus(){
      for(const c of cards){
        const match=c.pg.id===selected
        c.el.classList.toggle('picked',match&&!whole&&!active)
        for(const t of c.sheet.children)t.classList.toggle('art-hit',match&&!active&&!whole&&blocks.length<3&&blocks.includes(t.dataset.block))
      }
      wires()
    }
    canvasWheel(view,zoom,()=>drag,dx=>{x-=dx;paint()})
    const box=add(view,'div','','art-box')
    box.hidden=true
    view.onpointerdown=e=>{
      if(e.target.closest('.art-controls')||waiting||e.button>1)return
      const c=cards.find(t=>t.el.contains(e.target))
      const type=!c||space||e.button===1?'pan':e.target.closest('.art-label')||active||!edit?'move':'select'
      drag={type,c,x:e.clientX,y:e.clientY,a:type==='pan'?x:c.x,b:type==='pan'?y:c.y}
      if(c)c.el.style.zIndex=++seq
      view.setPointerCapture(e.pointerId);e.preventDefault()
    }
    view.onpointermove=e=>{
      if(!drag)return
      const {type,c,a,b}=drag,dx=e.clientX-drag.x,dy=e.clientY-drag.y
      if(type==='pan'){x=a+dx;y=b+dy;paint()}
      if(type==='move'){
        c.x=a+dx/z;c.y=b+dy/z;positions.set(c.key,{x:c.x,y:c.y});move(c);wires()
      }
      if(type==='select'){
        const r=view.getBoundingClientRect()
        box.hidden=false
        Object.assign(box.style,{left:Math.min(e.clientX,drag.x)-r.left+'px',top:Math.min(e.clientY,drag.y)-r.top+'px',width:Math.abs(dx)+'px',height:Math.abs(dy)+'px'})
      }
    }
    view.onpointerup=async e=>{
      box.hidden=true
      if(!drag)return
      const {type,c,x:sx,y:sy}=drag
      drag=null
      if(type==='pan'||active)return
      if(type==='move'&&selected===c.pg.id&&!whole&&blocks.length===3)return
      if(links){chooseBoard(c.pg.id);return}
      if(panelDirty&&!await canLeave())return
      selected=c.pg.id;whole=false
      blocks=[...areas]
      if(type==='select'){
        const hit=[...c.sheet.children].filter(t=>{
          const r=t.getBoundingClientRect()
          return r.height&&r.top<=Math.max(sy,e.clientY)&&r.bottom>=Math.min(sy,e.clientY)&&r.left<=Math.max(sx,e.clientX)&&r.right>=Math.min(sx,e.clientX)
        })
        if(hit.length)blocks=[...new Set(hit.map(t=>t.dataset.block))]
      }
      focus();properties();emit()
    }
    view.onlostpointercapture=()=>{box.hidden=true;drag=null}
    view.ondblclick=e=>{
      const c=cards.find(t=>t.el.contains(e.target))
      if(c)fit(cards.filter(t=>t.pg.id===c.pg.id))
    }
    win.onkeydown=e=>{
      if(asking||e.target.matches('input,textarea,select')||e.target.closest('.art-trial,.ve-dialog,.ant-modal-root'))return
      if(e.key==='0')fit()
      if(e.code==='Space'&&!e.target.closest('button')){space=true;view.classList.add('pan');e.preventDefault()}
    }
    win.tabIndex=-1;win.focus()
    win.onkeyup=e=>{if(e.code==='Space'){space=false;view.classList.remove('pan')}}
    async function back(){
      if(waiting||panelDirty&&!await canLeave())return
      history=false;active=null;notice.textContent='';render();properties()
    }
    const api=(studio,extra={})=>send({id,version:p.version,stamp,studio,...extra})
    async function run(fn){
      if(waiting)return
      waiting=true;panel.inert=true;bar.inert=true;notice.textContent='正在处理…'
      try{await fn();notice.textContent=''}
      catch(e){
        const errors={invalid_brief:'请移除链接、敏感凭据和尖括号后重试。',invalid_image:'图片格式无法识别，请重新粘贴截图。',image_size:'图片过大，请先裁剪。',image_rejected:'模型拒绝了图文请求。请检查图片支持和模型配置，或移除图片后再试。',model_error:'模型请求失败，请检查模型配置后重试。',invalid_edit:'模型返回的方案无法解析，请简化要求后重试。',component_locked:'方案涉及已锁定组件，请保留其内容、跳转和双端布局。',region_locked:'方案涉及产品已锁定的区域，请保留其内容。',lock_owner_only:'请先在可视化编辑器单独调整锁。',edit_busy:'Agent 正在改稿，请稍后再试。',stale_section:'当前版本已有变化，请返回走查，核对新版后重试。',view_expired:'登录已过期，请重新进入项目。',personal_required:'模型配置已变化，请核对个人后台 Agent 后重新进入画布。',same:'与原稿相同，请更换样式或调整内容。'}
        notice.textContent=errors[e.message]||(/^flow_/.test(e.message)?'方案中的页面、字段或跳转不符合原型规则，请调整要求后重试。':'')||'未修改原稿，请核对内容后重试。'+String(e.message).slice(0,45)
      }finally{waiting=false;panel.inert=false;bar.inert=false}
    }
    function versions(){
      run(async()=>{
        const items=send?(await api('history')).versions:[{version:p.version},...past]
        history=true;active={target:p.version,spec:original}
        render()
        panel.replaceChildren()
        btn(panel,'返回设计',back,'arrow')
        add(panel,'h3','版本历史')
        add(panel,'p','选中旧版先预览。回退会新增一版，保持当前的锁。涉及锁定区的改动不能回退。')
        const list=add(panel,'div','','art-stack')
        btn(panel,'试走此版本',trial,'eye','wide')
        const restore=btn(panel,'回退到此版本',()=>commit(true),'past','hot wide')
        restore.disabled=true
        for(const item of items){
          const b=btn(list,'v'+item.version+(item.version===p.version?'　当前版本':''),()=>run(async()=>{
            const spec=item.spec??(item.version===p.version?original:(await api('inspect',{target:item.version})).spec)
            active={target:item.version,spec}
            for(const t of list.querySelectorAll('.art-btn'))t.classList.toggle('on',t===b)
            restore.disabled=item.version===p.version
            render()
          }))
          b.classList.toggle('on',item.version===p.version)
          if(item.time)add(b,'small',new Date(item.time).toLocaleString('zh-CN',{hour12:false}))
        }
      })
    }
    async function commit(restore){
      const label=restore?'回退到 v'+active.target:'采用当前改稿'
      if(!await ask(label+'，保存为 v'+(p.version+1)+'？原稿保留。'+(send?'新版需重新确认，已有 PRD 正文需复核。':'刷新页面后本次试改会清空。')))return
      run(async()=>{
        if(restore)preserveLocks(original,active.spec)
        checkLocks(original,active.spec)
        if(send){
          const result=restore?await api('restore',{target:active.target}):await api('apply',{spec:active.spec,page:active.page,blocks:active.blocks})
          if(result.step==='unchanged')throw Error('same')
          waiting=false;finish(selected);await send.refresh()
        }else{
          if(JSON.stringify(active.spec)===JSON.stringify(original))throw Error('same')
          waiting=false;finish(selected);local(active.spec,[{version:p.version,spec:original,time:new Date().toISOString()},...past])
        }
      })
    }
    function compare(variant){
      panelDirty=false;active=variant;history=false;notice.textContent=''
      if(variant.draft){
        Object.assign(draft,variant.draft)
        whole=variant.page==='*';blocks=variant.blocks.slice()
        if(!whole)selected=variant.page
      }
      render()
      panel.replaceChildren()
      aside.scrollTop=0
      btn(panel,variant.prompt?'修改要求':'返回设计',back,'arrow')
      add(panel,'h3',variant.label)
      if(variant.prompt)add(panel,'p',variant.prompt,'cp-summary')
      add(panel,'p',variant.page==='*'?'左侧是原稿，右侧是新方案。逐行对比后可整体采用。':'左侧是原稿，右侧是改稿。其他画板和操作跳转保持不变。')
      add(panel,'h4','变更范围')
      const changes=manualDiff(original,variant.spec)
      for(const {page:key,title,areas,order} of changes){
        const detail=[]
        if(order)detail.push('顺序 '+order.from+' → '+order.to)
        if(variant.links&&areas.includes('actions')){
          const before=original.pages.find(t=>t.id===key)
          for(const action of variant.spec.pages.find(t=>t.id===key).actions){
            const prior=before.actions.find(t=>t.label===action.label)
            if(action.to&&action.to!==prior?.to)
              detail.push(action.label+' → '+variant.spec.pages.find(t=>t.id===action.to)?.title)
          }
        }
        if(!detail.length)detail.push(areas.map(k=>names[k]??({added:'新增',removed:'移除'})[k]).join(' / ')||'样式或布局')
        btn(panel,title+' · '+detail.join('，'),()=>fit(cards.filter(c=>c.pg.id===key)),null,'art-row')
      }
      if(variant.links)btn(panel,'继续编辑连线',()=>{
        active=null
        openLinks(variant.spec)
        fit();emit()
      },'branch','wide')
      btn(panel,'试走方案',trial,'eye','wide')
      btn(panel,'采用方案',()=>commit(false),'spark','hot wide')
      btn(panel,'放弃此方案',()=>{choices.splice(choices.indexOf(variant),1);back()},null,'wide')
      add(panel,'p','未采用的方案仅暂存于当前原型视图。')
    }
    function properties(){
      panelDirty=false
      aside.scrollTop=0
      panel.replaceChildren()
      notice.textContent=''
      const pg=original.pages.find(t=>t.id===selected)
      if(!edit){
        add(panel,'h3','画板导航')
        add(panel,'p','可以拖动画板、缩放和走查。仅原型负责人可改稿。')
        for(const t of original.pages)btn(panel,t.title,()=>{selected=t.id;focus();emit();fit(cards.filter(c=>c.pg.id===selected))},'page','wide')
        return
      }
      if(!send&&p.demoProduct)add(panel,'small','离线试改仅保留至刷新。','ve-offline')
      if(pg.componentLocks?.length)add(panel,'div','组件锁 · '+pg.componentLocks.map(t=>partName(t.ref)).join('、'),'ve-alert')
      if(pg.locks?.length)add(panel,'div','已锁定 · '+pg.locks.map(k=>names[k]).join('、'),'ve-alert')
      const tabs=add(panel,'div','','art-tabs')
      for(const [all,text] of [[false,'局部重新设计'],[true,'整体重新生成']])
        btn(tabs,text,async()=>{if(whole!==all&&(!panelDirty||await canLeave())){whole=all;properties();focus()}},null,whole===all?'on':'')
      const page=whole?'*':pg.id,scope=whole?[...areas]:blocks.slice()
      if((whole?original.pages:[pg]).every(t=>(whole?areas:blocks).every(k=>(t.design?.[k]??'paper')===skin)))
        skin=skin==='ink'?'mint':'ink'
      add(panel,'h3',whole?'全部 '+original.pages.length+' 张画板':pg.title)
      if(!whole){
        const segmented=add(panel,'div','','art-parts')
        for(const k of ['all',...areas]){
          const on=k==='all'?blocks.length===3:blocks.length<3&&blocks.includes(k)
          btn(segmented,names[k]??'整页',async()=>{if((!on||blocks.length===2)&&(!panelDirty||await canLeave())){blocks=k==='all'?[...areas]:[k];properties();focus()}},null,on?'on':'')
        }
        add(panel,'p','点击或框选修改范围，双击放大画板。')
      }else add(panel,'p','本地方案保留所有页面跳转。用个人模型可重新组织整个业务流程。')
      if(controls?.prompt){
        const agent=send?.canvasAgent
        controls.prompt(panel,{
          model:agent?.model??send?.personalModel,host:agent?.host,draft,whole,full:scope.length===3,
          update:next=>{Object.assign(draft,next);notice.textContent=''},
          generate:({local,brief,image})=>run(async()=>{
            let spec
            if(local){
              spec=canvasSpec(original)
              if(local.title&&(whole||!scope.includes('heading')))throw Error('请选中单页的整页或标题区再改标题')
              if(local.color&&scope.length!==3&&!local.style&&!local.title)throw Error('请选整页后再应用主色')
              for(const t of spec.pages){
                if(!whole&&t.id!==pg.id)continue
                if(local.title)t.title=local.title
                if(local.style)for(const k of scope){
                  if(!t.locks?.includes(k)&&!t.componentLocks?.some(v=>componentArea(componentKey(t,v.ref))===k))
                    (t.design??={})[k]=local.style
                }
                if(local.color&&scope.length===3&&!t.locks?.length&&!t.componentLocks?.length)
                  ((t.kits??={})[platform]??={}).primary=local.color
              }
            }else{
              notice.textContent='正在生成方案，原稿保持不变…'
              spec=(await api('generate',{page,blocks:scope,brief,device:platform,image,agent:agent?.ref})).spec
            }
            checkLocks(original,spec)
            if(sameDesign(spec,original))throw Error('same')
            const variant={page,blocks:scope,spec,label:'方案 '+(++serial)+' · '+(whole?'全部画板':pg.title),
              draft:{...draft},prompt:(local?'本地样式':'模型改稿')+(draft.photo?' · 含参考图':'')+'　'+draft.text.slice(0,130)}
            choices.unshift(variant)
            compare(variant)
          })
        })
      }
      const settings=controls?.prompt?fold(panel,'手动微调','cp-manual'):panel
      btn(settings,'可视化编辑',manual,'adjust','ve-open wide')
      add(settings,'h4','设计方向')
      const skins=add(settings,'div','','art-skins')
      for(const [key,name] of [['paper','简洁'],['ink','紧凑'],['mint','卡片']]){
        const b=btn(skins,name,()=>{
          skin=key
          for(const t of skins.querySelectorAll('.art-btn'))t.classList.toggle('on',t===b)
        },null,key===skin?'on':'')
        const swatch=add(b,'span','','art-swatch '+key)
        b.prepend(swatch)
        for(let i=0;i<4;i++)add(swatch,'i')
      }
      const fields=[]
      function input(label,initial,limit){
        const field=textField(add(settings,'label',label))
        field.value=initial;field.maxLength=limit;field.required=true
        fields.push(field)
        return field
      }
      let title,hint,labels,columns
      if(!whole&&scope.includes('heading')){
        title=input('页面标题',pg.title,36);hint=input('说明',pg.hint,160)
        title.disabled=!!(partLock(pg,'title')||pg.locks?.includes('heading'))
        hint.disabled=!!(partLock(pg,'hint')||pg.locks?.includes('heading'))
      }
      if(!whole&&scope.includes('body')&&pg.fields&&!partLock(pg,'list')&&!pg.locks?.includes('body')){
        const details=fold(settings,'调整列表字段 · '+pg.fields.length,'art-more')
        const host=add(details,'div')
        columns=(pg.columnOrder??pg.fields.map((_,i)=>i)).map(i=>{
          const name=pg.fields[i]
          const row=add(host,'div','','art-field')
          const value=textField(row)
          value.setAttribute('aria-label','列名 '+(i+1))
          value.value=name;value.maxLength=36;fields.push(value)
          btn(row,'↑',()=>{
            if(row.previousElementSibling){host.insertBefore(row,row.previousElementSibling);panelDirty=true}
          }).setAttribute('aria-label','上移 '+name)
          return {value,i,row}
        })
      }
      if(!whole&&scope.includes('actions'))labels=pg.actions.map((a,i)=>{
        const control=input('按钮 '+(i+1),a.label,36)
        control.disabled=!!(partLock(pg,'action-'+i)||pg.locks?.includes('actions'))
        return control
      })
      function propose(){
        run(async()=>{
          if(fields.some(t=>!t.value.trim()||/[<>]/.test(t.value))||labels&&new Set(labels.map(t=>t.value.trim())).size!==labels.length)
            throw Error('请填写有效且不重复的文案')
          const ordered=columns&&Array.from(columns[0].row.parentElement.children,row=>columns.find(c=>c.row===row))
          if(ordered&&new Set(ordered.map(t=>t.value.value.trim())).size!==ordered.length)throw Error('列名不能重复')
          let spec
          {
            if(original.pages.filter(t=>whole||t.id===pg.id).every(t=>scope.every(k=>(t.design?.[k]??'paper')===skin))&&
              (!ordered||ordered.every((t,i)=>t.i===(pg.columnOrder?.[i]??i)&&t.value.value.trim()===pg.fields[t.i]))&&
              (!title||title.value.trim()===pg.title&&hint.value.trim()===pg.hint)&&(!labels||labels.every((t,i)=>t.value.trim()===pg.actions[i].label)))throw Error('same')
            spec=canvasSpec(original)
            for(const t of spec.pages){
              if(!whole&&t.id!==pg.id)continue
              for(const k of scope)if(!t.locks?.includes(k)&&!t.componentLocks?.some(v=>componentArea(componentKey(t,v.ref))===k))(t.design??={})[k]=skin
              if(title){t.title=title.value.trim();t.hint=hint.value.trim()}
              if(ordered){
                // Selection, commands and replay are keyed by original column index.
                for(const c of ordered)t.fields[c.i]=c.value.value.trim()
                if(ordered.some((c,i)=>c.i!==i))t.columnOrder=ordered.map(c=>c.i)
                else delete t.columnOrder
              }
              if(labels)t.actions.forEach((a,i)=>{a.label=labels[i].value.trim()})
            }
            spec=canvasApply(original,spec,page,scope)
          }
          checkLocks(original,spec)
          if(sameDesign(spec,original))throw Error('same')
          const variant={page,blocks:scope,spec,label:'方案 '+(++serial)+' · '+(whole?'全部画板':pg.title)}
          choices.unshift(variant)
          compare(variant)
        })
      }
      btn(settings,whole?'生成整体方案':'生成局部方案',propose,'spark','hot wide')
      if(choices.length){
        add(panel,'h4','备选方案 · '+choices.length)
        for(const t of choices)btn(panel,t.label,async()=>{if(!panelDirty&&t.draft?.text===draft.text&&t.draft?.photo===draft.photo||await canLeave())compare(t)},'boards','art-row')
      }
    }
    session={state,change,dispose,canLeave}
    active=null;history=false;render();properties();emit()
  }
  let serial=0
}
