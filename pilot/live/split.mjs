// Split the corrected script only. Timing hints stay in the browser and expire with the draft.
export function planVoice(text,steps,timing=[]){
  const marks=steps.filter(f=>f.event==='mark')
  const written=text.trim()
  const nums='零一二三四五六七八九十'
  const headers=[...written.matchAll(/(?:第([一二三四五六七八九十]|\d+)\s*(?:个标注|个点|个问题|个(?=[，、:：\s])|处|点|项)|#\s*(\d+)|(?:^|[\s。；])([1-9]\d*)[、.](?!\d))\s*[，、:：]?/gu)]
  const parts=new Map()
  if(headers.length>1||marks.length>1&&headers.length===1){
    for(const [i,h] of headers.entries()){
      const raw=h[1]||h[2]||h[3],number=Number(raw)||nums.indexOf(raw)
      if(number<=0||parts.has(number)||number>Math.max(marks.length,marks.length<2?headers.length:0)){
        parts.clear();break
      }
      const value=written.slice(h.index+h[0].length,headers[i+1]?.index).trim()
      if(value)parts.set(number,value)
    }
  }
  let phrases=written.split(/[。！？；;\n]+/u).map(t=>t.trim()).filter(Boolean)
  if(phrases.length<=1){
    const clauses=written.split(/[，,]\s*(?:然后|另外|最后|还有|再就是|接下来|其次|同时)/u).map(t=>t.trim()).filter(Boolean)
    if(clauses.length>1)phrases=clauses
  }
  // One unmarked narrative stays intact unless there are separate requests.
  if(marks.length<2){
    const list=parts.size===headers.length&&parts.size>1?Array.from({length:parts.size},(_,i)=>parts.get(i+1)):
      phrases.length>1&&phrases.every(v=>/前端|后端|设计|权限|改成|改为|需要|希望|请|支持|增加|移除|调整|删除|字号|间距|跳转|保留|展示|显示|新增|必须|禁止|允许/.test(v))?phrases:[]
    return list.map(value=>({mark:marks.length,text:value,to:'auto'}))
  }
  if(!parts.size&&!headers.length){
    const segments=timing.filter(t=>t.text.trim())
    if(segments.length===marks.length&&segments.map(v=>v.text).join(' ')===written&&
        segments.every((v,i)=>Math.abs(v.ms-marks[i].ms)<=15000)){
      segments.forEach((v,i)=>parts.set(i+1,v.text))
    }else if(phrases.length===marks.length){
      phrases.forEach((v,i)=>parts.set(i+1,v))
    }
  }
  return marks.map((_,i)=>({mark:i+1,text:parts.get(i+1)??'',to:'auto'}))
}

export function routeVoice(value){
  const roles=[['back',/后端|接口|权限|鉴权|主管.*(?:组员|他人)|(?:记录|文件).*保留.*天|保留期限|服务端|导出上限|最多.*条|并发|幂等/],
    ['front',/前端|交互|返回.*保留|保留.*勾选|点击后|跳转|筛选.*保留/],
    ['ui',/设计师|视觉|配色|字号|间距|颜色|\bUI\b/i]]
  const hits=roles.filter(([,pattern])=>pattern.test(value))
  return hits.length===1?hits[0][0]:hits.length?'product':null
}
