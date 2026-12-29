// A renderer only sees a copy of the structured case. It cannot advance a job.
export function localDraft({item,topic,history,questions,plans}){
  const sections=[['产品原话',item.text,item.id]]
  if(item.clarification)sections.push(['范围补充',item.clarification,'产品澄清'])
  sections.push(['已有依据',history??'还没有匹配到唯一的历史需求。',topic?.history??'待补充'])
  for(const f of topic?.fields??[]){
    if(item.answers[f.key])sections.push([f.ask,item.answers[f.key],'产品答复 · v'+item.answerVersions[f.key]])
  }
  if(item.state==='已撤回')return {title:topic?.title??'已撤回需求',sections:[...sections,['已撤回','已停止待办，旧版记录仅供追溯。','产品决定']],acceptance:[]}
  if(questions.length)sections.push(['下一句',questions[0],'待产品明确'])
  if(!questions.length&&!plans.length)sections.push(['待确认','请确认以上范围后再发起核实。','未派单'])
  const acceptance=[]
  for(const p of plans){
    const reply=item.reviews[p.module],qa=item.qa[p.module]
    if(p.api)sections.push([p.label+'的现有约束',p.api,'接口文档 · docs/api.json'])
    if(!reply)sections.push([p.label+'待核实',p.questions.join(' '),p.member.name])
    else sections.push([p.label+'核实',reply.tests.map(t=>t.name+(t.pass?'（符合）':'（有差距）')).join('。'),p.path+' · v'+reply.version])
    for(const t of qa?.tests??[])acceptance.push({...t,module:p.label,source:p.path+'#'+t.symbol,version:qa.version})
  }
  const gaps=acceptance.filter(t=>!t.pass)
  if(gaps.length)sections.push(['待产品取舍','保留目标并安排改动，还是缩小本期范围？未满足的行为为“'+gaps.map(t=>t.name).join('、')+'”。','测试复验'])
  if(acceptance.length)sections.push(['未覆盖','生产数据、真实用户权限和上线环境仍需另验。','验证边界'])
  return {title:topic?.title??'待澄清需求',sections,acceptance}
}
