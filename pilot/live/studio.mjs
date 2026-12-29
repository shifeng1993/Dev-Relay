// Shared by the Hub and standalone HTML. A local change can replace only
// the chosen blocks. Navigation, conditions and the other boards stay intact.
export function canvasSpec({title,note,pages,defaultDevice}){
  return structuredClone({title,note,pages,...(defaultDevice?{defaultDevice}:{})})
}
export function canvasApply(base,candidate,page,blocks){
  if(page==='*')return canvasSpec(candidate)
  const output=canvasSpec(base),dest=output.pages.find(p=>p.id===page)
  const src=candidate.pages.find(p=>p.id===page)
  if(!src||!dest||!Array.isArray(blocks)||!blocks.length||
    !blocks.every(b=>['heading','body','actions'].includes(b)))throw Error('invalid_scope')
  const full=['heading','body','actions'].every(k=>blocks.includes(k))
  if(full){
    if(src.presentation===undefined)delete dest.presentation
    else dest.presentation=src.presentation
  }
  if(full&&src.type!==dest.type){
    dest.type=src.type
    for(const key of ['fields','rows','columnOrder','inputs'])delete dest[key]
  }
  for(const block of blocks){
    if(src.design?.[block]!==undefined)(dest.design??={})[block]=src.design[block]
    if(block==='heading'){dest.title=src.title;dest.hint=src.hint}
    if(block==='body'){
      if(src.elements!==undefined)dest.elements=src.elements
      if(dest.type==='list'){
        dest.rows=src.rows;dest.fields=src.fields
        if(src.columnOrder===undefined)delete dest.columnOrder
        else dest.columnOrder=src.columnOrder
      }
      if(dest.type==='form')dest.inputs=src.inputs
    }
    if(block==='actions'){
      if(src.actions?.length!==dest.actions.length)throw Error('invalid_scope')
      dest.actions.forEach((a,i)=>{a.label=src.actions[i].label})
    }
  }
  // Only a whole board can change device-level design tokens.
  if(full)for(const device of ['pc','mobile']){
    const kit=src.kits?.[device]
    if(kit&&validKit(kit))for(const key of ['primary','radius','density','list'])
      if(kit[key]!==undefined)((dest.kits??={})[device]??={})[key]=kit[key]
  }
  return output
}

// Only inert component identifiers and bounded design tokens cross the
// document boundary. Do not load scripts, remote assets or arbitrary CSS.
export function validKit(kit){
  const obj=v=>v&&typeof v==='object'&&!Array.isArray(v)
  const names=['button','input','select','form','table','card','tag','alert','empty']
  return obj(kit)&&Object.keys(kit).length>0&&Object.entries(kit).every(([key,value])=>{
    if(key==='primary')return typeof value==='string'&&/^#[a-f0-9]{6}$/i.test(value)
    if(key==='radius')return Number.isInteger(value)&&value>=0&&value<=32
    if(key==='density')return ['normal','compact','spacious'].includes(value)
    if(key==='list')return ['table','card'].includes(value)
    return key==='widgets'&&obj(value)&&Object.keys(value).length>0&&Object.entries(value).every(([kind,name])=>
      names.includes(kind)&&typeof name==='string'&&/^[a-z][\w.-]{0,35}$/i.test(name)&&!/sk-|token|password|secret/i.test(name))
  })
}
export function parseComponents(text){
  if(typeof text!=='string'||text.length>1048576||text.includes('\0'))throw Error('请选择 1 MB 以内的 UTF-8 文档')
  const doc=text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
  if(/BEGIN .*PRIVATE KEY|sk-[\w-]{12,}|bearer\s+\S+|(?:api[_-]?key|password)["']?\s*[:=]\s*["']?[\w-]{6,}/i.test(doc))
    throw Error('文档疑似含凭据，请先脱敏')
  const kit={},widgets={}
  for(const hit of doc.matchAll(/\b([a-z][a-z0-9_.-]{0,21}[-.]?)?(button|input|select|form|table|card|tag|alert|empty)\b/gi)){
    const name=hit[0],kind=hit[2].toLowerCase()
    if(hit[1]&&!/[-.]$/.test(hit[1])&&!/^[A-Z]/.test(hit[2]))continue
    if(!widgets[kind]||widgets[kind].toLowerCase()===kind&&(hit[1]||name!==kind))widgets[kind]=name
  }
  for(const [word,kind] of Object.entries({按钮:'button',输入框:'input',选择器:'select',表单:'form',表格:'table',卡片:'card',标签:'tag',空状态:'empty',警告提示:'alert'}))
    if(doc.includes(word))widgets[kind]??=kind[0].toUpperCase()+kind.slice(1)
  if(Object.keys(widgets).length)kit.widgets=widgets
  const primary=doc.match(/(?:color[-_ ]?primary|primary(?:[-_ ]?color)?|主题色|主色调|主色)["'\s|:=：]*(#[0-9a-f]{6})\b/i)
  const radius=doc.match(/(?:border[-_ ]?radius(?:[-_]base)?|radius|圆角)["'\s|:=：]*(\d{1,2})(?:px)?\b/i)
  const density=doc.match(/(?:density|密度)["'\s|:=：]*(compact|normal|spacious|紧凑|常规|宽松)/i)
  const list=doc.match(/(?:list(?:Mode|Layout)?|列表布局|列表样式)["'\s|:=：]*(table|card|表格|卡片)/i)
  if(primary)kit.primary=primary[1]
  if(radius)kit.radius=Number(radius[1])
  if(density)kit.density=({紧凑:'compact',常规:'normal',宽松:'spacious'})[density[1]]??density[1].toLowerCase()
  if(list)kit.list=/card|卡片/i.test(list[1])?'card':'table'
  else if(widgets.card&&!widgets.table)kit.list='card'
  if(!validKit(kit))throw Error('没有识别到支持的组件或样式，请核对文档和圆角范围')
  return kit
}
export function applyKit(base,kit,target){
  if(!['pc','mobile','both'].includes(target)||!validKit(kit))throw Error('invalid_kit')
  const spec=canvasSpec(base)
  for(const pg of spec.pages){
    pg.kits??={}
    for(const device of target==='both'?['pc','mobile']:[target])pg.kits[device]=structuredClone(kit)
  }
  return spec
}

// Stable region identities are shared by editor, Hub and the model preview.
// The lock covers data, behavior and geometry on both device layouts.
export function componentArea(key){
  if(['title','hint'].includes(key))return 'heading'
  return key.startsWith('action-')?'actions':'body'
}
// Labels are unique within each action/input collection and immutable while
// locked. Resolve the current index on each read, including after deletion.
export function componentRef(pg,key){
  if(key.startsWith('action-'))return 'action:'+pg.actions[Number(key.slice(7))]?.label
  if(key.startsWith('input-'))return 'input:'+pg.inputs?.[Number(key.slice(6))]?.label
  return key
}
export function componentKey(pg,ref){
  for(const kind of ['action','input'])if(ref.startsWith(kind+':')){
    if(!Array.isArray(pg[kind+'s']))return null
    const i=pg[kind+'s'].findIndex(t=>t?.label===ref.slice(kind.length+1))??-1
    return i<0?null:kind+'-'+i
  }
  if(ref==='title'||ref==='hint'||ref==='list'&&pg.type==='list'||pg.elements?.some(t=>t.id===ref))return ref
  return null
}
// A conditional predecessor can disappear during a walk. Keep the original
// eligibility for primary styling when an earlier sibling is removed.
export function primaryEligible(pg,index){
  return pg.actions.slice(0,index).every(a=>a.when)
}
export function partLock(pg,key){
  return pg.componentLocks?.find(t=>t.ref===componentRef(pg,key))
}
export function partName(ref){
  if(ref.startsWith('action:'))return '按钮「'+ref.slice(7)+'」'
  if(ref.startsWith('input:'))return '输入框「'+ref.slice(6)+'」'
  return ({title:'页面标题',hint:'页面说明',list:'数据列表'})[ref]??ref
}
export function partSnapshot(pg,ref){
  const key=componentKey(pg,ref)
  if(!key)return null
  const area=componentArea(key)
  const index=Number(key.split('-')[1])
  const value=key.startsWith('action-')?pg.actions[index]:
    key.startsWith('input-')?pg.inputs[index]:
    key==='list'?[pg.fields,pg.rows,pg.columnOrder]:
    key.startsWith('extra-')?pg.elements.find(t=>t.id===key):pg[key]
  const dependency=value?.when&&pg.inputs.find(t=>t.label===value.when.field)
  return {value,dependency,type:pg.type,presentation:pg.presentation,style:pg.design?.[area]??'paper',kits:pg.kits,
    pc:pg.placements?.pc?.[key],mobile:pg.placements?.mobile?.[key]}
}
function partMoved(prev,next,ref){
  const prop=ref.startsWith('action:')?'actions':ref.startsWith('input:')?'inputs':ref.startsWith('extra-')?'elements':null
  if(!prop)return false
  const ids=pg=>pg[prop].map(t=>prop==='elements'?t.id:prop.slice(0,-1)+':'+t.label)
  const a=ids(prev),b=ids(next),i=a.indexOf(ref),j=b.indexOf(ref)
  // Deleting a sibling can compact indices. Moving across a surviving
  // sibling or changing the index without a corresponding deletion cannot.
  return j>i||i-j>Math.max(0,a.length-b.length)||a.some((id,n)=>{
    const m=b.indexOf(id)
    return m!==-1&&(n<i)!==(m<j)
  })
}
export function regionSnapshot(pg,area){
  const rects={}
  for(const device of ['pc','mobile']){
    rects[device]=Object.fromEntries(Object.entries(pg.placements?.[device]??{}).filter(([k])=>componentArea(k)===area))
  }
  const fields={heading:['title','hint'],body:['fields','rows','columnOrder','inputs','elements'],actions:['actions']}[area]
  const dependencies=area==='actions'?pg.actions.filter(t=>t.when).map(t=>pg.inputs?.find(f=>f.label===t.when.field)):undefined
  return {type:pg.type,presentation:pg.presentation,dependencies,style:pg.design?.[area]??'paper',kits:pg.kits,rects,
    ...Object.fromEntries(fields.map(k=>[k,pg[k]]))}
}
export function sameDesign(a,b){
  const sorted=(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?
    Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)):v
  return JSON.stringify(a,sorted)===JSON.stringify(b,sorted)
}
export function checkLocks(base,spec,manual=false){
  const before=base?.pages??[],after=spec.pages
  for(const id of new Set([...before,...after].map(t=>t.id))){
    const prev=before.find(t=>t.id===id),next=after.find(t=>t.id===id)
    if(!manual&&!sameDesign(prev?.locks??[],next?.locks??[]))throw Error('lock_owner_only')
    if(!manual&&!sameDesign(prev?.componentLocks??[],next?.componentLocks??[]))throw Error('lock_owner_only')
    for(const {ref} of prev?.componentLocks??[]){
      if(!next||base.defaultDevice!==spec.defaultDevice||
        !sameDesign(partSnapshot(prev,ref),partSnapshot(next,ref))||partMoved(prev,next,ref))throw Error('component_locked')
    }
    for(const lock of next?.componentLocks??[]){
      const key=componentKey(next,lock.ref)
      if(!key)throw Error('component_locked')
      const existing=prev?.componentLocks?.find(t=>t.ref===lock.ref)
      if(existing&&!sameDesign(existing,lock))throw Error('component_locked')
    }
    for(const key of prev?.locks??[]){
      if(!next||base.defaultDevice!==spec.defaultDevice||
        !sameDesign(regionSnapshot(prev,key),regionSnapshot(next,key)))throw Error('region_locked')
      // No displaced overlay or new geometry can cover a protected component.
      if(!manual&&!sameDesign(prev.placements,next.placements))throw Error('region_locked')
    }
  }
}
export function manualDiff(base,spec){
  const changes=[]
  for(const id of new Set([...base.pages,...spec.pages].map(t=>t.id))){
    const a=base.pages.find(t=>t.id===id),b=spec.pages.find(t=>t.id===id)
    const from=base.pages.indexOf(a)+1,to=spec.pages.indexOf(b)+1
    const reordered=from&&to&&from!==to
    if(reordered||!sameDesign(a,b)){
      const areas=a&&b?['heading','body','actions'].filter(k=>!sameDesign(regionSnapshot(a,k),regionSnapshot(b,k))):[a?'removed':'added']
      const fields=Object.keys({...a,...b}).filter(k=>!sameDesign(a?.[k],b?.[k]))
      const moved={}
      for(const device of ['pc','mobile']){
        const old=a?.placements?.[device],now=b?.placements?.[device]
        if(!sameDesign(old,now))moved[device]=Object.keys({...old,...now}).filter(k=>!sameDesign(old?.[k],now?.[k]))
      }
      if(reordered)fields.push('order')
      changes.push({page:id,...(reordered?{order:{from,to}}:{}),title:(b??a).title,areas,fields,moved,locks:b?.locks??[],previousLocks:a?.locks??[],componentLocks:b?.componentLocks??[],previousComponentLocks:a?.componentLocks??[]})
    }
  }
  return changes
}

// History may restore content, never old permissions.
export function preserveLocks(base,target){
  for(const pg of target.pages){
    const prev=base.pages.find(t=>t.id===pg.id)
    for(const k of ['locks','componentLocks']){
      if(prev?.[k])pg[k]=structuredClone(prev[k])
      else delete pg[k]
    }
  }
}
