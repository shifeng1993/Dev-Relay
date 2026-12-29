import {fileName} from './prototype.mjs'
import {filename} from './media.mjs'
import {partName} from './studio.mjs'
import {check} from './common.mjs'
import {clean as safe} from './knowledge.mjs'
export const labels={product:'产品',front:'前端',back:'后端',ui:'UI',qa:'旧演练',devtest:'研发自测'}
export const reviewers=['front','back','ui']
export function precheck(args){
  check(Array.isArray(args)&&args.length<=12&&args.every(a=>typeof a==='string'),'invalid_args')
  if(args[0]==='review'){
    check(args.length===6&&['agree','block'].includes(args[4]),'review_fields')
    check(args[5].length<=500&&args[5].trim().length>=6,'review_length')
    check(safe(args[5],6),'review_text')
  }
  check(args.every((a,i)=>a.length<=500||(args[0]==='remark'&&i===7&&a.length<=1600)||(['flow','revise'].includes(args[0])&&i===3&&args.length===4&&a.length<=32000)||(args[0]==='visual'&&i===7&&args.length===8&&a.length<=5600000)),'field_too_long')
}
export function renderBook(doc){
  const safeText=s=>String(s).replace(/[<>&\[\]#*_\x60|]/g,c=>'\\'+c)
  const lines=['# '+safeText(doc.title),'',safeText(doc.projectNo)+' / '+safeText(doc.projectVersion)+'　文档版本 '+doc.edition,
    '',doc.sections.length+' 条需求，'+doc.contributors+' 名实际贡献人。'+(doc.complete?'所有当前需求均已确认。':'仍在共创。'),
    '','人数按工号去重。确认仅代表本轮 PRD 意见已归集，实际开发、测试和上线需另行核实。']
  if(doc.knowledge){
    lines.push('','## 项目资料','')
    for(const [k,label] of [['norms','项目规范'],['implementation','当前实现']]){
      const pack=doc.knowledge[k]
      lines.push('- '+label+'　'+(pack?safeText(pack.baseline)+' · 修订 '+pack.revision+(pack.sample?' · 演练样本':''):'未提供'))
    }
    for(const t of doc.knowledge.pinned)lines.push('- '+safeText(t.topic)+' · '+t.level+' · '+safeText(t.applies)+'　'+safeText(t.text)+'（'+safeText(t.source)+'）')
    for(const t of doc.knowledge.differences)lines.push('- 待核对差异　'+safeText(t.topic)+' · 规范 '+safeText(t.expected)+' · 现状 '+safeText(t.observed))
  }
  function visuals(t){
    if(t.requirementText)lines.push('','### 需求原文','',...t.requirementText.split('\n').map(line=>'> '+safeText(line)),'')
    for(const q of t.consults??[])lines.push('- '+labels[q.role]+' · '+safeText(q.topic)+' · '+safeText(q.question)+'　'+
      (q.paused?'已暂停':({open:'待解答',gap:'缺依据',fact:'已答复',check:'条件变化，待复核'})[q.state])+(q.answer?'　'+safeText(q.answer)+'（'+safeText(q.source)+'）':''))
    const p=t.prototype
    if(p){
      lines.push('','### 交互原型 · v'+p.version,'','['+safeText(p.title)+']('+fileName(t.id,p)+')　'+(p.accepted?'产品已确认原型 · '+safeText(p.accepted):'讨论中，不能定稿'),
        '',(p.layout==='flow'?'页面　':'字段　')+(p.fields??p.pages.map(q=>q.title)).map(safeText).join('、'),'','操作　'+(p.actions??p.pages.flatMap(q=>q.actions.map(a=>a.label))).map(safeText).join('、'),
        '','讨论重点　'+safeText(p.note),'','样例数据及模拟交互不作为验收依据。')
      if(p.layout==='flow'){
        lines.push('','### 页面与跳转','', '预览设备　PC 端与移动端，初始默认'+(p.defaultDevice==='mobile'?'移动端':'PC 端')+'。浏览器偏好可切换。','')
        for(const [platform,name] of [['pc','PC 端'],['mobile','移动端']]){
          const kit=p.pages[0]?.kits?.[platform]
          if(kit)lines.push(name+'组件参考　'+safeText([...Object.values(kit.widgets??{}),kit.primary,kit.density,kit.list,kit.radius!==undefined?'圆角 '+kit.radius+'px':''].filter(Boolean).join('、'))+'（原型映射，未验证实际组件实现）','')
        }
        for(const page of p.pages){
          lines.push('- '+safeText(page.title)+' · '+safeText(page.hint))
          for(const item of page.elements??[])lines.push('  - '+safeText(item.text))
          if(page.componentLocks?.length)lines.push('  - 组件锁　'+page.componentLocks.map(t=>safeText(partName(t.ref))).join('、'))
          if(page.locks?.length)lines.push('  - 产品锁定　'+page.locks.map(k=>({heading:'标题区',body:'内容区',actions:'操作区'})[k]).join('、'))
          for(const a of page.actions)lines.push('  - '+safeText(a.label)+(a.when?'（'+safeText(a.when.field)+' = '+safeText(a.when.equals)+'）':'')+' → '+safeText(p.pages.find(t=>t.id===a.to)?.title??({back:'返回上一页',download:'模拟下载最新记录',restart:'重新开始',again:'保留历史并重来'})[a.op]??a.op))
        }
        for(const n of p.comments??[]){lines.push('- 走查 '+n.number+' · v'+n.version+' · '+safeText(n.title)+' / '+safeText(n.anchor)+(n.region?(n.region.device==='mobile'?' · 移动端框选 ':' · 框选 ')+safeText(n.region.image?n.region.image.slot+' v'+n.region.image.version:n.region.targets.join('、')||'区域')+' ['+n.region.box.map(v=>v/100+'%').join(', ')+']':'')+(n.voice?' · 语音草稿':'')+'　'+safeText([n.text,...(n.details??[])].join(' · 补充 '))+'　'+(n.reply?'处理说明　'+safeText(n.reply):'待处理'))
          for(const e of n.work?.thread??[])lines.push('  - '+(labels[e.role]??e.role)+' · '+safeText(e.text)+(e.source?'（'+safeText(e.source)+'）':''))
        }
      }
      if(p.filters?.length)lines.push('','筛选　'+p.filters.map(safeText).join('、'))
      if(p.feedback)lines.push('','待修改　'+safeText(p.feedback))
      if(t.needsDraft)lines.push('','原型已改变，当前正文待修订。')
    }
    for(const v of t.visuals??[]){
      lines.push('',(v.fidelity==='low'?'低保真 UE':'高保真 UI')+' · '+safeText(v.slot)+' v'+v.version+' · '+safeText(v.topic)+'　'+safeText(v.caption),
        '','![设计参考]('+filename(v)+')','')
    }
  }
  for(const t of doc.boards??[]){lines.push('','## 待澄清 · '+safeText(t.id));visuals(t)}
  for(const t of doc.sections){
    lines.push('','## '+safeText(t.id)+' · '+safeText(t.title),'',
      '所属产品 '+safeText(t.product)+'　产品负责人 '+safeText(t.owner)+'　修订 '+t.revision+'　'+t.state,
      '','**目标与来源**　'+safeText(t.goal),'','**范围**　'+safeText(t.boundary),'','**验收条件**　'+safeText(t.acceptance),
      '','写作方式自报 '+t.method+'　贡献人数 '+t.contributors+(t.selfReviewed?'　有负责人兼任的意见':''),
      '','### 决策与待核实事项','')
    visuals(t)
    for(const d of t.decisions??[]){
      lines.push('- '+({confirmed:'用户答复（工具记录）',standard:'沿用规范',linked:'跨章引用',open:'未决',proposed:'建议待确认',check:'依据已变，待复核'})[d.status]+'　'+safeText(d.topic)+'　'+safeText(d.value)+' · '+safeText(d.source))
      for(const ref of d.refs)lines.push('  - '+(ref.library==='norms'?'规范':'现状')+' · '+safeText(ref.baseline)+' · '+safeText(ref.source)+'　'+safeText(ref.text))
    }
    for(const q of t.agenda??[])lines.push('- '+(q.action==='resolve'?'待决定':q.action==='reference'?'已有答复':'独立核对权限')+' · '+safeText(q.topic)+' · '+q.requests.map(r=>labels[r.role]+' '+safeText(r.text)).join(' / '))
    if(!t.decisions?.length&&!t.agenda?.length)lines.push('未登记结构化决策。')
      if(t.impacts?.length){
        lines.push('','**变更依据（技术回执不代替业务决定）**')
        for(const c of t.impacts)lines.push('- '+[c.topic,c.request,c.state,c.answer,c.source].filter(Boolean).map(safeText).join(' · '))
      }
    if(t.devTests?.length){
      lines.push('','### 研发自测记录','','按构建和用例记录，由研发提供依据，未自动核验。')
      for(const e of t.devTests)lines.push('- '+[e.state,'修订 '+e.revision,e.build,e.caseId,({passed:'通过',failed:'失败',blocked:'阻塞'})[e.result],e.summary,e.source].map(safeText).join(' · '))
    }
    if(!t.focused)lines.push('','### 协作意见','')
    for(const r of reviewers)for(const id of t.assignments[r]){
      const n=t.notes.find(v=>v.role===r&&v.employeeNo===id)
      lines.push('- '+labels[r]+' · '+safeText(id)+(id===t.owner?'（本人兼任）':'')+'　'+(!n?'待补充':(n.result==='agree'?'同意　':'待解决　')+safeText(n.analysis)))
    }
  }
  if(doc.history){
    lines.push('','## 变更记录','')
    for(const e of doc.history)lines.push('- '+safeText(e.time)+' · '+safeText(e.id)+' · 修订 '+e.revision+' · '+e.op+' · '+(labels[e.role]??'管理端'))
  }
  return lines.join('\n')+'\n'
}
