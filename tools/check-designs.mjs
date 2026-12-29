import {mkdtempSync,mkdirSync,writeFileSync,rmSync,utimesSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
const home=mkdtempSync(join(tmpdir(),'ui-frames-'))
process.env.PATROL21_HOME=home
try{
 const {transact}=await import('../pilot/live/core.mjs')
 const {startDesignSync,designs,designAction}=await import('../pilot/live/designs.mjs')
 const scope={projectNo:'P',projectVersion:'R1'}
 const folder=join(home,'frames'),config=join(home,'sources.json')
 mkdirSync(folder)
 transact(home,scope,(_,s)=>s.book={sections:[{id:'A'}],journal:[],sequence:0},true)
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO1+4s0AAAAASUVORK5CYII=','base64')
 const put=(file,data)=>{const path=join(folder,file+'.png');writeFileSync(path,data);utimesSync(path,1,1)}
 put('页面甲',png);put('页面乙',png)
 writeFileSync(config,JSON.stringify([{...scope,directory:folder,requirement:'A'}]))
 const read=()=>transact(home,scope,(_,s)=>designs(s.book,'developer'))
 const sync=async()=>{const stop=startDesignSync(()=>home,config);await sleep(350);stop()}
 await sync();await sync()
 assert.deepEqual(read().map(r=>r.revision),[1,1])
 const a=read().find(t=>t.title==='页面甲')
 const op=(action,fields={},allow=false)=>transact(home,scope,(db,s)=>designAction(db,s,'developer',allow,{id:a.id,revision:1,action,...fields}))
 assert.throws(()=>op('put'),/no_access/)
 op('seen')
 assert(!read().find(t=>t.id===a.id).unread)
 put('页面甲',Buffer.concat([png,Buffer.from('v2')]))
 await sync()
 assert(read().find(t=>t.id===a.id).unread)
 assert.equal(op('history').versions.length,2)
 assert.throws(()=>op('put',{name:'页面甲',requirement:'A',data:png.toString('base64')},true),/stale_design/)
 assert.equal(op('image').data,png.toString('base64'))
 transact(home,scope,(_,s)=>s.book.sections=[])
 assert.equal(read().length,0)
 assert.throws(()=>op('image'),/missing_design/)
 console.log('PASS · 双图目录定时读取、重复抑制、新版未读、并发保护、历史稿和关联需求隔离')
}finally{rmSync(home,{recursive:true,force:true})}
