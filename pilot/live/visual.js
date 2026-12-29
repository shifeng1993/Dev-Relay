// All mutations happen on a private flow draft. The preview, replay, and
// committed flow use the same renderer and per-device layout overrides.
function placeComponent(node,rect){
  Object.assign(node.style,{
    transform:rect?'translate('+rect.x+'px,'+rect.y+'px)':'',
    width:rect?.w?rect.w+'px':'',height:rect?.h?rect.h+'px':'',
    flex:rect?.w?'0 0 auto':'',minWidth:rect?.w?'0':'',position:rect?'relative':'',
    zIndex:rect?'1':''
  })
}
function visualEditor({textField,fold,controls,ask,chooseValue,win,id,original,version,selected,platform,add,btn,draw,send,names,saved,requested,onPage,onLeave}){
  let draft=canvasSpec(original),part='title',sheet,scale=1,busy=false,operation,clip,zoom=0
  const undo=[],redo=[],layers=new Map()
  const page=()=>draft.pages.find(t=>t.id===selected)
  const was=()=>original.pages.find(t=>t.id===selected)
  const locked=(region)=>!!(was().locks?.includes(region)||page().locks?.includes(region))
  const savedLock=key=>was().componentLocks?.find(t=>t.ref===componentRef(page(),key))
  const protectedPart=key=>!!(locked(componentArea(key))||partLock(page(),key)||savedLock(key))
  const changed=()=>!sameDesign(original,draft)
  const kinds={text:'文字',tag:'标签',card:'卡片',alert:'提示',button:'按钮',input:'输入框'}
  const labels={title:'页面标题',hint:'页面说明',list:'数据列表'}
  const ui=add(win,'dialog','','ve-dialog')
  ui.setAttribute('aria-label','可视化编辑器')
  const top=add(ui,'div','','art-bar ve-top')
  let disposed=false,lastPage=selected
  const dirty=()=>changed()||pendingInput()
  const pendingInput=()=>!!side.querySelector('.ve-request textarea')?.value.trim()||
    [...ui.querySelectorAll('[data-initial]')].some(t=>t.value!==t.dataset.initial)
  function dispose(){
    if(disposed)return
    disposed=true
    watch.disconnect()
    for(const trial of ui.querySelectorAll('dialog[open]'))trial.close()
    ui.close();ui.remove()
  }
  async function leave(){
    if(busy||operation||disposed||ui.querySelector('.ant-modal-wrap')||dirty()&&!await ask('放弃未保存的手动修改？',ui))return
    dispose()
    onLeave?.(selected)
  }
  ui.oncancel=e=>{e.preventDefault();leave()}
  ui.onclose=()=>{if(!disposed){dispose();onLeave?.(selected)}}
  btn(top,'返回画布',leave,'arrow')
  add(top,'b','可视化编辑')
  const state=add(top,'span','','ve-state')
  add(top,'div','','art-space')
  const back=btn(top,'撤销',()=>step(undo,redo),'past')
  const forward=btn(top,'重做',()=>step(redo,undo))
  btn(top,'试走草稿',preview,'eye')
  const save=btn(top,send?'保存并同步':'保存修改',commit,null,'hot')
  if(!send)save.title='仅保留在本次离线预览中，刷新后清空'
  const left=add(ui,'div','','ve-left')
  const center=add(ui,'div','','ve-center')
  const side=add(ui,'div','','ve-side')
  const toolbar=add(center,'div','','ve-tools')
  const tabs=add(toolbar,'div','','art-tabs')
  const devices=['pc','mobile'].map(key=>btn(tabs,key==='pc'?'PC 端':'移动端',()=>{platform=key;zoom=0;render()}))
  const size=add(toolbar,'small')
  add(toolbar,'div','','art-space')
  btn(toolbar,'−',()=>zoomAt((scale-.1)/scale)).title='缩小画板'
  const percent=btn(toolbar,'',()=>{zoom=0;resize();viewport.scrollTo(0,0)})
  percent.title='适应宽度'
  btn(toolbar,'＋',()=>zoomAt((scale+.1)/scale)).title='放大画板'
  const viewport=add(center,'div','','ve-viewport')
  const frame=add(viewport,'div','','ve-frame')
  const stage=add(frame,'div','','ve-stage')
  const info=add(center,'div','','ve-info')
  info.setAttribute('role','status')
  const message=t=>{info.textContent=t||'滚轮缩放画布　·　双击改文字　·　拖动调整位置　·　方向键微调'}
  const error=e=>message(({component_locked:'组件已锁定，不能修改其内容、位置或关联条件。请先解锁并保存。',region_locked:'此区已锁定，请先单独解锁并保存。',stale_section:'原型已更新。本次未写入，请保留修改内容，返回走查看新版。',view_expired:'走查已过期，请重新登录。',edit_busy:'后台正在改稿，请稍后重试。',flow_unreachable:'有画板无法到达，请检查按钮跳转。',flow_inputs:'请检查输入框名称和选项。',flow_actions:'同一页的按钮名称不能重复。',flow_page:'请检查标题和说明。',field_too_long:'原型超过大小限制，请减少示例数据。'})[e.message]||'未保存 · '+e.message)
  ui.showModal()
  const watch=new ResizeObserver(()=>resize())
  watch.observe(viewport)
  canvasWheel(viewport,zoomAt,()=>operation||busy,dx=>{viewport.scrollLeft+=dx})
  function zoomAt(factor,cx=viewport.clientWidth/2,cy=viewport.clientHeight/2){
    if(!sheet)return
    const next=Math.min(2,Math.max(.25,scale*factor))
    if(next===scale)return
    const view=viewport.getBoundingClientRect(),before=frame.getBoundingClientRect()
    const x=cx-(cx+view.left-before.left)*next/scale
    const y=cy-(cy+view.top-before.top)*next/scale
    zoom=next
    resize()
    // The editor has native scrollbars. Keep the anchor even when the scaled
    // sheet is smaller than the viewport and scrolling alone cannot align it.
    const style=getComputedStyle(viewport)
    const left=x-parseFloat(style.paddingLeft),top=y-parseFloat(style.paddingTop)
    const right=viewport.clientWidth-x-frame.offsetWidth-parseFloat(style.paddingRight)
    const bottom=viewport.clientHeight-y-frame.offsetHeight-parseFloat(style.paddingBottom)
    frame.style.margin=[top,right,bottom,left].map(v=>Math.max(0,v)+'px').join(' ')
    viewport.scrollTo(Math.max(0,-left),Math.max(0,-top))
  }
  function snapshot(){return {draft:structuredClone(draft),part,selected,platform}}
  function note(before){
    if(!sameDesign(before.draft,draft)){
      undo.push(before);if(undo.length>80)undo.shift()
      redo.length=0
    }
  }
  function change(fn){
    const before=snapshot()
    try{fn(page());note(before);render()}
    catch(e){draft=before.draft;part=before.part;render();error(e)}
  }
  function step(from,to){
    if(!from.length||busy)return
    to.push(snapshot());({draft,part,selected,platform}=from.pop());render()
  }
  function tools(){
    const changes=manualDiff(original,draft)
    state.textContent=changes.length?changes.length+' 页未保存':'v'+version+' · 已保存'
    state.classList.toggle('dirty',!!changes.length)
    back.disabled=!undo.length;forward.disabled=!redo.length;save.disabled=!changes.length
  }
  function value(key=part){
    const pg=page(),i=Number(key.split('-')[1])
    if(key==='title'||key==='hint')return pg[key]
    if(key.startsWith('action-'))return pg.actions[i].label
    if(key.startsWith('input-'))return pg.inputs[i].label
    return pg.elements?.find(t=>t.id===key)?.text
  }
  function validateText(t,n){
    if(!t||t.length>n||/[<>\x00-\x1f]|sk-[\w-]{12,}|https?:\/\//i.test(t))throw Error('请填写有效的单行文案')
  }
  function rename(raw){
    const t=raw.trim(),old=value()
    if(old===t||protectedPart(part))return
    change(pg=>{
      const i=Number(part.split('-')[1])
      validateText(t,part==='hint'||part.startsWith('extra-')?160:36)
      if(part==='title'||part==='hint')pg[part]=t
      else if(part.startsWith('action-')){
        if(pg.actions.some(a=>a.label===t))throw Error('按钮名称重复')
        pg.actions[i].label=t
      }else if(part.startsWith('input-')){
        if(draft.pages.some(q=>q.inputs?.some(f=>f.label===t)))throw Error('输入框名称重复')
        pg.inputs[i].label=t
        for(const a of pg.actions)if(a.when?.field===old){
          if(protectedPart('action-'+pg.actions.indexOf(a)))throw Error('关联的按钮已锁定，请保留原来的显示条件。')
          a.when.field=t
        }
      }else pg.elements.find(n=>n.id===part).text=t
    })
  }
  function resize(){
    if(!sheet||!ui.open)return
    if(!zoom)frame.style.margin=''
    scale=zoom||Math.min(1,Math.max(.25,(viewport.clientWidth-60)/sheet.offsetWidth))
    stage.style.transform='scale('+scale+')'
    frame.style.width=sheet.offsetWidth*scale+'px'
    percent.textContent=Math.round(scale*100)+'%'
    outline()
  }
  function outline(){
    const root=sheet.getBoundingClientRect()
    let bottom=sheet.offsetHeight
    for(const [key,{node,box}] of layers){
      const r=node.getBoundingClientRect()
      const w=r.width/scale,h=r.height/scale
      bottom=Math.max(bottom,(r.bottom-root.top)/scale+12)
      Object.assign(box.style,{left:(r.left-root.left)/scale+'px',top:(r.top-root.top)/scale+'px',width:w+'px',height:h+'px'})
      box.classList.toggle('picked',key===part)
      box.classList.toggle('protected',protectedPart(key))
      box.classList.toggle('pinned',!!partLock(page(),key))
    }
    frame.style.height=bottom*scale+'px'
  }
  function patch(key,rect){
    const pg=page(),node=layers.get(key).node
    const num=(v,a,b)=>Math.min(b,Math.max(a,Math.round(v)))
    const old=pg.placements?.[platform]?.[key]??{x:0,y:0}
    const root=sheet.getBoundingClientRect(),r=node.getBoundingClientRect()
    const left=(r.left-root.left)/scale-old.x,top=(r.top-root.top)/scale-old.y
    const data={...old,...rect}
    if(data.w!==undefined)data.w=num(data.w,48,sheet.offsetWidth-16)
    if(data.h!==undefined)data.h=num(data.h,24,1200)
    data.x=num(data.x,-left+4,sheet.offsetWidth-left-(data.w??node.offsetWidth)-4)
    data.y=num(data.y,Math.max(-1600,-top+4),1600)
    ;((pg.placements??={})[platform]??={})[key]=data
    placeComponent(node,data);outline()
  }
  function inline(box){
    if(protectedPart(part))return message('此组件受保护，请检查右侧的组件锁和分区锁。')
    if(value()===undefined){side.querySelector('input')?.focus();return}
    const field=textField(stage,false,'ve-inline')
    const fieldHost=field.closest('.pa-control')??field
    field.value=value();field.dataset.initial=field.value;field.maxLength=part==='hint'||part.startsWith('extra-')?160:36
    field.setAttribute('aria-label','行内文案')
    const w=Math.min(sheet.offsetWidth-20,Math.max(200,box.offsetWidth))
    Object.assign(field.style,{left:Math.min(box.offsetLeft,sheet.offsetWidth-w-5)+'px',top:box.offsetTop+'px',width:w+'px'})
    field.onkeydown=e=>{
      e.stopPropagation()
      if(e.isComposing)return
      if(e.key==='Enter')field.blur()
      if(e.key==='Escape'){e.preventDefault();field.onblur=null;fieldHost.remove()}
    }
    field.onblur=()=>{fieldHost.remove();rename(field.value)}
    field.focus();field.select()
  }
  function layer(node){
    const key=node.dataset.part,box=add(stage,'div','','ve-hit')
    box.dataset.key=key
    if(partLock(page(),key))box.append(patrolGlyph('lock'))
    box.tabIndex=0
    const grip=add(box,'i','','ve-grip')
    layers.set(key,{node,box})
    box.onpointerdown=e=>{
      if(e.button!==0||busy)return
      e.preventDefault()
      part=key;box.focus({preventScroll:true});outline();inspector()
      if(protectedPart(key))return
      const rect=page().placements?.[platform]?.[key]??{x:0,y:0}
      operation={before:snapshot(),sx:e.clientX,sy:e.clientY,rect,w:node.offsetWidth,h:node.offsetHeight,resize:e.target===grip}
      box.setPointerCapture(e.pointerId)
    }
    box.onpointermove=e=>{
      if(!operation||!box.hasPointerCapture(e.pointerId))return
      const {sx,sy,rect,w,h,resize}=operation
      const dx=(e.clientX-sx)/scale,dy=(e.clientY-sy)/scale
      if(!operation.moved&&Math.hypot(dx,dy)<3)return
      operation.moved=true
      patch(key,resize?{w:w+dx,h:h+dy}:{x:rect.x+dx,y:rect.y+dy})
    }
    box.onlostpointercapture=()=>{
      if(!operation)return
      if(operation.moved){note(operation.before);tools();inspector()}
      operation=null
    }
    box.ondblclick=()=>inline(box)
  }
  function render(){
    const pg=page()
    message()
    devices.forEach((b,i)=>b.classList.toggle('on',platform===['pc','mobile'][i]))
    stage.replaceChildren();layers.clear()
    stage.style.width=(platform==='mobile'?390:944)+'px'
    sheet=draw(stage,pg,draft,platform)
    size.textContent=sheet.offsetWidth+' px'
    if(part.startsWith('action-')){
      const active=sheet.querySelector('[data-part="'+part+'"]')
      if(active?.hidden){
        for(const t of sheet.querySelectorAll('.j-actions button'))t.hidden=false
        message('正在显示条件按钮。进入试走后按真实条件显示。')
      }
    }
    for(const node of sheet.querySelectorAll('[data-part]'))if(!node.hidden&&node.offsetWidth)layer(node)
    if(!layers.has(part))part='title'
    left.replaceChildren()
    add(left,'h4','流程页面')
    for(const [i,item] of draft.pages.entries()){
      const t=btn(left,item.title,async()=>{
        if(item.id===selected||busy||operation)return
        if(!pendingInput()||await ask('放弃未提交的输入，切换画板？',ui))select(item.id,true)
      },null,'ve-page'+(item===pg?' on':''))
      t.prepend(add(t,'small',String(i+1).padStart(2,'0')))
      if(item.locks?.length||item.componentLocks?.length)add(t,'span','锁','ve-lock-badge')
    }
    const kit=pg.kits?.[platform]?.widgets
    add(left,'h4',kit?'项目组件与基础组件':'基础组件')
    const tray=add(left,'div','','ve-palette')
    for(const [type,label] of Object.entries(kinds)){
      if(type==='input'&&!pg.inputs)continue
      const b=btn(tray,label,()=>insert(type))
      b.prepend(add(b,'span',({tag:'＃',text:'T',card:'▤',alert:'ⓘ',button:'▣',input:'▭'})[type]))
      if(kit?.[type])add(b,'small',kit[type])
      b.setAttribute('aria-label',label);b.draggable=true
      b.ondragstart=e=>e.dataTransfer.setData('application/x-patrol',type)
      b.title=(kit?.[type]??label)+' · 拖到画板或单击添加'
    }
    add(left,'p','单击或拖入画板。组件文案和跳转双端共用，位置和尺寸分端保存。')
    resize();inspector();tools();layers.get(part)?.box.focus({preventScroll:true})
    if(lastPage!==selected){lastPage=selected;onPage?.(selected)}
  }
  function unique(prefix,all){
    let text=prefix,i=2
    while(all.includes(text))text=prefix.slice(0,30)+' '+i++
    return text
  }
  function insert(kind,text,at,existing){
    if(!Object.hasOwn(kinds,kind))return
    const before=page()
    if(locked(kind==='button'?'actions':'body'))return message('目标分区已锁定，请选择未锁定的区域。')
    change(pg=>{
      if(kind==='button'){
        if(pg.actions.length>=5)throw Error('每页最多 5 个按钮')
        const to=draft.pages.find(t=>t.id!==selected)
        const a=existing?structuredClone(existing):to?{op:'next',to:to.id}:{op:'restart'}
        if(a.to===selected||a.when&&!pg.inputs?.some(t=>t.label===a.when.field&&t.options?.includes(a.when.equals)))
          throw Error('目标页不能使用这个按钮的跳转或条件')
        a.label=unique(text??(to?'下一步':'重新开始'),pg.actions.map(t=>t.label))
        part='action-'+pg.actions.length;pg.actions.push(a)
      }else if(kind==='input'){
        if(!pg.inputs||pg.inputs.length===8)throw Error('请选择可添加输入框的表单页')
        const label=unique(text??'补充信息',draft.pages.flatMap(t=>(t.inputs??[]).map(f=>f.label)))
        part='input-'+pg.inputs.length;pg.inputs.push({label})
      }else{
        if(pg.elements?.length>=16)throw Error('每页最多 16 个补充组件')
        let i=1
        while(pg.elements?.some(t=>t.id==='extra-'+i))i++
        part='extra-'+i
        ;(pg.elements??=[]).push({id:part,kind,text:text??({tag:'新标签',card:'补充说明',alert:'请核对当前信息',text:'双击修改文字'})[kind]})
      }
    })
    if(at&&layers.has(part)&&page()===before){
      const node=layers.get(part).node,b=node.getBoundingClientRect()
      const w=Math.min(node.offsetWidth,platform==='pc'?260:200)
      patch(part,{x:(at.x-b.left)/scale-w/2,y:(at.y-b.top)/scale-node.offsetHeight/2,...(node.offsetWidth>w?{w}:{})})
      inspector();tools()
    }
  }
  stage.ondragover=e=>{if(e.dataTransfer.types.includes('application/x-patrol'))e.preventDefault()}
  stage.ondrop=e=>{e.preventDefault();insert(e.dataTransfer.getData('application/x-patrol'),null,{x:e.clientX,y:e.clientY})}
  function inspector(){
    side.replaceChildren()
    const pg=page(),area=componentArea(part),protect=protectedPart(part)
    const node=layers.get(part)?.node
    if(!node)return
    const i=Number(part.split('-')[1])
    const item=pg.elements?.find(t=>t.id===part)
    const act=part.startsWith('action-')?pg.actions[i]:null
    const kind=item?.kind??(act?'button':'input')
    add(side,'h4','当前组件')
    const header=add(side,'div','','ve-component')
    add(header,'h3',labels[part]??kinds[kind])
    const ref=componentRef(pg,part),pin=partLock(pg,part),pending=!pin&&savedLock(part)
    const toggle=btn(header,pin?'已锁定':pending?'待解锁':'锁定组件',()=>change(t=>{
      if(pin){
        t.componentLocks=t.componentLocks.filter(v=>v.ref!==ref)
        if(!t.componentLocks.length)delete t.componentLocks
      }else (t.componentLocks??=[]).push(pending??{ref,...(act?{primary:primaryEligible(pg,i)}:{})})
    }),'lock','ve-pin'+(pin||pending?' secured':''))
    toggle.setAttribute('aria-label',pin?'解锁此组件':pending?'撤销解锁':'锁定此组件')
    toggle.setAttribute('aria-pressed',String(!!pin))
    toggle.title=pin?'解锁此组件':pending?'撤销本次解锁':'只保护选中组件，其他组件仍可编辑'
    if(pending)add(side,'p','保存解锁后，重新进入即可编辑。')
    else if(locked(area))add(side,'p','当前组件受分区保护。请在下方管理分区锁。')
    else if(pin)add(side,'p','仅锁定此组件，其他组件仍可修改。')
    if(node.dataset.component)add(side,'small',node.dataset.component)
    function field(host,label,text,apply,number=false){
      const row=add(host,'label',label)
      if(number&&controls?.number)return controls.number(row,label,text,apply,protect)
      const input=textField(row)
      if(number)input.type='number'
      input.value=text;input.dataset.initial=input.value
      input.disabled=protect
      input.onchange=()=>apply(number?Math.round(Number(input.value)):input.value)
      input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)input.blur()}
      return input
    }
    const val=value()
    if(val!==undefined)field(side,'文案',val,rename)
    if(part==='list')pg.fields.forEach((name,index)=>field(side,'列 '+(index+1),name,x=>change(t=>{
      validateText(x.trim(),36)
      if(t.fields.includes(x.trim())&&x.trim()!==name)throw Error('列名重复')
      t.fields[index]=x.trim()
    })))
    if(act?.to){
      const options=draft.pages.filter(t=>t.id!==selected).map(t=>({label:t.title,value:t.id}))
      chooseValue(add(side,'label','点击后跳转'),options,act.to,value=>change(t=>{t.actions[i].to=value}),protect)
    }
    const rect=pg.placements?.[platform]?.[part]??{}
    const metrics=add(side,'div','','ve-metrics')
    for(const [k,label,n] of [['x','横向偏移',0],['y','纵向偏移',0],['w','宽度',node.offsetWidth],['h','高度',node.offsetHeight]])
      field(metrics,label,rect[k]??n,v=>change(()=>patch(part,{[k]:v})),true)
    const row=add(side,'div','','ve-pair')
    btn(row,'还原位置尺寸',()=>change(t=>{delete t.placements[platform][part]})).disabled=protect||!pg.placements?.[platform]?.[part]
    if(item||act||part.startsWith('input-'))btn(row,'删除',remove).disabled=protect
    if(pg.actions.length>1){
      const options=pg.actions.map((a,i)=>({label:a.label+(partLock(pg,'action-'+i)?' · 已锁定':'')+(a.when?' · '+a.when.equals:'') ,value:'action-'+i}))
      chooseValue(add(side,'label','选择操作（含条件按钮）'),[{value:'',label:'选择按钮'},...options],act?part:'',value=>{if(value){part=value;render()}})
    }
    add(side,'h4','分区保护')
    for(const key of Object.keys(names)){
      const on=pg.locks?.includes(key)
      const b=btn(side,'',()=>change(t=>{
        if(on){
          t.locks=t.locks.filter(k=>k!==key)
          if(!t.locks.length)delete t.locks
        }else(t.locks??=[]).push(key)
      }),null,'ve-protect'+(key===area?' focus':'')+(on?' secured':''))
      add(b,'span',names[key]);add(b,'strong',on?'已锁定':locked(key)?'待解锁':'未锁定')
      b.setAttribute('aria-label',(on?'解锁':'锁定')+names[key])
      b.setAttribute('aria-pressed',String(on))
    }
    add(side,'p','分区锁覆盖区内所有组件。两种锁均对 PC 和移动端生效。')
    if(send?.owner&&!protect&&(send.engine==='live'||act||part==='hint')){
      const details=fold(side,'请 Agent 修改此处','ve-request')
      const input=textField(details,true)
      input.placeholder='描述希望怎么修改';input.maxLength=360
      const ask=btn(details,'发送改稿要求',()=>request(input.value.trim()),'spark','wide')
      ask.disabled=changed()
      if(changed())add(details,'p','请先保存手改，再发送要求。')
    }
  }
  function remove(){
    if(protectedPart(part)||!part.match(/^(extra|action|input)-/))return
    change(pg=>{
      const [type,suffix]=part.split('-'),i=Number(suffix)
      if(type==='extra'){
        pg.elements=pg.elements.filter(t=>t.id!==part)
        if(!pg.elements.length)delete pg.elements
      }else{
        const rows=type==='action'?pg.actions:pg.inputs
        if(rows.length===1)throw Error('请保留最后一个原生组件。')
        if(type==='input'&&pg.actions.some(a=>a.when?.field===rows[i].label))throw Error('该字段控制按钮显示，不能直接删除。')
        rows.splice(i,1)
      }
      for(const r of Object.values(pg.placements??{})){
        delete r[part]
        if(type!=='extra')for(let n=i+1;n<=8;n++){
          const key=type+'-'+n
          if(r[key]){r[type+'-'+(n-1)]=r[key];delete r[key]}
        }
      }
      part='title'
      validate()
    })
  }
  function validate(){
    checkLocks(original,draft,true)
    if(JSON.stringify(draft).length>32000)throw Error('field_too_long')
    if(draft.pages.length>1&&!draft.pages.some(t=>t.actions.some(a=>['finish','again','restart'].includes(a.op))))throw Error('请保留流程结束操作。')
    for(const [i,pg] of draft.pages.entries())if(pg.actions.length&&!pg.actions.some(a=>!a.when&&(a.op!=='back'||i!==0)))
      throw Error('需要一个无条件可用的按钮。')
    const ids=new Set([draft.pages[0].id])
    for(const key of ids)for(const a of draft.pages.find(t=>t.id===key).actions)if(a.to)ids.add(a.to)
    if(ids.size!==draft.pages.length)throw Error('flow_unreachable')
  }
  function preview(){
    try{validate()}catch(e){error(e);return}
    const dialog=add(ui,'dialog','','art-trial')
    const bar=add(dialog,'div','','art-bar')
    btn(bar,'退出试走',()=>dialog.close(),'arrow')
    add(bar,'b','手改草稿 · 尚未保存')
    dialog.showModal()
    walkFlow(dialog,id,{...canvasSpec(draft),version:version+1,layout:'flow',trialDevice:platform},{readonly:true})
    dialog.oncancel=e=>e.stopPropagation()
    dialog.onkeydown=e=>e.stopPropagation()
    dialog.onclose=()=>{dialog.querySelector('.journey').cancelSpeech();dialog.remove()}
  }
  async function submit(fn){
    if(busy)return
    busy=true;ui.inert=true;message('正在提交…')
    try{await fn();ui.close()}
    catch(e){error(e)}
    finally{busy=false;ui.inert=false}
  }
  async function commit(){
    if(!changed())return
    try{validate()}catch(e){error(e);return}
    if(send&&!await ask('将 '+manualDiff(original,draft).length+' 页修改保存为 v'+(version+1)+' 并同步给原会话？已有确认和 PRD 正文需复核。',ui))return
    submit(()=>saved(draft,selected,platform))
  }
  function request(text){
    if(!text)return message('请填写修改要求。')
    if(changed()||protectedPart(part))return
    const pg=page(),node=layers.get(part).node
    const anchor=node.dataset.mark??pg.title
    const where=(platform==='pc'?'PC':'移动端')+' / '+pg.title+' / '+part
    const data={id,version,page:selected,anchor,path:where,text,automatic:true}
    if(node.dataset.spot){
      const s=sheet.getBoundingClientRect(),r=node.getBoundingClientRect()
      const x=Math.max(0,Math.min(9999,Math.round((r.left+r.width/2-s.left)/s.width*10000)))
      const y=Math.max(0,Math.min(9999,Math.round((r.top+r.height/2-s.top)/s.height*10000)))
      data.context={region:{spot:node.dataset.spot,targets:[anchor],box:[x,y,1,1],point:true,offset:[5000,5000],
        size:[sheet.offsetWidth,sheet.offsetHeight],...(platform==='mobile'?{device:platform}:{})}}
    }
    submit(()=>requested(data))
  }
  ui.onkeydown=e=>{
    e.stopPropagation()
    if(busy||operation||e.isComposing||e.target.closest('.ant-modal-root,.ant-select-dropdown'))return
    if(e.target.closest('input,select,textarea')){
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();e.target.blur();commit()}
      return
    }
    const key=e.key.toLowerCase(),modifier=e.metaKey||e.ctrlKey
    if(modifier){
      if(key==='z')e.shiftKey?step(redo,undo):step(undo,redo)
      else if(key==='y')step(redo,undo)
      else if(key==='s')commit()
      else if(key==='c'||key==='d'){
        const t=page().elements?.find(t=>t.id===part)
        const act=part.startsWith('action-')?page().actions[Number(part.split('-')[1])]:null
        clip={kind:t?.kind??(act?'button':'text'),text:value()??'列表说明',act:structuredClone(act)}
        if(key==='d')insert(clip.kind,clip.text,null,clip.act)
      }else if(key==='v'&&clip)insert(clip.kind,clip.text,null,clip.act)
      else return
      e.preventDefault();return
    }
    if(key==='delete'||key==='backspace'){e.preventDefault();remove();return}
    if(key==='enter'&&e.target.matches('.ve-hit')){inline(e.target);return}
    if(!key.startsWith('arrow')||protectedPart(part))return
    e.preventDefault()
    const n=e.shiftKey?10:1,rect=page().placements?.[platform]?.[part]??{x:0,y:0}
    const before=snapshot()
    patch(part,{x:rect.x+(key==='arrowleft'?-n:key==='arrowright'?n:0),y:rect.y+(key==='arrowup'?-n:key==='arrowdown'?n:0)})
    note(before);tools();inspector()
  }
  function select(key,discard){
    if(pendingInput()&&!discard)return false
    if(!draft.pages.some(pg=>pg.id===key)||busy||operation)return false
    selected=key;part='title';frame.style.margin='';viewport.scrollTo(0,0);render()
    return true
  }
  render()
  return {
    state:()=>({dirty:dirty(),busy:!!(busy||operation||ui.querySelector('dialog[open]')),page:selected}),
    select,dispose
  }
}
