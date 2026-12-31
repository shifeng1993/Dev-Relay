import {check,hash} from './common.mjs'
import {clean} from './knowledge.mjs'

// Each checklist item has one source clause. Suggested probes do not add
// business rules. Preserve commas in conditional expressions and decimal points.
const probes = [
  ['permission',/权限|越权|角色|登录|授权|本人可/, '用有权和无权的测试身份分别操作，核对可见范围及接口结果'],
  ['boundary',/超过|至少|至多|以内|以下|以上|小于|大于|上限|下限|边界|不满|[≤≥]/, '分别构造临界值及相邻有效取值，核对边界两侧的结果'],
  ['empty',/无记录|为空|空列表|无数据|零条|(?<![0-9])0 条/, '使用空结果和有数据的对照样本，核对展示与可用操作'],
  ['error',/异常|失败|超时|重试|错误/, '在隔离环境复现异常，核对提示与恢复行为'],
  ['filter',/筛选|查询条件|重置|清空/, '准备匹配和不匹配记录，操作筛选并清空，核对结果范围'],
  ['export',/导出|下载/, '对照查询结果与测试文件，核对记录范围和内容'],
  ['normal',/.+/, '按需求执行对应操作，逐项比对实际结果和预期'],
]
// Derive numeric oracles only for an unambiguous, positive assertion.
// Thresholds supply suggested test data, never a fabricated expected result.
function probesFor(text) {
  const n=text.match(/(?:超过|不满|至少|至多|小于|大于|上限为?|下限为?)\s*(\d{1,9})\s*(?:条|个|次|行)/)
    ??text.match(/(\d{1,9})\s*(?:条|个|次|行)(?:以内|以下|以上)/)
  if(n)return {inputs:[Number(n[1])-1,Number(n[1]),Number(n[1])+1].filter(v=>v>=0)}
  const count=text.match(/^(?:查询后|查询结果|列表|页面|接口)?(?:应|应当)?(?:显示|返回|共计)\s*(\d{1,9})\s*条(?:记录|数据)?$/)
  const status=text.match(/^(?:接口|请求)?(?:应)?(?:返回|响应)\s*(?:HTTP|状态码为?)\s*([1-5]\d\d)$/i)
  return count||status?{equals:Number((count??status)[1])}:{}
}
export function acceptanceClauses(text) {
  return text.split(/[。；;\n]+|(?=\s+\d+[、)）]\s*)/u)
    .map(v=>v.trim().replace(/^(?:[-*]\s+|\d{1,3}(?:[、)）]|\.(?!\d)))\s*/,'').trim()).filter(Boolean)
}
export function selfTestPlan(p,row,build) {
  const clauses = acceptanceClauses(row.acceptance)
  const cases = [...new Set(clauses)].map(expected=>{
    const [kind,,action] = probes.find(([,re])=>re.test(expected))
    return {caseId:'AC-'+hash([row.id,expected]).slice(0,16),kind,action,expected,...probesFor(expected)}
  })
  const stamp = hash([p.id,row.confirmed,p.product,build,cases]).slice(0,24)
  return {stamp,build,product:p.product,cases}
}
const shape=(o,keys)=>o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).every(k=>keys.includes(k))
const safe=v=>clean(v,2,120)&&!/(?:password|secret|cookie|token|api[_-]?key|authorization)\s*[:=]|[\\/]{2}|(?:^|\s)(?:[A-Za-z]:[\\/]|\/)|[\w.-]+@[\w.-]+/i.test(v)
export function reconcile(plan,data) {
  if(typeof data==='string'){
    check(data.length<=32768,'invalid_assertions')
    try { data=JSON.parse(data) } catch { throw Error('invalid_assertions') }
  }
  if(data===undefined)data={stamp:plan.stamp,assertions:[]}
  check(shape(data,['stamp','assertions'])&&Array.isArray(data.assertions)&&data.assertions.length<=plan.cases.length,'invalid_assertions')
  check(data.stamp===plan.stamp,'stale_assertions')
  const remaining=new Map(plan.cases.map(c=>[c.caseId,c]))
  const refs=new Set(),seen=new Set(), passed=[],failed=[],blocked=[]
  for(const item of data.assertions){
    check(shape(item,['caseId','result','ref','actual','observed']),'invalid_assertions')
    const {caseId,result,ref,actual,observed}=item
    const spec=remaining.get(caseId)
    check(spec&&!seen.has(caseId)&&(observed===undefined||spec.equals!==undefined&&Number.isSafeInteger(observed))&&['passed','failed','blocked'].includes(result)&&safe(ref)&&safe(actual)
      &&!/^(?:未通过|失败|不通过|failed|blocked)$/i.test(actual.trim())&&/^[\p{L}\p{N}_][\p{L}\p{N}_.#:/-]*$/u.test(ref)&&!refs.has(ref)
      &&!/^([已全均部测试]*通过|成功|pass(ed)?|ok|true|success)[.。!！]*$/i.test(actual.trim()),'invalid_assertions')
    refs.add(ref)
    seen.add(caseId)
    if(result==='passed'&&spec.equals!==undefined&&observed===undefined)continue
    remaining.delete(caseId)
    if(result==='blocked')blocked.push(caseId)
    else if(result==='failed'||spec.equals!==undefined&&observed!==spec.equals)failed.push(caseId)
    else passed.push(caseId)
  }
  const missing=[...remaining.keys()]
  return {stamp:plan.stamp,complete:passed.length>0&&passed.length===plan.cases.length,
    passed,missing,failed,blocked,assertions:data.assertions}
}
