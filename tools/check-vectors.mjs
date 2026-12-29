import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdirSync,mkdtempSync,rmSync,readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const home=mkdtempSync(join(tmpdir(),'vector-test-'))
process.env.PATROL21_HOME=home
try{
 const {root,transact,hash}=await import('../pilot/live/core.mjs')
 const {lookup}=await import('../pilot/live/knowledge.mjs')
 const {semantic}=await import('../pilot/live/semantic.mjs')
 const {mergeHits}=await import('../pilot/live/retrieval.mjs')
 const scope={projectNo:'DEMO',projectVersion:'R1'},dir=join(root,'projects',hash(scope))
 mkdirSync(dir,{recursive:true})
 const book={norms:{revision:1,items:['操作者只能取回自己生成的报表，其他工号无权访问。','设备掉线后检查网络连通性。','业务列表分页显示二十条。'].map((document,i)=>({topic:'technical.doc'+i,source:'说明'+i+'.md',text:'示例文档',level:'reference',document}))}}
 transact(dir,scope,(_,s)=>s.book=book,true)
 const query='同事可以下载我导出的文件吗'
 const request={...scope,...lookup(book,query)}
 for(let i=0;i<2;i++){
  const result=await semantic(request)
  assert(Array.isArray(result),'model unavailable')
  console.log(result.map(r=>r.topic+' '+r.similarity))
  assert.equal(result[0]?.topic,'technical.doc0')
  mergeHits(book,request,result)
  assert.equal(request.hits.norms[0].topic,result[0].topic)
 }
 assert((await semantic({...request,projectVersion:'R9'})).fallback)
 assert((await semantic({...request,knowledge:{norms:{revision:3}}})).fallback)
 console.log('PASS · 本地中文向量、跨说法召回、缓存复用、隔离与旧版拒绝')
}finally{rmSync(home,{recursive:true,force:true})}
