// One CPU worker per Hub, never on the HTTP event loop. No remote model calls.
import {DatabaseSync} from 'node:sqlite'
import {parentPort} from 'node:worker_threads'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {root,hash,check,scopeOf} from './common.mjs'
import * as ort from './vendor/bge/runtime.mjs'
const asset=name=>readFileSync(new URL('./vendor/bge/'+name,import.meta.url))
const words=new Map(asset('vocab.txt').toString().split(/\r?\n/).map((s,i)=>[s,i]))
ort.env.wasm.numThreads=1
const model=await ort.InferenceSession.create(asset('model_quantized.onnx'),{executionProviders:['wasm']})
function tokenize(text){
 const ids=[words.get('[CLS]')]
 for(const part of text.normalize('NFC').toLowerCase().match(/[a-z0-9]+|[^\s]/gu)??[]){
  let i=0
  while(i<part.length){
   let end=Math.min(i+50,part.length),id
   for(;end>i;end--){
    id=words.get((i?'##':'')+part.slice(i,end))
    if(id!==undefined)break
   }
   ids.push(id??words.get('[UNK]'));i=id===undefined?part.length:end
  }
 }
 return [...ids.slice(0,254),words.get('[SEP]')]
}
async function embed(text){
 const ids=tokenize(text)
 const vector=a=>new ort.Tensor('int64',BigInt64Array.from(a,BigInt),[1,ids.length])
 const out=await model.run({input_ids:vector(ids),attention_mask:vector(ids.map(()=>1)),token_type_ids:vector(ids.map(()=>0))})
 const last=out.last_hidden_state
 const cls=last.data.slice(0,last.dims[2]),norm=Math.hypot(...cls)
 return cls.map(v=>v/norm)
}
function chunks(item){
 const title=item.source.slice(0,60)
 if(!item.document)return [{body:[item.text,item.value,item.applies].join(' ')}]
 const lines=item.document.split('\n'),out=[],seen=new Set()
 let body='',from=1,to=1
 function save(){
  if(body&&!seen.has(body)){out.push({body:title+' '+body,from,to});seen.add(body)}
  body=''
 }
 for(const [i,line] of lines.entries()){
  if(!line.trim())continue
  if(/^#+\s/.test(line))save()
  for(let j=0;j<line.length;j+=175){
   const part=line.slice(j,j+175)
   if(body.length+part.length>175)save()
   if(!body)from=i+1
   to=i+1;body+=part+' '
  }
 }
 save()
 return out
}
async function search({projectNo,projectVersion,query,knowledge,priority}){
 const scope=scopeOf(projectNo,projectVersion)
 const dir=join(root,'projects',hash(scope))
 const reader=new DatabaseSync(join(dir,'workspace.sqlite'),{readOnly:true})
 let book
 try{
  const state=JSON.parse(reader.prepare('SELECT data FROM desk WHERE id=1').get().data)
  check(hash(state.scope)===hash(scope),'scope_mismatch')
  book=state.book
 }finally{reader.close()}
 const rows=[]
 for(const library of ['norms','implementation']){
  const pack=book[library]
  check(pack?.revision===knowledge[library]?.revision,'stale_library')
  for(const item of pack?.items??[]){
   for(const part of chunks(item)){
    const {body,from,to}=part
    rows.push({body,key:hash(['bge-small-zh-v1.5-q8-1',body]),library,revision:pack.revision,topic:item.topic,passage:from?{from,to}:undefined})
   }
  }
 }
 if(!rows.length)return []
 const q=await embed('为这个句子生成表示以用于检索相关文章：'+query)
 const cache=new DatabaseSync(join(dir,'semantic.sqlite'))
 try{
  cache.exec('CREATE TABLE IF NOT EXISTS embeddings(key TEXT PRIMARY KEY,vec BLOB NOT NULL)')
  const get=cache.prepare('SELECT vec FROM embeddings WHERE key=?')
  const put=cache.prepare('INSERT OR REPLACE INTO embeddings VALUES(?,?)')
  const keep=new Set(rows.map(r=>r.key))
  const del=cache.prepare('DELETE FROM embeddings WHERE key=?')
  for(const {key} of cache.prepare('SELECT key FROM embeddings').all())if(!keep.has(key))del.run(key)
  const best=new Map()
  let fresh=0,missing=false
  for(const {body,key,topic,library,revision,passage} of rows.sort((a,b)=>Number(priority.includes(b.topic))-Number(priority.includes(a.topic)))){
   const saved=get.get(key)
   let vector
   if(saved&&saved.vec.byteLength===q.byteLength)vector=new Float32Array(saved.vec.slice().buffer)
   else{
    if(fresh>=40){missing=true;continue}
    vector=await embed(body)
    put.run(key,Buffer.from(vector.buffer));fresh++
   }
   let score=0
   for(let i=0;i<q.length;i++)score+=q[i]*vector[i]
   const id=library+'/'+topic
   if(score>0.40&&score>(best.get(id)?.similarity??0))best.set(id,{library,revision,topic,passage,similarity:+score.toFixed(4)})
  }
  return {hits:[...best.values()].sort((a,b)=>b.similarity-a.similarity).filter((r,i,all)=>r.similarity>=all[0].similarity-0.065).slice(0,4),missing}
 }finally{cache.close()}
}
let chain=Promise.resolve()
parentPort.on('message',({id,request})=>{
 chain=chain.then(async()=>{
  try{
   const result=await search(request)
   parentPort.postMessage({id,hits:result.hits??[],missing:!!result.missing})
  }catch{parentPort.postMessage({id,failed:true})}
 })
})
