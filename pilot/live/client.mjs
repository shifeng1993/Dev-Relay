import {createServer as loopback} from 'node:http'
import {savePreview,previews} from './prototype.mjs'
import {upload,exportImages} from './media.mjs'
import {spawn} from 'node:child_process'
import {renderBook,precheck} from './document.mjs'
import {mkdirSync,readFileSync,writeFileSync,realpathSync,existsSync,rmSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createInterface} from 'node:readline'
import {setTimeout as delay} from 'node:timers/promises'
import {post} from '../field/wire.mjs'
import {safeError} from './errors.mjs'
import {root,seats,check,hash,save,secret,scopeOf,load} from './common.mjs'

const here=dirname(fileURLToPath(import.meta.url))
const config=join(root,'account.json')
function account(){
  check(existsSync(config),'login_required')
  return load(config)
}
function clientHome(scope){
  const {ca,url,employeeNo}=account()
  return join(root,'windows',hash([ca==='system'||ca==='http'?url:ca,employeeNo,scope]))
}
const folder=(scope,role)=>join(clientHome(scope),'sessions',role)
const labels={product:'产品',front:'前端',back:'后端',qa:'旧演练',ui:'UI',devtest:'研发自测'}
function generate(scope,roles,book){
  const folders={}
  for(const role of roles){
    check(seats.includes(role),'invalid_reply')
    const dir=folder(scope,role)
    mkdirSync(dir,{recursive:true,mode:0o700})
    check(realpathSync(dir)===dir,'workspace_changed')
    folders[role]=dir
    const path=join(dir,'role.mjs')
    const put=(file,body)=>writeFileSync(join(dir,file),body,{mode:0o600})
    put('role.mjs',"import {entry} from "+JSON.stringify(import.meta.url)+"\nawait entry("+JSON.stringify(scope)+","+JSON.stringify(role)+",import.meta.url,"+JSON.stringify(book)+")\n")
    const name=book?'patrol-prd':'patrol-'+role
    const skill=readFileSync(join(here,'skills',name,'SKILL.md'),'utf8')
    const body='当前范围 '+scope.projectNo+' / '+scope.projectVersion+'，仅用本目录 '+labels[role]+' 席位。\n\n'+skill.split('---\n').slice(2).join('---\n')
    put('PROMPT.md',body)
    for(const sub of ['.agents','.claude','.dsh']){
      const skillDir=join(sub,'skills',name)
      mkdirSync(join(dir,skillDir),{recursive:true})
      put(join(skillDir,'SKILL.md'),skill)
    }
    const server='patrol_'+role+'_'+hash(scope).slice(0,8)
    const args=[path,'mcp']
    save(join(dir,'mcp.fragment.json'),{mcpServers:{[server]:{type:'stdio',command:process.execPath,args}}})
    put('codex.fragment.toml','[mcp_servers.'+server+']\ncommand = '+JSON.stringify(process.execPath)+'\nargs = '+JSON.stringify(args)+'\n')
  }
  if(book&&roles.length>1){
    const dir=folder(scope,'combined')
    mkdirSync(dir,{recursive:true,mode:0o700})
    check(realpathSync(dir)===dir,'workspace_changed')
    const src="import {spawnSync} from 'node:child_process'\nimport {fileURLToPath} from 'node:url'\n"+
       "let [role,...args]=process.argv.slice(2)\n"+
      "if(role==='help'){console.log('只读 next | document | lookup 关键词。写入请先选角色 "+roles.join(' / ')+"，再跟 help 查看该角色的命令。');process.exit(0)}\n"+
      "if(['next','document','lookup','preview'].includes(role)){args.unshift(role);role="+JSON.stringify(roles[0])+"}\n"+
      "if(!"+JSON.stringify(roles)+".includes(role)){console.error('STOP · wrong_role · 写入须带已授权角色，请先 node role.mjs help');process.exit(1)}\n"+
      "const script=fileURLToPath(new URL('../'+role+'/role.mjs',import.meta.url))\n"+
      "process.exitCode=spawnSync(process.execPath,[script,...args],{stdio:'inherit'}).status??1\n"
    writeFileSync(join(dir,'role.mjs'),src,{mode:0o600})
    const body='当前范围 '+scope.projectNo+' / '+scope.projectVersion+'。本人兼任 '+roles.join('、')+'。这是一个可选的合并窗口，无需另开会话。只读 next、lookup、document 可省略角色，查看 mineByRole。写入必须在 role.mjs 后插入实际角色。仅用 CLI，逐项标明由本人兼任，不代替其他人确认。\n\n'
    writeFileSync(join(dir,'PROMPT.md'),body+readFileSync(join(here,'skills/patrol-prd/SKILL.md'),'utf8').split('---\n').slice(2).join('---\n'),{mode:0o600})
    for(const sub of ['.agents','.claude','.dsh']){
      const path=join(dir,sub,'skills','patrol-prd')
      mkdirSync(path,{recursive:true})
      writeFileSync(join(path,'SKILL.md'),readFileSync(join(here,'skills/patrol-prd/SKILL.md')),{mode:0o600})
    }
    folders.combined=dir
  }
  return folders
}
async function openBrowser(url){
    const cmd=process.platform==='win32'?'rundll32.exe':process.platform==='darwin'?'open':'xdg-open'
    const open=spawn(cmd,process.platform==='win32'?['url.dll,FileProtocolHandler',url]:[url],{stdio:'ignore',windowsHide:true,detached:true})
    await new Promise((ok,fail)=>{open.once('spawn',ok);open.once('error',fail)})
    open.unref()
}
export async function setup(op,args){
  if(op==='join'){
    check([0,1,3].includes(args.length),'usage_login_web')
    const [address,project,version]=args
    const url=address&&/^[0-9.]+$/.test(address)?'http://'+address+':47840':address
    const user=await setup('login',url?[url]:[])
    const scopes=user.projects.flatMap(p=>p.versions.map(v=>[p.projectNo,v]))
    if(!project&&scopes.length!==1)return {projects:user.projects,next:scopes.length?'指定项目和版本运行 folders':'请管理员核对项目名单'}
    return setup('folders',project?[project,version]:scopes[0])
  }
  if(op==='login'&&args.length<=1){
    const existing=existsSync(config)?account():null
    const url=(args[0]||process.env.PATROL_HUB_URL||existing?.url||'').replace(/\/$/,'')
    check(url,'usage_login_web')
    if(existing){
      check(existing.url===url,'logout_first')
      if(['system','http'].includes(existing.ca))try{return await setup('whoami',[])}catch(e){if(e.message!=='login_required')throw e}
    }
    check(url.startsWith('http://'),'usage_login_web')
    const cfg={url,ca:'http',token:secret()}
    const state=hash(cfg.token)
    // Ephemeral loopback only. Proof and the CLI secret must both be present.
    let complete,timeout,port,finished=false
    const result=new Promise(ok=>{complete=ok})
    const listener=loopback({headersTimeout:5000,requestTimeout:6000},async(req,res)=>{
      const proof=req.url.match(/^\/return\/([a-f0-9]{64})\/([\w-]{43})$/)
      res.setHeader('Cache-Control','no-store')
      res.setHeader('Referrer-Policy','no-referrer')
      if(finished||req.method!=='GET'||req.headers.host!=='127.0.0.1:'+port||!proof||proof[1]!==state){
        res.writeHead(404);res.end();return
      }
      finished=true
      try{
        const out=await post(cfg,'pair',{op:'directory_finish',proof:proof[2]})
        check(out.employeeNo&&/^[\w-]{43}$/.test(out.token),'wrong_reply')
        mkdirSync(root,{recursive:true,mode:0o700})
        check(realpathSync(root)===root,'workspace_changed')
        save(config,{...cfg,token:out.token,employeeNo:out.employeeNo})
        res.writeHead(303,{Location:url+'/'})
        res.end(()=>complete(null))
      }catch(e){res.writeHead(409);res.end('Login failed. Retry in your Agent.');complete(e)}
    })
    try{
      await new Promise((ok,fail)=>{listener.once('error',fail);listener.listen(0,'127.0.0.1',ok)})
      port=listener.address().port
      await post(cfg,'pair',{op:'directory_start',port})
      timeout=setTimeout(()=>complete(Error('device_expired')),185000)
      await openBrowser(url+'/#signin='+state)
      const error=await result
      if(error)throw error
      return setup('whoami',[])
    }finally{clearTimeout(timeout);listener.close();listener.closeAllConnections()}
  }
  if(op==='login'){
    check(args.length===2,'usage_login')
    const [employeeNo,path]=args
    if(existsSync(config)){
      let current
      try{current=await post(account(),'pair',{op:'whoami'})}
      catch(e){if(e.message!=='login_required')throw e}
      if(current){
        check(current.employeeNo===employeeNo,'logout_first')
        return current
      }
    }
    const t=load(path)
    check(t.v===21&&t.employeeNo===employeeNo&&t.expires>Date.now()&&/^[\w-]{43}$/.test(t.code),'invalid_invitation')
    mkdirSync(root,{recursive:true,mode:0o700})
    check(realpathSync(root)===root,'workspace_changed')
    const token=secret()
    const cfg={employeeNo,url:t.url,ca:t.ca,token}
    const reply=await post({...cfg,token:t.code},'pair',{op,employeeNo,session:token})
    check(reply.employeeNo===employeeNo,'wrong_reply')
    save(config,cfg)
    return setup('whoami',[])
  }
  const cfg=account()
  if(op==='logout'||op==='whoami'){
    check(args.length===0,'invalid_command')
    let out
    try{out=await post(cfg,'pair',{op})}
    catch(e){if(op!=='logout'||e.message!=='login_required')throw e;out={loggedOut:true}}
    if(op==='logout')rmSync(config,{force:true})
    return out
  }
  if(op==='view'||op==='walk'||op==='discuss'){
    check(args.length===2||args.length===3&&args[2]==='--link','invalid_command')
    const scope=scopeOf(...args)
    const {ticket}=await post({...cfg,scope},'requirement',{op})
    check(/^[\w-]{43}$/.test(ticket),'wrong_reply')
    const url=cfg.url+'/#'+ticket
    if(args[2]==='--link')return {url,expiresSeconds:60}
    await openBrowser(url)
    return {...scope,action:'browser_requested',readOnly:op==='view',expiresMinutes:15}
  }
  check(op==='folders'&&args.length===2,'scope_required')
  const scope=scopeOf(...args)
  const {employeeNo,roles,book}=await post({...cfg,scope},'requirement',{op:'access'})
  check(employeeNo===cfg.employeeNo,'binding_changed')
  check(roles.length,'no_applicable_role')
  return {...scope,employeeNo,roles,book,folders:generate(scope,roles,book),next:'只打开对应角色目录，读 PROMPT.md。'}
}
import {definition,methods,tools} from './catalog.mjs'
function markdown(r){
  const cell=v=>String(v??'').replace(/[<>&\[\]#*_`|]/g,c=>'\\'+c)
  const lines=['# '+cell(r.projectNo)+' / '+cell(r.projectVersion)+'　需求复验记录','','需求 '+cell(r.requirementId)+'　修订 '+r.revision,
    '',cell(r.requirement),cell(r.clarification),'','## 产品稿','',cell(r.prd.goal),'',cell(r.prd.boundary),'',cell(r.prd.acceptance),
    '', '导出范围 '+cell(r.decisions.scope)+'　格式 '+cell(r.decisions.format)+'　写作来源自报 '+cell(r.prd.method),
    '','## 席位与证据','']
  for(const n of r.evidence){
    lines.push('### '+labels[n.role]+' · '+cell(n.source)+' · '+cell(n.route),'',cell(n.analysis),'',
      '判断 '+n.prediction+'　回执 '+n.receipt+'　任务 '+cell(n.job),'')
    for(const t of n.tests)lines.push('- '+(t.pass?'符合':'有差距')+'　'+cell(t.name)+(t.pass?'':'　实际 '+cell(JSON.stringify(t.actual))+'　预期 '+cell(JSON.stringify(t.expected))))
    lines.push('')
  }
  lines.push('## 产品回填','',cell(r.returned.text),'','复验 '+r.passed+'/'+r.total+'　回执 '+r.returned.receipt,
      '','判断与样例结果不一致的回执　'+(r.predictionDisagreements.join('、')||'无'),
      '','本报告证明席位工具执行情况。模型、原会话、手册加载、真实系统及上线验收需另行核对。')
  return lines.join('\n')+'\n'
}
async function bridge(role,call,book){
  let ready=false
  for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
    let msg
    try{msg=JSON.parse(line)}catch{continue}
    if(msg?.id===undefined)continue
    const reply=obj=>console.log(JSON.stringify({jsonrpc:'2.0',id:msg.id,...obj}))
    if(msg.method==='initialize'){
      const version=msg.params?.protocolVersion
      ready=true
      reply({result:{protocolVersion:['2025-11-25','2025-06-18','2025-03-26','2024-11-05'].includes(version)?version:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'patrol-'+role,version:'4.0.1'}}})
    }else if(msg.method==='ping')reply({result:{}})
    else if(ready&&msg.method==='tools/list')reply({result:{tools:tools(role,book)}})
    else if(ready&&msg.method==='tools/call'){
      try{
        const name=methods(role,book).find(k=>'patrol_'+k===msg.params?.name)
        check(name,'wrong_role')
        const fields=definition(name,book)[0],obj=msg.params.arguments??{}
        check(fields.length===Object.keys(obj).length&&fields.every(f=>typeof obj[f]==='string'),'invalid_args')
        const out=await call([name,...fields.map(f=>obj[f])],'mcp')
        reply({result:{content:[{type:'text',text:JSON.stringify(out)}]}})
      }catch(e){reply({result:{isError:true,content:[{type:'text',text:'STOP '+safeError(e)}]}})}
    }else reply({error:{code:-32601,message:'Unknown method'}})
  }
}
export async function entry(scope,role,url,book=false){
  try{
    const dir=folder(scope,role)
    const bound=()=>{
      check(seats.includes(role)&&realpathSync(fileURLToPath(url))===join(dir,'role.mjs'),'workspace_changed')
      return account()
    }
    const fingerprint=hash(bound())
    const call=async(args,route)=>{
      const visual=book&&args[0]==='visual'&&route==='cli'&&['product','ui'].includes(role)
      check(visual||methods(role,book).includes(args[0]),'wrong_role')
      if(book&&['live','follow','deliver','assist'].includes(args[0])){
        const [op,id]=args
        const link=op==='live'&&route==='cli'&&args.length===3&&args[2]==='--link'
        const short=route==='mcp'||['assist','follow'].includes(op)&&args.at(-1)==='--short'
        if(link||short&&route==='cli')args=args.slice(0,-1)
        if(op==='deliver'&&route==='cli'){
          if(args.length===7&&['label','hint','question'].includes(args[5]))args=[...args.slice(0,4),JSON.stringify({number:Number(args[4]),[args[5]]:args[6]})]
          else if(args.length===6&&['label','hint','question'].includes(args[4]))args=[...args.slice(0,4),JSON.stringify({[args[4]]:args[5]})]
          else{
            check(args.length===5&&/\.json$/i.test(args[4]),'flow_fields')
            args=[...args.slice(0,4),readFileSync(args[4],'utf8')]
          }
        }
        const until=Date.now()+(short?18000:15*60000)
        while(true){
          const cfg=bound()
          check(hash(cfg)===fingerprint,'binding_changed')
          const out=await post({...cfg,scope},'requirement',{role,args},route)
          check(out.employeeNo===cfg.employeeNo&&out.role===role&&out.projectNo===scope.projectNo&&out.projectVersion===scope.projectVersion,'wrong_reply')
          if(op==='live'){
            check(/^[\w-]{43}$/.test(out.ticket),'wrong_reply')
            const url=cfg.url+'/#'+out.ticket
            delete out.ticket
            if(link)out.url=url
            else await openBrowser(url)
          }
          if(out.step!=='waiting')return out
          if(op==='assist'&&Date.now()>=until)return {...out,next:'尚无新问题。在约定走查期内继续 assist。'}
          if(Date.now()>=until)return {...out,next:'当前走查尚未结束，立即继续 follow 同一 ref。'}
          await delay(2000)
        }
      }
      if(book&&['flow','revise'].includes(args[0])&&route==='cli'){
        check(args.length===4&&/\.json$/i.test(args[3]),'flow_fields')
        args=[...args.slice(0,3),readFileSync(args[3],'utf8')]
      }
      if(visual){
        check(args.length===8,'visual_fields')
        args=[...args.slice(0,7),upload(args[7])]
      }
      if(book){
        try{precheck(args)}catch(e){
          if(e.message==='review_length')e.message='review_length_'+args[5].length
          throw e
        }
      }
      const cfg=bound()
      check(hash(cfg)===fingerprint,'binding_changed')
      const out=await post({...cfg,scope},visual?'visual':'requirement',{role,args},route)
      check(out.employeeNo===cfg.employeeNo&&out.role===role&&out.projectNo===scope.projectNo&&out.projectVersion===scope.projectVersion,'wrong_reply')
      if(book&&out.prototype)out.previewFile=savePreview(dir,out.id,out.prototype)
      if(args[0]==='document'&&out.document){
        out.previewFiles=previews(out.document,dir)
        check(Array.isArray(out.document.history),'wrong_hub_version')
        const path=join(dir,'PRD-'+out.document.edition)
        await exportImages(out.document,dir,sha=>post({...cfg,scope},'visual',{role,args:['image',sha]},route))
        save(path+'.json',out.document)
        writeFileSync(path+'.md',renderBook(out.document),{mode:0o600})
        save(path+'.history.json',out.document.history)
        out.documentFile=path+'.md'
        out.jsonFile=path+'.json'
        out.historyFile=path+'.history.json'
      }
      const receipt=args[0]==='summarize'?out.report?.returned?.receipt:
        args[0]==='submit'&&out.step==='recorded'?out.receipt:null
      if(receipt&&/^[0-9a-f]{20}$/.test(receipt)){
        save(join(dir,'receipt-'+receipt+'.json'),{...scope,role,route,receipt})
      }
      if(role==='product'&&out.step==='done'){
        const path=join(dir,'report-r'+out.report.revision)
        save(path+'.json',out.report)
        writeFileSync(path+'.md',markdown(out.report),{mode:0o600})
        out.reportFile=path+'.md'
      }
      return out
    }
    const args=process.argv.slice(2)
    if(args[0]==='mcp')return await bridge(role,call,book)
    if(args[0]==='help'){
      const lines=methods(role,book).map(k=>[k,...definition(k,book)[0]].join(' ')+'　'+definition(k,book)[1])
      if(book&&role==='product')lines.push('返回 design_changed 时以 flow 更新上下文，不自动改写，不得改动 locks 锁定分区和 componentLocks 锁定组件。继续同一 follow。CLI 用 live id，然后 follow id ref [--short]。单项 deliver id ref key number label/hint/question 文字。结构改动 deliver id ref stamp 文件路径，按 partial 回复。每次回写后继续 follow。','旧版 listen id 最多等 60 秒读取未处理走查意见')
      if(book&&['product','ui'].includes(role))lines.push(help.visual_fields)
      return console.log(lines.join('\n'))
    }
    const listen=book&&args[0]==='listen'
    if(listen)check(role==='product'&&args.length===2,'wrong_role')
    const wait=args[0]==='wait'||listen
    const until=Date.now()+60000
    let out
    do{
      out=await call(listen?['inbox',args[1]]:wait||!args.length?['next']:args,'cli')
      if(!wait||out.step!=='waiting'||Date.now()>=until)break
      await delay(2500)
    }while(true)
    console.log(JSON.stringify(out,null,2))
  }catch(e){console.error('STOP · '+safeError(e));process.exitCode=1}
}

// Operator-only cross-check. A second read of an old result never generates a missing receipt.
export async function audit(args){
  check(args.length===2,'scope_required')
  const scope=scopeOf(...args),cfg=account()
  const out=await post({...cfg,scope},'requirement',{role:'product',args:['next']})
  check(out.step==='done'&&out.report.chainComplete,'not_ready')
  const report=out.report
  const results=report.expectedReceipts.map(({role,route,receipt,employeeNo})=>{
    if(employeeNo!==cfg.employeeNo)return {role,route,receipt,matched:null,reason:'other_employee'}
    check(seats.includes(role)&&/^[0-9a-f]{20}$/.test(receipt),'invalid_reply')
    const file=join(folder(scope,role),'receipt-'+receipt+'.json')
    const matched=existsSync(file)&&hash(load(file))===hash({...scope,role,route,receipt})
    return {role,route,receipt,matched}
  })
  const matches=results.some(x=>x.matched===false)?false:results.some(x=>x.matched===null)?null:results.length===5&&['product','front','back','qa'].every(r=>results.some(x=>x.role===r))
  const path=join(clientHome(scope),'audit-r'+report.revision+'.json')
  const result={...scope,revision:report.revision,requirementId:report.requirementId,mode:report.mode,
    localReceiptsMatch:matches,results,score:report.passed+'/'+report.total,
    predictionDisagreements:report.predictionDisagreements,methodClaim:report.prd.method,
    modelVerified:false,handbookVerified:false,next:'对照原会话中的工具调用与回执，核实模型、宿主和手册加载。'}
  save(path,result)
  if(matches===false)process.exitCode=2
  return {...result,path}
}
