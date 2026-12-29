// The optional internal search connector can suggest IDs, never inject facts.
// Queries and authorized topic IDs go to an operator-configured executable.
import {spawn} from 'node:child_process'
import {isAbsolute} from 'node:path'
import {check} from './common.mjs'
import {brief} from './knowledge.mjs'
const libs=['norms','implementation']
let active=0
export async function external(result){
  const exe=process.env.PATROL_VECTOR_ADAPTER
  if(!exe)return null
  if(!isAbsolute(exe)||active>=4)return {fallback:true}
  const {projectNo,projectVersion,query,knowledge}=result
  const libraries=Object.fromEntries(libs.map(k=>[k,{revision:knowledge[k]?.revision??0,topics:knowledge[k]?.topics??[]}]))
  active++
  try{
    const data=await new Promise((resolve,reject)=>{
      const child=spawn(exe,[],{stdio:['pipe','pipe','ignore'],timeout:3000,killSignal:'SIGKILL',
        env:{PATH:process.env.PATH,LANG:'C.UTF-8'}})
      const fail=()=>reject(Error('search_failed'))
      let text=''
      child.once('error',fail);child.stdin.on('error',fail)
      child.stdout.setEncoding('utf8')
      child.stdout.on('data',v=>{text+=v;if(text.length>32000)child.kill('SIGKILL')})
      child.once('close',code=>code===0&&text.length<=32000?resolve(text):fail())
      child.stdin.end(JSON.stringify({projectNo,projectVersion,query,libraries}))
    })
    const out=JSON.parse(data)
    check(out.projectNo===projectNo&&out.projectVersion===projectVersion&&Array.isArray(out.hits)&&out.hits.length<=20,'wrong_scope')
    for(const r of out.hits)check(libs.includes(r.library)&&r.revision===libraries[r.library].revision&&libraries[r.library].topics.includes(r.topic),'wrong_scope')
    return out.hits
  }catch{return {fallback:true}}finally{active--}
}
export function mergeHits(book,result,ranked){
  if(!Array.isArray(ranked)||ranked.some(r=>book[r.library]?.revision!==r.revision)){
    result.search='local_fallback'
    return
  }
  for(const lib of libs){
    const rows=ranked.filter(r=>r.library===lib).map(r=>book[lib].items.find(i=>i.topic===r.topic)).filter(Boolean).map(r=>result.hits[lib].find(i=>i.topic===r.topic)??brief(r))
    const exact=result.hits[lib].filter(t=>t.topic===result.query||t.score>=1)
    const all=[...exact,...rows,...result.hits[lib]]
    result.hits[lib]=all.filter((item,i)=>all.findIndex(t=>t.topic===item.topic)===i).slice(0,5)
  }
  result.search='hybrid'
}
