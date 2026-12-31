export const spec={
  impact:[['id'],'只读变更范围、本人待办与已返回依据，按 key 处理。'],
  change:[['id','cursor','topic','request'],'先读 impact 取 cursor，再按主题核实一项拟议变更。权限用 permission.history，文件期限用 business.retention。原型手改自动分析，不重复派发。'],
  assign_change:[['id','key','member'],'多个候选人时只指派一个已授权的负责人。'],
  resolve_change:[['id','key','result','answer','source'],'回填本人变更核实结果 fact 或 gap，提供脱敏依据。'],
  verify_for:[['id','stamp','topic','build','caseId','result','summary','source'],'登记单个已确认主题的研发自测。展示用 display.page，跨主题用 verify。'],
  verify:[['id','stamp','build','caseId','result','summary','source'],'研发自测。已确认章节，构建和用例编号，passed/failed/blocked，实际结果与依据。只记录，不代为执行。'],
  assist:[['id'],'在本角色原会话接收分配给本人的澄清点。waiting 继续等待，按每个 key 独立答复。'],
  answer_point:[['id','number','key','result','answer','source'],'只答本人的一个澄清点。result 为 fact 或 gap，说明依据或缺失的资料。'],
  inbox:[['id'],'只读获取本人待处理的原型意见、区域及可修改的流程。'],
  revise:[['id','stamp','json'],'一次发布改版及回复。文件含 flow 和 replies 数组，每项含 number、reply。CLI 传文件路径，MCP 传 JSON。'],
  flow:[['id','stamp','json'],'按页面和跳转生成多步流程。CLI 最后一个参数为本地 JSON 文件，MCP 直接传 JSON 字符串。'],
  remark:[['id','stamp','page','anchor','path','text'],'登记原会话中的走查意见。page 用页面 id，anchor 用页面标题或控件原名。'],
  address:[['id','stamp','number','reply'],'逐项记录修改或保留理由，处理意见不等于批准原型。'],
  prototype:[['id','stamp','layout','title','fields','filters','actions','examples','note'],'生成低保真原型。list、form 或 detail。字段逗号分隔，无筛选或数据用短横线，行间用竖线。'],
  feedback:[['id','stamp','text'],'汇总本人对当前原型的修改意见，待修改期间不允许确认。'],
  accept:[['id','stamp','reference'],'明确获得用户原型确认后引用 user-编号，仍需分开授权 PRD。'],
  preview:[['id'],'保存当前原型的本地可交互 HTML，不写 Hub。'],
  live:[['id'],'在本机打开原会话走查，返回 ref。立即用 follow，禁止结束本轮。'],
  follow:[['id','ref'],'等待本页反馈。design_changed 同步产品新稿，不回写，继续 follow。waiting 继续 follow，收到后 deliver，ended 才结束。'],
  deliver:[['id','ref','stamp','json'],'传 JSON 字符串。按单点 key 与 number 独立处理，追问用 question、委派用 delegate、改文案用 label 或 hint。单条支持 label、hint、question。成功后继续 follow。'],
  lookup:[['query'],'按主题键或关键词查项目规范和当前实现，区分来源。'],
  ask:[['id','revision','topic','text'],'登记未决问题，先复用已有 topic。同人跨角色合并，权限分开。'],
  decide:[['id','stamp','topic','status','value','source'],'负责人记录 open/proposed/confirmed/standard/linked。confirmed 的 source 必须为 user-加答复引用。technical.* 先提议，再原样引用本章同主题前后端一致的 fact。'],
  document:[[],'导出当前共创 PRD、JSON、修订历史和设计图。'],
  compose:[['id','stamp','product','title','method','goal','boundary','acceptance'],'默认写入共创章节，不设固定评审。仅有具体问题时用 consult。'],
  consult:[['id','stamp','role','member','topic','page','question'],'向一名实际负责者问一个具体问题。page 用页面 id 或短横线。'],
  respond:[['id','stamp','number','state','answer','source'],'回答本人收到的具体问题，给出事实依据 fact 或缺口 gap。'],
  section:[['id','stamp','product','title','method','goal','boundary','acceptance','front','back','ui'],'提交本人章节。有图板的章节先用图板 stamp，无图板的新章节 stamp 用 new，修改用原章 stamp。评审工号按角色分别填写，多个用逗号隔开。'],
  review:[['id','revision','previous','result','analysis'],'写本人意见。首次 previous 为 new，后续用本人该角色旧 receipt。result 为 agree 或 block。'],
  approve:[['id','stamp'],'负责人本人确认全部意见后，按当前章节 stamp 确认。已授权计划会按变更范围更新，返回 incremental 时先核对差异，不要重复排程。'],
  next:[[], '查询本席位最新任务、问题或证据。无副作用，可重复。'],
  intake:[['text'],'仅记录产品原话，待澄清。'],
  locate:[['topic'],'用户明确确认告警列表后填告警批量导出。'],
  answer:[['field','value'],'按当前问题的 field 和用户选择答复。'],
  correct:[['field','value'],'用户要求改正未发布的选项，旧稿作废。'],
  draft:[['method','goal','boundary','acceptance'],'生成待确认稿。method 为 handbook 或 fallback。'],
  publish:[['ticket'],'产品用户确认本稿后才提交 ticket。'],
  withdraw:[['revision'],'用户明确要求撤回当前需求时使用。'],
  summarize:[['ticket','summary'],'向产品回填复验结论，写出实际分数与局限。'],
  submit:[['ticket','symbol','prediction','analysis'],'基于 next 的源码回答。prediction 为 match 或 gap，analysis 至少十字且引用 symbol。']
}
export const methods=(role,book)=>role==='pm'?['next','document','lookup','preview']:book&&role==='devtest'?['next','document','lookup','preview','verify','verify_for']:book?['next','document','lookup','ask','preview',...(role==='product'?['impact','change','assign_change','live','follow','deliver','compose','consult','section','approve','decide','flow','inbox','revise','remark','address','prototype','feedback','accept']:['assist','answer_point','respond','review','impact','resolve_change'])]:
  (role==='product'?['next','intake','locate','answer','correct','draft','publish','revise','withdraw','summarize']:['next','submit'])
const legacyRevise=[['revision','field','value','method','goal','boundary','acceptance'],'用户明确同意改版后提交完整新稿。']
export const definition=(k,book)=>!book&&k==='revise'?legacyRevise:spec[k]
export const tools=(role,book)=>methods(role,book).map(k=>{
  const [required,description]=definition(k,book)
  return {name:'patrol_'+k,description,inputSchema:{type:'object',properties:Object.fromEntries(required.map(f=>[f,{type:'string'}])),required,additionalProperties:false}}
})
