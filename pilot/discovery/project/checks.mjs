// Fixtures define expectations separately from the implementations under test.
import {selection,panel,download} from './web/index.mjs'
import {exportRows,reopen,savePreference} from './service/index.mjs'
import {isDeepStrictEqual} from 'node:util'
const row={id:1,title:'过热,北区'}
// Independent page instances share persistent bytes, never a component object.
function panelCheck({write,user,reader,device,nextDevice}){
  const bytes={}
  const browser=id=>({
    setItem(k,v){bytes[id]=JSON.stringify({[k]:v})},
    getItem(k){return JSON.parse(bytes[id]??'{}')[k]??null}
  })
  if(write!==null)panel(user,browser(device)).save(write)
  return panel(reader,browser(nextDevice)).load()
}
const state={write:'折叠',device:1,nextDevice:1,user:'甲',reader:'甲'}
const query={role:'巡检员',ids:[1]}
const closed={role:'经办人',status:'已关闭'}
const forbidden=[403,'已关闭',0]
const reopened=[200,'待处理',1]
const ids=n=>Array.from({length:n},(_,i)=>i+1)
const cases={
  page:['只导出本页勾选项，不带入上一页选择',selection,{page:[1,2],selected:[1,3]},[1]],
  empty:['未勾选时不生成导出列表',selection,{page:[1,2],selected:[]},[]],
  all:['跨页筛选结果应包含第二页记录',selection,{page:[1,2],selected:[],filtered:[1,2,3]},[1,2,3]],
  csv:['CSV 中含逗号的标题保持在同一列',download,{format:'CSV',rows:[row]},'编号,标题\n1,"过热,北区"'],
  json:['JSON 保留编号与标题',download,{format:'JSON',rows:[row]},'[{"id":1,"title":"过热,北区"}]'],
  deny:['访客导出被拒绝',exportRows,{...query,role:'访客'},403],
  columns:['巡检员只能导出编号与标题',exportRows,query,[{id:1,title:'断电'}]],
  limit:['100 个编号可提交，只返回存在的记录',exportRows,{...query,ids:ids(100)},[{id:1,title:'断电'},{id:2,title:'拥塞'}]],
  over:['101 个编号拒绝整次请求',exportRows,{...query,ids:ids(101)},400],
  initial:['首次打开默认展开',panelCheck,{...state,write:null},'展开'],
  reload:['同账号同浏览器刷新后保留折叠状态',panelCheck,state,'折叠'],
  isolate:['同浏览器切换账号时不继承他人的偏好',panelCheck,{...state,reader:'乙'},'展开'],
  device:['另一浏览器初次打开保持展开',panelCheck,{...state,nextDevice:2},'展开'],
  persist:['账号偏好保存接口应返回成功',savePreference,state,200],
  open:['主管重开后进入待处理，并追加一条操作记录',reopen,{...closed,role:'主管'},reopened],
  again:['重复重开不重复写记录',reopen,{role:'主管',status:'待处理'},[409,'待处理',0]],
  guest:['访客重开被拒绝且不产生操作记录',reopen,{...closed,role:'访客'},forbidden],
  operatorNo:['经办人重开被拒绝且工单不变',reopen,closed,forbidden],
  operatorYes:['经办人可重开并追加记录',reopen,closed,reopened]
}
export function run(id){
  if(!Object.hasOwn(cases,id))throw Error('unknown_check')
  const [name,fn,input,expected]=cases[id]
  const actual=JSON.parse(JSON.stringify(fn(input)))
  return {id,name,symbol:fn===panelCheck?'panel':fn.name,expected,actual,pass:isDeepStrictEqual(actual,expected)}
}
export function sourceFor(ids){
  return [...new Set(ids.map(id=>cases[id][1]===panelCheck?panel:cases[id][1]))].map(fn=>fn.toString()).join('\n')
}
export function title(id){return cases[id][0]}
