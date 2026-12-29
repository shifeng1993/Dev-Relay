// Render only prototype data. Playback never dispatches events to the live page.
function playTrace(outer,n,add,button,renderReplay,mark){
  const {pages,steps}=n.trace
  const dialog=add(outer,'dialog','','trace-dialog')
  const head=add(dialog,'div','','trace-head')
  add(head,'strong','语音澄清 · v'+n.version)
  const close=button(head,'×',()=>dialog.close())
  close.setAttribute('aria-label','关闭回放')
  add(dialog,'p',n.text||'待补充说明','trace-caption')
  const markers=[]
  const track=add(dialog,'div','','trace-jumps')
  steps.forEach((frame,i)=>{
    if(!frame.region)return
    const number=markers.length+1
    const label='#'+number+' '+(frame.region.point?'点标注':'框选')
    const tab=button(track,label,()=>seek(i))
    tab.title=pages.find(t=>t.id===frame.page).title+' · '+frame.region.targets.join('、')
    markers.push({frame,number,tab,label,i})
  })
  const stage=add(dialog,'div','','trace-stage')
  const footer=add(dialog,'div','','trace-foot')
  let pos=0,timer,playing=false
  let rate=1
  const toggle=()=>playing?pause():resume()
  const speed=value=>{rate=value;if(playing){clearTimeout(timer);run()}}
  function nativeFooter(){
    const play=button(footer,'播放',toggle,'j-primary')
    const choice=add(footer,'select')
    choice.setAttribute('aria-label','播放速度')
    for(const v of [1,2,4])add(choice,'option',v+'×').value=v
    choice.onchange=()=>speed(Number(choice.value))
    const prev=button(footer,'上一步',()=>seek(pos-1))
    const range=add(footer,'input')
    range.type='range';range.min=0;range.max=steps.length-1;range.value=0
    range.setAttribute('aria-label','操作进度')
    range.oninput=()=>seek(Number(range.value))
    const next=button(footer,'下一步',()=>seek(pos+1))
    const count=add(footer,'small')
    return ()=>{
      range.value=pos;prev.disabled=!pos;next.disabled=pos===steps.length-1
      count.textContent=(pos+1)+' / '+steps.length
      play.textContent=playing?'暂停':pos===steps.length-1?'重播':'播放'
    }
  }
  const update=outer.journeyUI?.playback(footer,{steps:steps.length,seek,toggle,speed})??nativeFooter()
  const inputs=pages.flatMap(pg=>pg.inputs??[]).filter(f=>f.options)
  function paint(){
    const f=steps[pos],pg=pages.find(t=>t.id===f.page),prior=steps[pos-1]
    const act=pages.find(t=>t.id===prior?.page)?.actions[f.action]
    const marker=markers.find(m=>m.i===pos)
    const action=marker?.label??act?.label??({start:'开始讲解',choose:'更改勾选',filter:'筛选列表',input:'填写表单',jump:'切换页面',reset:'重新演练',end:'结束讲解'})[f.event]
    stage.replaceChildren()
    add(stage,'strong',(f.ms/1000).toFixed(1)+' s　'+action+'　→　'+pg.title,'trace-step')
    update(pos,playing,rate)
    if(markers.length||outer.journeyUI){
      for(const m of markers)m.tab.setAttribute('aria-pressed',String(m===marker))
      if(marker)track.scrollLeft=marker.tab.offsetLeft-track.offsetLeft-track.clientWidth/2
      const card=add(stage,'div','','trace-surface')
      let start=pos
      while(start>0&&steps[start-1].page===f.page&&['mark','end'].includes(steps[start].event))start--
      renderReplay(card,pages,f,markers.filter(m=>m.i>=start&&m.i<=pos))
      return
    }
    const card=add(stage,'div','','trace-sheet')
    add(card,'h3',pg.title)
    const chosen=f.selected.flatMap((arr,i)=>arr.map(r=>pages[i].rows[r][0]))
    add(card,'small','已选 '+chosen.length+' 项'+(f.phase?'　·　'+f.phase+'　·　第 '+f.attempt+' 次':'')+(f.error?'　·　校验未通过':''))
    if(pg.rows){
      const table=add(card,'table')
      const header=add(table,'tr')
      const order=pg.columnOrder??pg.fields.map((_,i)=>i)
      for(const h of ['',...order.map(i=>pg.fields[i])])add(header,'th',h)
      for(const i of f.visible){
        const tr=add(table,'tr')
        const checked=f.selected[pages.indexOf(pg)].includes(i)
        if(checked)tr.className='trace-chosen'
        add(tr,'td',checked?'☑':'☐')
        for(const j of order)add(tr,'td',pg.rows[i][j])
      }
      if(!f.visible.length)add(card,'p','没有匹配的记录')
    }else{
      if(chosen.length)add(card,'p',chosen.join('、'))
      for(const input of pg.inputs??[])add(card,'p',input.label+'　'+(input.options?input.options[f.choices[inputs.indexOf(input)]]:'自由输入已隐藏'))
      if(pg.type==='history')add(card,'p','已生成 '+f.files+' 条记录　·　最新一条下载 '+f.downloads+' 次')
    }
    const actions=add(card,'div','','trace-actions')
    for(const a of pg.actions){
      if(a.when&&inputs.find((v,i)=>v.label===a.when.field&&v.options[f.choices[i]]===a.when.equals)===undefined)continue
      add(actions,'span',a.label)
    }
  }
  function pause(){playing=false;clearTimeout(timer);update(pos,playing,rate)}
  function seek(i){playing=false;clearTimeout(timer);pos=i;paint()}
  function run(){
    paint()
    if(pos===steps.length-1)return pause()
    timer=setTimeout(()=>{pos++;run()},Math.max(350,Math.min(5000,steps[pos+1].ms-steps[pos].ms)/rate))
  }
  function resume(){if(pos===steps.length-1)pos=0;playing=true;run()}
  dialog.onclose=()=>{clearTimeout(timer);dialog.remove()}
  dialog.showModal()
  if(mark&&markers[mark-1])seek(markers[mark-1].i)
  else resume()
}
