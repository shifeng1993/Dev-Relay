// Small, local line icons. Runtime content stays in text nodes under the original controls.
function patrolGlyph(name){
  const paths={
    trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
    lock:'M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM7 10V7a5 5 0 0 1 10 0v3M12 14v3',
    boards:'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
    past:'M3 5v5h5M3 10a9 9 0 1 1 2 8m7-11v5l3 2',
    arrow:'M11 5l-7 7 7 7M5 12h15',
    spark:'M11 4l2.5 7L20 13l-6.5 2.3L11 22l-2.5-6.7L2 13l6.5-2ZM19 2v6m-3-3h6',
    collapse:'M3 4h18v16H3ZM10 4v16m7-11-3 3 3 3',
    expand:'M3 4h18v16H3ZM10 4v16m4-11 3 3-3 3',
    page:'M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6m-6 4h4',
    keys:'M2 5h20v14H2Zm4 4h.1m4 0h.1m4 0h.1m4 0h.1M6 12h.1m4 0h.1m4 0h.1m4 0h.1M9 15h6',
    send:'M3 12 21 3l-8 18-2-8-8-1Zm8 1L21 3',
    adjust:'M4 8h7m4 0h5M4 16h2m4 0h10M11 8a2 2 0 1 0 4 0 2 2 0 1 0-4 0ZM6 16a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z',
    fit:'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
    logo:'M3 7 12 2l9 5-9 5-9-5Zm0 5 9 5 9-5M3 17l9 5 9-5',
    cursor:'M4 3 10 21l3-8 8-3L4 3ZM14 14l6 6',
    mark:'M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4M12 8v8m-4-4h8',
    stack:'M3 4h12v12H3Zm16 4h2v12H9v-1',
    chat:'M5 18h-1a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H11l-5 4v-4Zm3-7h.3m3.7 0h.3m3.7 0h.3',
    find:'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM16 16l5 5',
    mic:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10a7 7 0 0 0 14 0M12 17v5m-3 0h6',
    export:'M12 3v12m-5-5 5 5 5-5M4 14v6h16v-6',
    pane:'M3 4h18v16H3ZM9 4v16',
    local:'M3 4h18v13H3Zm9 13v4m-5 0h10',
    eye:'M2 12q10-16 20 0-10 16-20 0Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z'
  }
  const ns='http://www.w3.org/2000/svg'
  const svg=document.createElementNS(ns,'svg'),line=document.createElementNS(ns,'path')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('class','studio-icon')
  svg.setAttribute('aria-hidden','true')
  line.setAttribute('d',paths[name])
  svg.append(line)
  return svg
}
function styleJourney(outer,p,send){
  const find=s=>outer.querySelector(s)
  if(outer.parentElement?.matches('main')&&!document.querySelector('.studio-bar')){
    const bar=document.createElement('header')
    bar.className='studio-bar'
    const brand=document.createElement('strong')
    brand.textContent='巡检台'
    brand.prepend(patrolGlyph('logo'))
    const section=document.createElement('span')
    section.textContent='原型走查'
    const mode=document.createElement('small')
    mode.textContent='离线预览'
    mode.prepend(patrolGlyph('local'))
    bar.append(brand,section,mode)
    outer.before(bar)
    document.body.classList.add('studio-local')
  }
  const modes=find('.j-modes')
  modes.setAttribute('aria-label','原型走查工具')
  const bind=(node,type)=>{
    if(!node)return
    const attach=()=>{if(!node.firstElementChild?.classList.contains('studio-icon'))node.prepend(patrolGlyph(type))}
    attach()
    new MutationObserver(attach).observe(node,{childList:true})
  }
  ;['cursor','mark','mic'].forEach((type,i)=>bind(modes.children[i],type))
  bind(find('.j-submit>.j-primary'),'send')
  bind(find('.j-options'),'adjust')
  const paper=find('.j-screen')
  const levels=new Map([['严重','critical'],['警告','alert'],['提示','info'],['正常','normal']])
  function decorate(){
    const search=paper.querySelector('input[type=search]:not(.ant-select-selection-search-input)')
    if(search&&!search.previousElementSibling)search.before(patrolGlyph('find'))
    for(const cell of paper.querySelectorAll('tbody td[data-mark]')){
      const level=levels.get(cell.textContent)
      if(!level||cell.firstElementChild)continue
      const tag=document.createElement('span')
      tag.className='level '+level
      tag.textContent=cell.textContent
      cell.replaceChildren(tag)
    }
    for(const action of paper.querySelectorAll('.j-actions button')){
      if(!action.firstElementChild&&/导出|下载/.test(action.textContent))action.prepend(patrolGlyph('export'))
    }
    const track=find('.j-track')
    if(track&&!track.querySelector('small')){
      const count=document.createElement('small')
      count.textContent='共 '+p.pages.length+' 页'
      count.prepend(patrolGlyph('pane'))
      track.append(count)
    }
  }
  decorate()
  new MutationObserver(records=>{
    if(records.some(r=>r.target.classList.contains('j-scroll')||[...r.addedNodes].some(n=>n.matches?.('.j-actions,.j-between'))))decorate()
  }).observe(paper,{childList:true,subtree:true})
}

// Normalize pixel, line and page wheels. Leave scrollable content and panels
// alone, including when their scroll position reaches an edge.
function canvasWheel(surface,zoom,blocked,panX){
  surface.addEventListener('wheel',e=>{
    if(e.defaultPrevented||e.target.closest('.j-rail,.j-note-menu,.ve-inline,textarea,select'))return
    const unit=e.deltaMode===1?32:e.deltaMode===2?surface.clientHeight:1
    const dx=e.deltaX*unit,dy=e.deltaY*unit
    const horizontal=Math.abs(dx)>Math.abs(dy)
    const list=e.target.closest('.j-scroll')
    if(list&&!e.ctrlKey&&!e.metaKey&&(horizontal?list.scrollWidth>list.clientWidth:list.scrollHeight>list.clientHeight))return
    e.preventDefault()
    if(blocked())return
    if(horizontal){panX(dx);return}
    if(!dy)return
    const rect=surface.getBoundingClientRect()
    const amount=dy*((e.ctrlKey||e.metaKey) ? .005 : .0018)
    zoom(Math.exp(-Math.max(-.3,Math.min(.3,amount))),e.clientX-rect.left,e.clientY-rect.top)
  },{passive:false})
}

// Only the live prototype is transformed. Inspectors, input and controls stay
// at desktop resolution. Persist the viewport through a live revision.
function desktopCanvas(options){
  const {outer,main,banner,title,tools,points,grid,tray,add,button,pages,queueLayout,jump}=options
  outer.classList.add('canvas')
  const createViewport=paintScale=>canvasViewport({outer,main,grid,queueLayout,paintScale})
  if(window.PatrolUI?.mountCanvas)
    return window.PatrolUI.mountCanvas({...options,createViewport})

  // The standalone HTML export deliberately has no React or network dependency.
  const side=add(outer,'div','','canvas-side')
  side.append(title)
  const heading=add(side,'div','流程页面','canvas-heading')
  add(heading,'span',String(pages.length))
  const nav=add(side,'nav','','canvas-nav')
  nav.setAttribute('aria-label','跳转到原型页面')
  const tabs=pages.map((pg,i)=>{
    const b=button(nav,'',()=>jump(pg))
    const sheet=add(b,'span','','mini-sheet')
    sheet.dataset.kind=pg.type
    sheet.setAttribute('aria-hidden','true')
    for(let n=0;n<5;n++)add(sheet,'i')
    const text=add(b,'span',pg.title)
    add(text,'em','0'.repeat(i<9?1:0)+(i+1))
    return [b,add(b,'small')]
  })
  side.append(points)
  const help=add(side,'details','','canvas-help')
  const hotkeys=add(help,'summary','快捷键')
  hotkeys.prepend(patrolGlyph('keys'))
  for(const [name,key] of [['操作','Z'],['连续标注','C'],['先圈多处，再填意见','Shift C'],['按住语音澄清','右 Alt'],['缩放画布','鼠标滚轮'],['平移画布','空格 + 拖动'],['适应画布','0'],['退出标注','Esc']]){
    if(key==='右 Alt'&&!outer.classList.contains('can-speak'))continue
    const row=add(help,'div',name)
    add(row,'kbd',key)
  }
  const right=add(outer,'div','','canvas-right')
  const dock=add(right,'div','','tool-dock')
  for(const b of tools.querySelectorAll('button'))if(!b.title)b.title=b.textContent
  side.append(outer.querySelector('.trace-bar'))
  dock.append(tools)
  right.prepend(banner,tray,grid)
  const location=add(banner,'div','','canvas-location')
  function collapse(value){
    outer.classList.toggle('compact',value)
    const label=value?'展开流程页面':'收起流程页面'
    toggle.title=label
    toggle.setAttribute('aria-label',label)
    toggle.setAttribute('aria-expanded',String(!value))
    toggle.replaceChildren(patrolGlyph(value?'expand':'collapse'))
  }
  const toggle=button(location,'',()=>collapse(!outer.classList.contains('compact')))
  collapse(false)
  const crumb=add(location,'span')
  const controls=add(banner,'div','','canvas-zoom')
  const viewport=add(controls,'div','','scale-control')
  const minus=button(viewport,'−',()=>view.zoom(1/1.15))
  minus.setAttribute('aria-label','缩小')
  const reset=button(viewport,'100%',()=>view.reset())
  reset.title='原始大小'
  const plus=button(viewport,'+',()=>view.zoom(1.15))
  plus.setAttribute('aria-label','放大')
  const fitButton=button(viewport,'适应',()=>view.fitAll(),'canvas-fit')
  fitButton.title='适应画布 (0)'
  fitButton.setAttribute('aria-label','适应')
  fitButton.prepend(patrolGlyph('fit'))
  const view=createViewport(percent=>{reset.textContent=percent+'%'})
  return {...view,collapse,state:()=>({...view.state(),compact:outer.classList.contains('compact'),help:help.open}),restore(snapshot){
    collapse(!!snapshot?.compact);help.open=!!snapshot?.help
    view.restore(snapshot)
  },update(id,notes){
    const index=pages.findIndex(pg=>pg.id===id)
    crumb.textContent=pages[index].title+'　 ·　'+(index+1)+' / '+pages.length
    tabs.forEach(([b,count],i)=>{
      b.setAttribute('aria-current',id===pages[i].id?'page':'false')
      count.textContent=notes.filter(n=>!n.reply&&n.page===pages[i].id).length||''
    })
  }}
}


function canvasViewport({outer,main,grid,queueLayout,paintScale}){
  let x=0,y=0,z=1,auto=true,full=false,drag
  function paint(){
    main.style.transform='translate('+x+'px,'+y+'px) scale('+z+')'
    paintScale(Math.round(z*100))
    grid.style.backgroundPosition=x+'px '+y+'px'
    queueLayout()
  }
  function fit(){
    auto=true
    const width=(grid.clientWidth-84)/main.offsetWidth
    const height=(grid.clientHeight-44)/main.offsetHeight
    z=Math.max(.25,Math.min(1,width,full?height:Math.max(.84,height)))
    x=(grid.clientWidth-main.offsetWidth*z)/2
    y=Math.max(16,(grid.clientHeight-main.offsetHeight*z)/2)
    paint()
  }
  function zoom(factor,l=grid.clientWidth/2,t=grid.clientHeight/2){
    auto=false
    const next=Math.max(.25,Math.min(2.5,z*factor))
    x=l-(l-x)*next/z;y=t-(t-y)*next/z;z=next
    paint()
  }
  canvasWheel(grid,zoom,()=>drag||grid.querySelector('.j-picker .j-outline'),dx=>{
    auto=false;x-=dx;paint()
  })
  grid.addEventListener('pointerdown',e=>{
    if(e.target.closest('.j-rail')||drag||!(e.button===1||e.button===0&&(e.target===grid||outer.matches('.space-pan'))))return
    e.stopPropagation();e.preventDefault()
    drag={id:e.pointerId,x:e.clientX-x,y:e.clientY-y}
    grid.setPointerCapture(e.pointerId);grid.classList.add('panning')
  },true)
  grid.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return
    x=e.clientX-drag.x;y=e.clientY-drag.y;auto=false;paint()
  })
  grid.addEventListener('lostpointercapture',e=>{
    if(drag?.id===e.pointerId){drag=null;grid.classList.remove('panning')}
  })
  const observer=new ResizeObserver(()=>{if(outer.isConnected&&auto)fit()})
  observer.observe(grid);observer.observe(main)
  fit()
  return {
    fit,zoom,fitAll(){full=true;fit()},reset(){zoom(1/z)},
    dispose(){observer.disconnect()},
    reveal(node){
      const b=node.getBoundingClientRect(),frame=grid.getBoundingClientRect()
      const outside=b.left<frame.left||b.top<frame.top||b.right>frame.right||b.bottom>frame.bottom
      if(outside){
        auto=false
        x+=(frame.left+frame.right-b.left-b.right)/2
        y+=(frame.top+frame.bottom-b.top-b.bottom)/2
        paint()
      }
    },
    state:()=>({auto,x,y,z,full}),
    restore(view){
      full=!!view?.full
      if(!view||view.auto)return fit()
      ;({x,y,z,auto}=view);paint()
    }
  }
}
