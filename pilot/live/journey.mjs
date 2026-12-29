import {check} from './common.mjs'
import {validKit,componentKey} from './studio.mjs'
import {clean} from './knowledge.mjs'
const shape=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k))
const many=(items,n)=>Array.isArray(items)&&items.length>0&&items.length<=n
const label=t=>clean(t,1,36)
const unique=values=>values.length===new Set(values).size
const options=v=>many(v,10)&&v.every(label)&&unique(v)
export function journey(book,text){
  let data
  try{data=JSON.parse(text.replace(/^\uFEFF/,''))}catch{throw Error('flow_json')}
  check(shape(data,['title','note','pages','defaultDevice'])&&label(data.title)&&clean(data.note,2,240)&&many(data.pages,12),'flow_fields')
  const pref=book.norms?.items?.find(t=>t.topic==='display.defaultDevice'&&t.level!=='reference')
  if(['pc','mobile'].includes(pref?.value)&&(data.defaultDevice===undefined||pref.level==='must'))data.defaultDevice=pref.value
  check(data.defaultDevice===undefined||['pc','mobile'].includes(data.defaultDevice),'flow_device')
  const {pages}=data
  const ids=pages.map(p=>p?.id)
  check(unique(ids)&&ids.every(v=>typeof v==='string'&&/^[a-zA-Z][\w-]{0,23}$/.test(v)),'flow_ids')
  const edges=new Map(),inputs=[]
  for(const p of pages){
    check(shape(p,['id','title','type','presentation','hint','fields','rows','inputs','actions','design','columnOrder','kits','locks','componentLocks','placements','elements'])&&label(p.title)&&clean(p.hint,1,160)&&
      (p.presentation===undefined||p.presentation==='dialog'&&p!==pages[0])&&
      ['list','form','summary','task','result','history'].includes(p.type),'flow_page')
    if(p.locks!==undefined)check(Array.isArray(p.locks)&&unique(p.locks)&&
      p.locks.every(k=>['heading','body','actions'].includes(k)),'flow_locks')
    if(p.elements!==undefined)check(Array.isArray(p.elements)&&p.elements.length<=16&&p.elements.every(t=>
      shape(t,['id','kind','text'])&&typeof t.id==='string'&&/^extra-[a-z0-9]{1,16}$/.test(t.id)&&
      ['text','card','tag','alert'].includes(t.kind)&&clean(t.text,1,160))&&unique(p.elements.map(t=>t.id)),'flow_elements')
    if(p.componentLocks!==undefined){
      check(many(p.componentLocks,32)&&p.componentLocks.every(t=>
        shape(t,['ref','primary'])&&typeof t.ref==='string'&&
        (t.ref.startsWith('action:')?typeof t.primary==='boolean':t.primary===undefined))&&
        unique(p.componentLocks.map(t=>t.ref)),'flow_locks')
      check(p.componentLocks.every(t=>componentKey(p,t.ref)),'component_locked')
    }
    if(p.placements!==undefined){
      check(shape(p.placements,['pc','mobile']),'flow_placements')
      const keys=['title','hint',...(p.type==='list'?['list']:[]),...(p.elements??[]).map(t=>t.id)]
      if(Array.isArray(p.inputs))p.inputs.forEach((_,i)=>keys.push('input-'+i))
      if(Array.isArray(p.actions))p.actions.forEach((_,i)=>keys.push('action-'+i))
      for(const [device,rects] of Object.entries(p.placements)){
        check(shape(rects,keys),'flow_placements')
        const max=device==='pc'?944:390
        for(const r of Object.values(rects))check(shape(r,['x','y','w','h'])&&
          [r.x,r.y].every(Number.isInteger)&&Math.abs(r.x)<max&&Math.abs(r.y)<=1600&&
          (r.w===undefined||Number.isInteger(r.w)&&r.w>=48&&r.w<=max)&&
          (r.h===undefined||Number.isInteger(r.h)&&r.h>=24&&r.h<=1200),'flow_placements')
      }
    }
    if(p.kits!==undefined)check(shape(p.kits,['pc','mobile'])&&Object.keys(p.kits).length>0&&
      Object.values(p.kits).every(validKit),'flow_kit')
    if(p.design!==undefined)check(shape(p.design,['heading','body','actions'])&&
      Object.values(p.design).every(t=>['paper','ink','mint'].includes(t)),'flow_design')
    if(p.type==='list'){
      check(options(p.fields)&&many(p.rows,20)&&p.rows.every(row=>Array.isArray(row)&&row.length===p.fields.length&&row.every(v=>clean(v,1,72))),'flow_rows')
      const order=p.columnOrder
      if(order!==undefined)check(Array.isArray(order)&&order.length===p.fields.length&&unique(order)&&
        order.every(i=>Number.isInteger(i)&&i>=0&&i<p.fields.length),'flow_columns')
    }else check(!p.fields&&!p.rows&&p.columnOrder===undefined,'flow_rows')
    if(p.type==='form'){
      check(many(p.inputs,8),'flow_inputs')
      for(const f of p.inputs){
        check(shape(f,['label','initial','options','required'])&&label(f.label)&&(f.required===undefined||typeof f.required==='boolean')&&
          (f.initial===undefined||clean(f.initial,1,80))&&(f.options===undefined||options(f.options)&&(!f.initial||f.options.includes(f.initial))),'flow_inputs')
        inputs.push(f.label)
      }
    }else check(!p.inputs,'flow_inputs')
    if(pages.length===1&&Array.isArray(p.actions)&&p.actions.length===0){edges.set(p.id,[]);continue}
    check(many(p.actions,5)&&unique(p.actions.map(a=>a?.label)),'flow_actions')
    if(p.presentation==='dialog')check(p.actions.some(a=>a?.op==='back'&&!a.when),'flow_dialog_close')
    check(p.actions.some(a=>a&&!a.when&&a.op!=='back'||(p!==pages[0]&&a?.op==='back'&&!a.when)),'flow_condition')
    const targets=[]
    for(const a of p.actions){
      check(shape(a,['label','op','to','when'])&&label(a.label),'flow_actions')
      if(a.when!==undefined){
        check(shape(a.when,['field','equals'])&&p.inputs?.some(f=>f.label===a.when.field&&f.options?.includes(a.when.equals)),'flow_condition')
      }
      if(['next','submit','finish','fail','retry'].includes(a.op)){
        check(ids.includes(a.to)&&a.to!==p.id,'flow_target')
        targets.push(a.to)
      }else{
        check(['back','download','restart','again'].includes(a.op)&&a.to===undefined,'flow_actions')
        check(a.op!=='download'||p.type==='history','flow_actions')
      }
    }
    edges.set(p.id,targets)
  }
  check(unique(inputs),'flow_inputs')
  const visited=new Set([ids[0]])
  for(const id of visited)for(const target of edges.get(id))visited.add(target)
  check(visited.size===ids.length,'flow_unreachable')
  check(pages.slice(1).every(p=>p.presentation==='dialog')||pages.some((p,i)=>
    p.actions.some(a=>['finish','restart','again'].includes(a.op))||
    (i>0&&p.presentation!=='dialog'&&p.actions.every(a=>a.op==='back'))),'flow_end')
  return {layout:'flow',...data,normsRevision:book.norms?.revision??0,implementationRevision:book.implementation?.revision??0}
}
export function checkedRegion(page,anchor,r){
  const choices=[page.title,...page.actions.map(a=>a.label),...(page.fields??[]),...(page.inputs??[]).map(t=>t.label)]
  check(shape(r,['box','size','targets','image','spot','point','offset','device'])&&(r.device===undefined||r.device==='mobile')&&Array.isArray(r.box)&&r.box.length===4&&
    r.box.every(i=>Number.isInteger(i)&&i>=0&&i<=10000)&&r.box[2]>0&&r.box[3]>0&&
    r.box[0]+r.box[2]<=10000&&r.box[1]+r.box[3]<=10000&&
    Array.isArray(r.size)&&r.size.length===2&&r.size.every(i=>Number.isInteger(i)&&i>0&&i<100000)&&
    Array.isArray(r.targets)&&r.targets.length<=16&&unique(r.targets)&&r.targets.every(t=>choices.includes(t))&&
    anchor===(r.targets[0]??page.title),'comment_region')
  if(r.spot!==undefined){
    const labels=new Map([['title',page.title]])
    page.actions.forEach((a,i)=>labels.set('action-'+i,a.label))
    page.inputs?.forEach((a,i)=>labels.set('input-'+i,a.label))
    page.fields?.forEach((f,i)=>{
      labels.set('field-'+i,f)
      page.rows.forEach((_,row)=>labels.set('cell-'+row+'-'+i,f))
    })
    check(!r.image&&r.targets.length===1&&labels.get(r.spot)===anchor,'comment_region')
  }
  if(r.image!==undefined){
    check(shape(r.image,['slot','version'])&&typeof r.image.slot==='string'&&Number.isSafeInteger(r.image.version)&&r.targets.length===0,'comment_region')
  }
  if(r.point!==undefined)check(r.point===true&&r.box[2]===1&&r.box[3]===1,'comment_region')
  if(r.offset!==undefined)check(r.point&&r.spot&&Array.isArray(r.offset)&&r.offset.length===2&&
    r.offset.every(v=>Number.isInteger(v)&&v>=0&&v<=10000),'comment_region')
  return {box:r.box,size:r.size,targets:r.targets,...(r.device?{device:r.device}:{}),...(r.spot?{spot:r.spot}:{}),...(r.image?{image:r.image}:{}),
    ...(r.point?{point:true}:{}),...(r.offset?{offset:r.offset}:{})}
}
export function recordComment(p,pageId,anchor,path,text,extra,origin){
  check(p?.layout==='flow'&&!p.accepted,'prototype_closed')
  const page=p.pages.find(t=>t.id===pageId)
  check(page&&[page.title,...page.actions.map(a=>a.label),...(page.fields??[]),...(page.inputs??[]).map(t=>t.label)].includes(anchor),'comment_anchor')
  check(clean(path,1,400),'comment_fields')
  let context={}
  if(extra!==undefined){
    try{context=JSON.parse(extra)}catch{throw Error('comment_context')}
    check(shape(context,['region','voice'])&&[undefined,true].includes(context.voice),'comment_context')
    if(context.region!==undefined){
      context={region:checkedRegion(page,anchor,context.region),...(context.voice?{voice:true}:{})}
    }
  }
  check(clean(text,1,context.voice?Infinity:240),'comment_fields')
  check(context.voice||context.region||anchor!==page.title||!/(这[里个块]|那[里个块]|此处)/.test(text),'comment_location')
  const notes=p.comments??=[]
  const existing=!origin&&notes.find(n=>!n.origin&&n.version===p.version&&n.page===pageId&&n.anchor===anchor&&n.path===path&&n.text===text&&JSON.stringify(n.region)===JSON.stringify(context.region)&&n.voice===context.voice)
  if(existing)return {note:existing,duplicate:true}
  check(notes.length<120,'comment_limit')
  const note={number:notes.length+1,version:p.version,page:pageId,title:page.title,anchor,path,text,...context,...(origin?{origin}:{})}
  notes.push(note)
  return {note}
}
