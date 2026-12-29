// Browser-only simulation. Never write to the Hub or execute user-supplied scripts.
function renderPrototype(parent,id,p,send){
  if(p.layout==='flow')return walkFlow(parent,id,p,send)
  // The exported HTML embeds this file without the web bundle.
  if(window.PatrolUI?.singlePrototype)return window.PatrolUI.singlePrototype(parent,id,p,send)
  function el(host,tag,text='',name=''){
    const node=document.createElement(tag)
    node.textContent=text
    if(name)node.className='pw-'+name
    host.append(node)
    return node
  }
  function btn(host,label,fn,name=''){
    const t=el(host,'button',label,name)
    t.type='button'
    t.onclick=fn
    return t
  }
  const root=el(parent,'div','','pw')
  root.className='pw'
  const bar=el(root,'div','','bar')
  const identity=id+' · v'+p.version
  el(bar,'div',identity+'　/　低保真 · '+(p.accepted?'已确认':p.feedback?'待修改':'讨论中'),'kicker')
  const modes=el(bar,'div','','actions')
  const windowBox=el(root,'div','','screen')
  el(windowBox,'div','交互演示　/　只用示例数据，不提交业务操作','top')
  const work=el(windowBox,'div','','work')
  const notes=el(root,'div','','notes')
  el(notes,'strong','这版请看')
  el(notes,'div',p.note)
  if(p.feedback)el(notes,'div','已记录意见　'+p.feedback,'feedback')
  const draft=el(root,'details','','feedback')
  el(draft,'summary','把修改意见带回原会话')
  const text=el(draft,'textarea')
  text.placeholder='例如把下载状态挪到文件名后，再增加一个来源筛选。'
  text.rows=2
  const copy=el(draft,'div','','actions')
  const tip=el(copy,'span','只在本页起草，复制后发给原 Agent。','copy')
  const labels=['正常','空白','加载中','失败','无权限']
  let mode=0,selected=new Set(),page=0
  const rows=p.rows.length?p.rows:Array.from({length:p.layout==='list'?3:1},(_,i)=>p.fields.map(f=>f+' '+(i+1)))
  const pageSize=p.pageSize||rows.length
  const fieldValues=new Map()
  const filters=new Map()
  let action=''
  btn(copy,'复制意见',async()=>{
    if(!text.value.trim()){text.focus();return}
    const value=identity+' · '+p.title+' · '+labels[mode]+(action?' · '+action:'')+' — '+text.value.trim()
    try{await navigator.clipboard.writeText(value);tip.textContent='已复制，请粘贴回原会话。'}
    catch{text.value=value;text.select();tip.textContent='已选中，请使用系统复制。'}
  })
  const controls=labels.map((v,i)=>btn(modes,v,()=>{mode=i;paint()}))
  function paint(){
    action=''
    work.replaceChildren()
    controls.forEach((t,i)=>t.setAttribute('aria-pressed',String(i===mode)))
    const head=el(work,'div','','bar')
    el(head,'div',p.title,'title')
    if(mode){
      const msg=el(work,'div',['','暂无内容','正在加载…','加载失败，请重试','当前账号无权访问'][mode],'empty')
      btn(msg,mode===3?'重试':'返回正常状态',()=>{mode=0;paint()})
      return
    }
    const box=el(work,'div')
    const actions=el(p.layout==='list'?head:work,'div','','actions')
    const result=el(work,'div')
    result.setAttribute('aria-live','polite')
    const clear=()=>{action='';result.replaceChildren()}
    for(const [i,label] of p.actions.entries())btn(actions,label,()=>{
      clear()
      action=label
      const alert=el(result,'div','','message')
      el(alert,'strong',label+'　/　模拟操作')
      const count=selected.size
      const info=p.layout==='list'?(count?'已选择 '+count+' 项　'+[...selected].map(k=>rows[k][0]).join('、'):'尚未勾选记录，请核对操作范围。'):
        p.fields.map((f,j)=>f+' · '+(fieldValues.get(f)??rows[0][j]??'未填写')).join('　')
      el(alert,'div',info)
      const tools=el(alert,'div','','actions')
      btn(tools,'取消',clear)
      btn(tools,'模拟完成',()=>{alert.replaceChildren();el(alert,'div','已模拟「'+label+'」。没有发送数据或执行操作。');btn(alert,'关闭',clear)},'primary')
    },i===0?'primary':'')
    if(p.layout!=='list'){
      box.className='pw-form'
      for(const [i,f] of p.fields.entries()){
        const label=el(box,'label',f)
        if(p.layout==='detail')el(label,'strong',rows[0][i])
        else{
          const input=el(label,'input')
          input.placeholder='填写'+f
          input.value=fieldValues.get(f)??(p.rows.length?rows[0][i]:'')
          input.oninput=()=>{clear();fieldValues.set(f,input.value)}
        }
      }
      return
    }
    const toolbar=el(box,'div','','actions')
    const grid=el(box,'div','','scroll')
    const foot=el(box,'div','','foot')
    function populate(){
      clear()
      grid.replaceChildren();foot.replaceChildren()
      const hits=rows.map((row,k)=>({row,k})).filter(({row})=>[...filters].every(([f,v])=>{
        const index=p.fields.indexOf(f)
        return (index<0?row.join(' '):row[index]).toLowerCase().includes(v.toLowerCase())
      }))
      const shown=hits.slice(page*pageSize,(page+1)*pageSize)
      const table=el(grid,'table')
      const header=el(el(table,'thead'),'tr')
      function check(cell,label,value,onChange){
        const item=el(cell,'input')
        item.type='checkbox';item.checked=value;item.setAttribute('aria-label',label)
        item.onchange=()=>{onChange(item.checked);populate()}
      }
      const toggle=(k,checked)=>checked?selected.add(k):selected.delete(k)
      check(el(header,'th'),'选择本页',shown.length>0&&shown.every(t=>selected.has(t.k)),checked=>shown.forEach(t=>toggle(t.k,checked)))
      for(const f of p.fields)el(header,'th',f)
      const body=el(table,'tbody')
      for(const {row,k} of shown){
        const tr=el(body,'tr')
        check(el(tr,'td'),'勾选第 '+(k+1)+' 项',selected.has(k),v=>toggle(k,v))
        for(const v of row)el(tr,'td',v)
      }
      if(!shown.length)el(grid,'div','没有匹配的记录','empty')
      el(foot,'div','共 '+hits.length+' 项　已选 '+selected.size+(p.pageSize?'　每页 '+pageSize+' 条':''),'quiet')
      if(hits.length>pageSize){
        const pages=el(foot,'div','','actions')
        btn(pages,'上一页',()=>{page--;populate()}).disabled=page===0
        el(pages,'span',String(page+1))
        btn(pages,'下一页',()=>{page++;populate()}).disabled=(page+1)*pageSize>=hits.length
      }
    }
    for(const f of p.filters){
      const input=el(toolbar,'input')
      input.type='search';input.placeholder='筛选 · '+f;input.setAttribute('aria-label',f)
      input.value=filters.get(f)??''
      input.oninput=()=>{filters.set(f,input.value.trim());selected.clear();page=0;populate()}
    }
    if(p.filters.length)btn(toolbar,'重置',()=>{filters.clear();selected.clear();page=0;paint()})
    populate()
  }
  paint()
}
