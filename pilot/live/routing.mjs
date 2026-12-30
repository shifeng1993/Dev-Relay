import {check,hash,secret,scopeOf} from './common.mjs'

// A context is an immutable reference, never an account-wide current project.
// A browser tab, a second chat or another machine cannot retarget it.
export function prepareRouting(db){
  db.exec(`CREATE TABLE IF NOT EXISTS repo_routes(
      project TEXT,version TEXT,repo TEXT,branch TEXT,PRIMARY KEY(project,version,repo,branch));
    CREATE TABLE IF NOT EXISTS repo_products(
      project TEXT,version TEXT,repo TEXT,branch TEXT,products TEXT,
      PRIMARY KEY(project,version,repo,branch));
    CREATE TABLE IF NOT EXISTS repo_aliases(
      project TEXT,repo TEXT,alias TEXT COLLATE NOCASE NOT NULL,
      PRIMARY KEY(project,repo),UNIQUE(project,alias));
    CREATE TABLE IF NOT EXISTS mcp_contexts(
      id TEXT PRIMARY KEY,fp TEXT,project TEXT,version TEXT,source TEXT,workspace TEXT,used INTEGER);
    CREATE INDEX IF NOT EXISTS by_owner ON mcp_contexts(fp,workspace);
    CREATE TRIGGER IF NOT EXISTS forget_context AFTER DELETE ON mcp_keys BEGIN
      DELETE FROM mcp_contexts WHERE fp=OLD.fp;
    END;`)
}
export function repository(value){
  // Accept sanitized host/path, URL or git@host:path. Never persist credentials.
  check(typeof value==='string'&&value.length<=512&&!/[\s?#%\\]/.test(value),'invalid_repository')
  const raw=value.startsWith('git@')?value.replace(/^git@([^/:]+):/,'$1/'):
    value.replace(/^ssh:\/\/git@/i,'').replace(/^(?:https?|ssh|git):\/\//i,'')
  const m=/^([a-zA-Z0-9_.-]+(?::[0-9]{1,5})?)\/(.+)$/.exec(raw.replace(/\/$/,'').replace(/\.git$/,''))
  check(m&&m[2].split('/').every(s=>/^[\p{L}\p{N}_.-]+$/u.test(s)&&s!=='.'&&s!=='..'),'invalid_repository')
  return m[1].toLowerCase()+'/'+m[2]
}
export function branch(value){
  check(typeof value==='string'&&value.length<=220&&value&&value!=='refs/heads/'&&!/[\s?*~^:\[\\]/.test(value)&&!value.includes('..'),'invalid_branch')
  return value.replace(/^refs\/heads\//,'')
}
// Preserve the repository prefix for invalidation, but never share a claim
// context across two branches of the same repository and project version.
export const gitSource=(repo,ref)=>hash(['git',repo])+(ref?':'+hash(ref):'')
export function routes(db,project,rows){
  const read=()=>db.prepare(`SELECT r.repo AS repository,r.branch,r.version AS projectVersion,a.alias,p.products
    FROM repo_routes r LEFT JOIN repo_aliases a ON a.project=r.project AND a.repo=r.repo
    LEFT JOIN repo_products p ON p.project=r.project AND p.repo=r.repo AND p.version=r.version AND p.branch=r.branch
    WHERE r.project=? ORDER BY r.repo,r.branch,r.version`).all(project)
    .map(({alias,products,...row})=>({...row,...(alias?{alias}:{}),...(products?{products:JSON.parse(products)}:{})}))
  check(db.prepare('SELECT 1 FROM versions WHERE project=?').get(project),'project_missing')
  if(rows===undefined)return read()
  check(Array.isArray(rows)&&rows.length<=2000,'invalid_routes')
  const before=read()
  const aliases=new Map(),names=new Map(),groups=new Map()
  const normalized=rows.map(r=>{
    check(r&&['branch,projectVersion,repository','alias,branch,projectVersion,repository'].includes(Object.keys(r).filter(k=>k!=='products').sort().join(','))&&typeof r.projectVersion==='string'&&
      db.prepare('SELECT 1 FROM versions WHERE project=? AND version=?').get(project,r.projectVersion),'invalid_routes')
    const repo=repository(r.repository)
    if(Object.hasOwn(r,'alias')){
      check(typeof r.alias==='string','invalid_repository_alias')
      const name=r.alias.trim().normalize('NFC')
      if(name){
        check(/^[\p{L}\p{N}][\p{L}\p{N} ._()（）-]{0,39}$/u.test(name),'invalid_repository_alias')
        check((!names.has(name.toLowerCase())||names.get(name.toLowerCase())===repo)&&
          (!aliases.has(repo)||aliases.get(repo)===name),'duplicate_repository_alias')
        aliases.set(repo,name)
        names.set(name.toLowerCase(),repo)
      }
    }
    const tuple=[project,r.projectVersion,repo,branch(r.branch)]
    const products=r.products===undefined?[]:r.products
    check(Array.isArray(products)&&products.length<=32&&products.every(n=>typeof n==='string'&&n===n.trim()&&/^[\p{L}\p{N} _.-]{1,40}$/u.test(n)),'invalid_routes')
    const labels=JSON.stringify([...new Set(products)].sort())
    check(!groups.has(hash(tuple))||groups.get(hash(tuple))===labels,'invalid_routes')
    groups.set(hash(tuple),labels)
    return tuple
  })
  db.prepare('DELETE FROM repo_products WHERE project=?').run(project)
  const putGroup=db.prepare('INSERT OR IGNORE INTO repo_products VALUES(?,?,?,?,?)')
  for(const values of normalized){
    const labels=groups.get(hash(values))
    if(labels!=='[]')putGroup.run(...values,labels)
  }
  db.prepare('DELETE FROM repo_routes WHERE project=?').run(project)
  db.prepare('DELETE FROM repo_aliases WHERE project=?').run(project)
  const insert=db.prepare('INSERT OR IGNORE INTO repo_routes VALUES(?,?,?,?)')
  for(const values of normalized)insert.run(...values)
  const label=db.prepare('INSERT INTO repo_aliases(project,repo,alias) VALUES(?,?,?)')
  for(const [repo,alias] of aliases)label.run(project,repo,alias)
  const after=read()
  // A new competing mapping may also affect other projects using this repo.
  const forget=db.prepare('DELETE FROM mcp_contexts WHERE substr(source,1,64)=?')
  for(const repo of new Set([...before,...after].map(r=>r.repository))){
    const signature=rows=>hash(rows.filter(r=>r.repository===repo))
    if(signature(before)!==signature(after))forget.run(hash(['git',repo]))
  }
  return after
}

export const fields={
  repositoryAlias:'项目内仓库别名，例如「前端项目」或「报警服务」。可结合项目编号、版本和分支缩小范围。',
  repository:'从当前会话或工作区读取 Git 远端的主机及完整仓库路径，去掉账号、密码和参数。没有仓库时省略。',
  branch:'当前本地分支全名，切换分支后重新识别。',
  workspaceId:'可选，宿主提供的稳定工作区标识的 SHA-256 十六进制。禁止传本机路径。与仓库和分支共同记住用户选择。',
  projectNo:'明确提供的项目编号，禁止猜测。',
  projectVersion:'明确提供的项目版本。',
  requirementId:'已有需求或画布编号。新建时不要填写。',
  title:'现有 PRD、需求或画布的完整标题。',
  choice:'仅当用户明确选择后，原样传入候选中的 choice 并保留原线索。'
}
export const hintSchema=Object.fromEntries(Object.entries(fields).map(([k,description])=>[k,{type:'string',description}]))
export function resolveScope(db,auth,hints,describe){
  const {fp,projects}=auth
  if(hints.contextId!==undefined){
    check(!Object.keys(fields).some(k=>Object.hasOwn(hints,k)),'mixed_context')
    const row=db.prepare('SELECT project,version FROM mcp_contexts WHERE id=? AND fp=?').get(hints.contextId,fp)
    check(row,'stale_context')
    const p=projects.find(p=>p.projectNo===row.project&&p.versions.includes(row.version))
    check(p,'stale_context')
    return {...scopeOf(row.project,row.version),roles:p.roles,contextId:hints.contextId,matchedBy:'context'}
  }
  for(const k of Object.keys(fields))if(Object.hasOwn(hints,k))check(hints[k].trim()&&hints[k].length<=512,'invalid_hint')
  const {projectNo,projectVersion,requirementId,title,choice,workspaceId}=hints
  check(!workspaceId||/^[a-f0-9]{64}$/i.test(workspaceId),'invalid_workspace')
  const alias=hints.repositoryAlias?.trim().normalize('NFC')
  check(!hints.branch||hints.repository||alias,'invalid_repository')
  const repo=hints.repository&&repository(hints.repository)
  const ref=hints.branch&&branch(hints.branch)
  const workspace=!alias&&workspaceId&&(!repo||ref)?hash([workspaceId.toLowerCase(),repo,ref]):null
  const options=[]
  let matchedBy=projectNo||projectVersion?'project':requirementId?'requirement':title?'title':'only_version'
  let eligible
  let uncertain=false
  let named
  if(alias){
    named=db.prepare(`SELECT r.project,r.version,r.repo,r.branch FROM repo_routes r
      JOIN repo_aliases a ON r.project=a.project AND r.repo=a.repo WHERE a.alias=?`).all(alias)
      .filter(r=>(!ref||r.branch===ref)&&(!repo||repo===r.repo))
    eligible=(no,v)=>named.some(r=>r.project===no&&r.version===v)
    matchedBy='repository_alias'
  }else if(repo){
    const mapped=db.prepare('SELECT project,version,branch FROM repo_routes WHERE repo=?').all(repo)
    const exact=mapped.filter(r=>!ref||r.branch===ref)
    if(exact.length){
      eligible=(no,v)=>exact.some(r=>r.project===no&&r.version===v)
      matchedBy=ref?'repo_branch':'repository'
    }else{
      // Unmapped branch or repo cannot silently fall back to a different version.
      uncertain=true
      if(mapped.length)eligible=no=>mapped.some(r=>r.project===no)
    }
  }
  for(const p of projects)for(const v of p.versions){
    const scope=scopeOf(p.projectNo,v)
    if(projectNo&&projectNo!==scope.projectNo||projectVersion&&projectVersion!==v)continue
    if(eligible&&!eligible(scope.projectNo,v))continue
    const book=describe(scope)
    if(!book)continue
    const items=[...book.sections,...book.boards??[]]
    const matches=items.filter(r=>(!requirementId||r.id===requirementId)&&(!title||title===book.title||title===r.title||title===r.prototype?.title))
    if(requirementId&&!matches.length||title&&title!==book.title&&!matches.length)continue
    const found=(requirementId||title&&title!==book.title)&&matches.length===1?{requirementId:matches[0].id}:{}
    options.push({...scope,title:book.title,...found,roles:p.roles,choice:p.projectNo+'/'+v})
  }
  if(!options.length)return {status:'no_match',message:'线索冲突、没有匹配项或未授权。请核对线索，禁止自动忽略冲突后重试。'}
  const saved=workspace&&db.prepare('SELECT project,version FROM mcp_contexts WHERE fp=? AND workspace=?').get(fp,workspace)
  let selected
  if(choice){
    selected=options.find(o=>o.choice===choice)
    check(selected,'choice_conflict')
    matchedBy='user_choice'
  }else if(saved){
    selected=options.find(o=>o.projectNo===saved.project&&o.projectVersion===saved.version)
    if(selected)matchedBy='workspace'
    else uncertain=true
  }else if(!uncertain&&options.length===1)selected=options[0]
  if(!selected){
    const missingBranch=(repo||alias)&&!ref&&!uncertain
    const missingRepo=!repo&&!alias&&!projectNo&&!projectVersion&&!title&&!requirementId
    const hint=missingBranch?{neededHint:'branch',message:'先只读获取当前 Git 分支，保留原线索并传 branch 重试。'}:
      missingRepo?{neededHint:'repository',message:'开发任务从当前工作区获取 Git 仓库和分支，传 repository、branch 重试。无仓库时用需求编号或标题。'}:
      {message:'请用户选择项目和版本，保留原线索并传 choice。'}
    return {status:'needs_choice',candidates:options,...hint,message:hint.message+'无法补全时请用户选择，禁止猜测。'}
  }
  const {projectNo:no,projectVersion:ver}=selected
  const resolvedRepo=repo??named?.find(r=>r.project===no&&r.version===ver)?.repo
  const source=resolvedRepo?gitSource(resolvedRepo,ref):'product'
  const remember=(choice||saved)?workspace:null
  if(remember&&choice&&saved&&(saved.project!==no||saved.version!==ver))
    db.prepare('DELETE FROM mcp_contexts WHERE fp=? AND workspace=?').run(fp,remember)
  const prior=db.prepare('SELECT id FROM mcp_contexts WHERE fp=? AND project=? AND version=? AND source=? AND workspace IS ?').get(fp,no,ver,source,remember)
  const contextId=prior?.id??secret().slice(0,22)
  if(prior)db.prepare('UPDATE mcp_contexts SET used=? WHERE id=?').run(Date.now(),contextId)
  else{
    db.prepare('INSERT INTO mcp_contexts VALUES(?,?,?,?,?,?,?)').run(contextId,fp,no,ver,source,remember,Date.now())
    db.prepare('DELETE FROM mcp_contexts WHERE id IN (SELECT id FROM mcp_contexts WHERE fp=? ORDER BY used DESC,rowid DESC LIMIT -1 OFFSET 512)').run(fp)
  }
  return {...selected,contextId,matchedBy}
}
