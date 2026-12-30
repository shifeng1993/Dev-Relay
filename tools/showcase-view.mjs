// Same data-only state transitions in Hub and in the standalone Vue / React demo.
export function initial(demo){
 const values={}
 for(const page of demo.screens)for(const [i,input] of (page.inputs??[]).entries())
  values[page.id+':'+i]=input.initial??''
 return {index:0,stack:[],values,scenario:'正常',queries:{},details:null,notice:'',history:[]}
}
export function view(demo,s,set,ui){
 const {h,button,input,tag,select,table}=ui
 const screen=demo.screens[s.index]
 const change=patch=>set({...s,...patch})
 const value=i=>s.values[screen.id+':'+i]
 const controls=screen.inputs??[]
 const actions=screen.actions.filter(a=>!a.when||value(controls.findIndex(f=>f.label===a.when.field))===a.when.equals)
 function act(a){
  const back=a.op==='back'
  if(['restart','again'].includes(a.op))return set(initial(demo))
  if(!back){
   const missing=controls.find((f,i)=>f.required&&!value(i)?.trim())
   if(missing)return change({notice:'请填写'+missing.label})
  }
  const index=back?s.stack.at(-1):demo.screens.findIndex(p=>p.id===a.to)
  if(index==null||index<0)return change({notice:'已模拟「'+a.label+'」'})
  const history=a.op==='finish'?[...s.history,[String(s.history.length+1),a.label,'已完成']]:s.history
  change({index,stack:back?s.stack.slice(0,-1):[...s.stack,s.index].slice(-32),history,notice:'',details:null})
 }
 const query=s.queries[screen.id]??''
 const order=screen.columnOrder??screen.fields?.map((_,i)=>i)??[]
 const columns=screen.type==='history'?['序号','任务','状态']:order.map(i=>screen.fields[i])
 const rows=screen.type==='history'?s.history:(screen.rows??[]).map(r=>order.map(i=>r[i]))
 const filtered=rows.filter(r=>r.join(' ').toLowerCase().includes(query.trim().toLowerCase()))
 const F=(cls,...children)=>h('div',{className:cls},...children)
 const fields=controls.map((f,i)=>{
  const update=v=>change({values:{...s.values,[screen.id+':'+i]:v},notice:''})
  return h('label',{key:i},h('span',{},f.label+(f.required?' *':'')),
   f.options?select(f.label,value(i),f.options,update):input(f.label,value(i),update))
 })
 const values=demo.screens.flatMap(pg=>(pg.inputs??[]).map((f,i)=>[f.label,s.values[pg.id+':'+i]])).filter(pair=>pair[1])
 const data=screen.type==='form'?[]:columns.length?columns:values.length?['字段','内容']:[]
 const list=columns.length?filtered:values
 const main=F('rl-content',
  fields.length?F('rl-fields',...fields):null,
  ...((screen.elements??[]).map(el=>h('p',{key:el.id},el.text))),
  screen.type==='list'?F('rl-find',input('搜索演示数据',query,q=>change({queries:{...s.queries,[screen.id]:q},details:null})),tag(list.length+' 条')):null,
  data.length?(list.length?table(data,list,row=>change({details:row})):F('rl-message','没有匹配的数据')):null,
  s.details?F('rl-details',h('strong',{},'记录详情'),...data.map((name,i)=>h('p',{key:i},name+'　'+s.details[i])),button('收起详情',()=>change({details:null}))):null,
  s.notice?h('p',{role:'status'},s.notice):null,
  F('rl-actions',...actions.map(a=>button(a.label,()=>act(a),a.op!=='back'))))
 const problem=s.scenario!=='正常'
 const message={'空结果':'暂无数据','加载中':'正在加载…','请求失败':'请求失败，请重试','无权限':'没有查看权限'}
 return h('div',{className:'relay-preview',style:{'--relay-accent':screen.kit?.primary||'#5146c8','--relay-radius':(screen.kit?.radius??8)+'px'}},
  F('rl-tools',tag('模拟演示'),h('strong',{},demo.title),
   demo.screens.length>1?select('演示页面',String(s.index),demo.screens.map((p,i)=>({value:String(i),label:p.title})),v=>change({index:Number(v),stack:[...s.stack,s.index].slice(-32),details:null,notice:''})):null,
   select('演示状态',s.scenario,demo.scenarios,v=>change({scenario:v,details:null})),
   button('重置',()=>set(initial(demo)))),
  F(screen.presentation==='dialog'?'rl-card rl-dialog':'rl-card',h('h2',{},screen.title),screen.hint?h('p',{},screen.hint):null,
   problem?F('rl-message',message[s.scenario],button(s.scenario==='请求失败'?'重试':'恢复正常',()=>change({scenario:'正常'}))):main))
}
export const css='.relay-preview{font:14px/1.65 system-ui,sans-serif;color:#23314b;background:#f4f6fb;padding:20px;border-radius:14px}.relay-preview *{box-sizing:border-box}.relay-preview .rl-tools,.relay-preview .rl-find,.relay-preview .rl-actions,.relay-preview .rl-fields,.relay-preview .rl-message{display:flex;gap:12px;flex-wrap:wrap;align-items:center}.relay-preview .rl-tools strong{margin-right:auto}.relay-preview .rl-card{margin-top:18px;background:white;border-radius:12px;padding:24px;min-height:320px;border:1px solid #e7eaf2;box-shadow:0 4px 14px #14295205}.relay-preview .rl-dialog{max-width:600px;margin:24px auto;box-shadow:0 10px 32px #24386b1a}.relay-preview h2{margin:0;font-size:19px}.relay-preview p{margin:8px 0 16px;color:#536280}.relay-preview .rl-find,.relay-preview .rl-fields{margin:18px 0}.relay-preview .rl-fields label{display:grid;gap:6px;min-width:220px}.relay-preview .rl-message{justify-content:center;padding:70px 0}.relay-preview .rl-details{background:#f5f7fb;padding:16px;border-radius:10px;margin-top:14px}.relay-preview .rl-actions{margin-top:18px;justify-content:flex-end}.relay-preview .rl-find input{width:260px}.relay-preview .rl-scroll{overflow:auto}'
export function standalone(h,custom){
 const button=(label,click,primary=false)=>custom('button',label,{key:label,onClick:click,className:primary?'rl-primary':''})
 return {h,button,tag:text=>custom('tag',text,{className:'rl-tag'}),
  input:(label,value,on)=>h('input',{'aria-label':label,placeholder:label,value,onInput:e=>on(e.target.value),readOnly:false,onChange:()=>{}}),
  select:(label,value,options,on)=>h('select',{'aria-label':label,value,onChange:e=>on(e.target.value)},
   ...(!value?[h('option',{key:'',value:''},'请选择')]:[]),
   ...options.map(o=>h('option',{key:o.value??o,value:o.value??o},o.label??o))),
  table:(columns,rows,show)=>h('div',{className:'rl-scroll'},h('table',{},
   h('thead',{},h('tr',{},...columns.map((c,i)=>h('th',{key:i},c)),h('th',{},'操作'))),
   h('tbody',{},...rows.map((r,i)=>h('tr',{key:i},...r.map((v,j)=>h('td',{key:j},v)),h('td',{},button('详情',()=>show(r))))))))
 }
}
export const localCSS=css+'body{margin:0;background:#f4f6fb}main{max-width:1250px;margin:22px auto}button,input,select{border:1px solid #d7deec;border-radius:var(--relay-radius);padding:8px 13px;background:white;font:inherit;color:inherit}button,select{cursor:pointer}button:hover{color:var(--relay-accent);border-color:var(--relay-accent)}button.rl-primary{background:var(--relay-accent);color:white}.rl-tag{background:#eceaff;color:var(--relay-accent);border-radius:6px;padding:4px 10px}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--relay-accent);outline-offset:2px}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:10px 16px;border-bottom:1px solid #e5e9ef;white-space:nowrap}th{background:#f6f8fb}tbody tr:hover{background:#f7faff}'
