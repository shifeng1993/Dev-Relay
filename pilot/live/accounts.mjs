import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {hash,check,seats} from './core.mjs'

// Staff numbers stay strings. A login grant comes from the local Hub operator,
// never from a request header, network address or model-supplied profile.
export function employee(id){
  check(typeof id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/.test(id),'invalid_employee')
  return id
}
export function accounts(root,fn,init=false){
  const db=new DatabaseSync(join(root,'accounts.sqlite'))
  try{
    db.exec('PRAGMA busy_timeout=4000; BEGIN IMMEDIATE')
    if(init)db.exec(`
      CREATE TABLE versions(project TEXT NOT NULL,version TEXT NOT NULL,PRIMARY KEY(project,version));
      CREATE TABLE grants(staff TEXT NOT NULL,project TEXT NOT NULL,role TEXT NOT NULL,PRIMARY KEY(staff,project,role));
      CREATE TABLE tickets(staff TEXT PRIMARY KEY, fingerprint TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE sessions(fingerprint TEXT PRIMARY KEY,staff TEXT NOT NULL,expires INTEGER NOT NULL);
    `)
    const value=fn(db)
    db.exec('COMMIT')
    return value
  }finally{db.close()}
}
export function issue(db,id,code,expires){
  db.prepare('INSERT OR REPLACE INTO tickets VALUES (?,?,?)').run(employee(id),hash(code),expires)
}
// A roster maps each independent role to people, including one person in every role.
export function team(db,project,roster,replace=false){
  check(db.prepare('SELECT 1 FROM versions WHERE project=?').get(project),'project_missing')
  const projectSeats=[...seats,'pm']
  const current=()=>Object.fromEntries(projectSeats.map(role=>[role,db.prepare('SELECT staff FROM grants WHERE project=? AND role=? ORDER BY staff').all(project,role).map(r=>r.staff)]))
  if(roster!==undefined){
    // Allow a four-role roster from the older exercise and a PRD-only roster without QA.
    if(roster&&typeof roster==='object')roster={pm:[],ui:[],qa:[],devtest:[],...roster}
    check(roster&&Object.keys(roster).length===projectSeats.length&&projectSeats.every(r=>Array.isArray(roster[r])),'invalid_team')
    const next=Object.fromEntries(projectSeats.map(role=>[role,[...new Set(roster[role].map(employee))].sort()]))
    const prev=current()
    if(hash(next)!==hash(prev)){
      check(replace||projectSeats.every(r=>prev[r].length===0),'team_exists')
      // A temporary removal must invalidate only that member's affected role,
      // even if another role kept their project-wide MCP context alive.
      db.exec('CREATE TABLE IF NOT EXISTS role_epochs(project TEXT, staff TEXT, role TEXT, epoch INTEGER NOT NULL, PRIMARY KEY(project,staff,role))')
      const revoke=db.prepare('INSERT INTO role_epochs VALUES(?,?,?,1) ON CONFLICT(project,staff,role) DO UPDATE SET epoch=epoch+1')
      for(const role of ['front','back'])for(const id of prev[role])if(!next[role].includes(id))revoke.run(project,id,role)
      db.prepare('DELETE FROM grants WHERE project=?').run(project)
      const add=db.prepare('INSERT INTO grants VALUES(?,?,?)')
      for(const role of projectSeats)for(const id of next[role])add.run(id,project,role)
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='project_access'").get()){
        db.prepare(`DELETE FROM project_access WHERE project=? AND NOT EXISTS (
          SELECT 1 FROM grants g WHERE g.project=project_access.project AND g.staff=project_access.staff
          AND g.role!='qa' AND (project_access.mode='manage' OR g.role IN ('front','back','ui','devtest')))`).run(project)
      }
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='mcp_keys'").get()){
        if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='subscriptions'").get()){
          for(const id of new Set(Object.values(prev).flat())){
            if(projectSeats.some(r=>prev[r].includes(id)&&!next[r].includes(id))){
              db.prepare('DELETE FROM subscriptions WHERE project=? AND staff=?').run(project,id)
              if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_agents'").get())
                db.prepare('DELETE FROM personal_agents WHERE project=? AND staff=?').run(project,id)
            }
          }
        }
        const members=new Set(projectSeats.filter(r=>r!=='qa').flatMap(r=>next[r]))
        for(const id of new Set(Object.values(prev).flat())){
          if(members.has(id))continue
          const key=db.prepare('SELECT fp FROM mcp_keys WHERE staff=?').get(id)
          if(!key)continue
          db.prepare('DELETE FROM mcp_contexts WHERE fp=? AND project=?').run(key.fp,project)
          if(!db.prepare("SELECT 1 FROM grants WHERE staff=? AND role!='qa'").get(id))
            db.prepare('DELETE FROM sessions WHERE fingerprint=?').run(key.fp)
        }
      }
    }
  }
  const roles=current()
  if(!roles.pm.length)delete roles.pm
  return {projectNo:project,people:new Set(Object.values(roles).flat()).size,roles}
}
const rolesFor=(db,id,project)=>db.prepare('SELECT role FROM grants WHERE staff=? AND project=? ORDER BY role').all(id,project).map(r=>r.role)
function projects(db,id){
  return db.prepare('SELECT DISTINCT project FROM grants WHERE staff=? ORDER BY project').all(id).map(({project})=>({
    projectNo:project,roles:rolesFor(db,id,project),
    versions:db.prepare('SELECT version FROM versions WHERE project=? ORDER BY version').all(project).map(r=>r.version)
  }))
}
function mode(db){
  return !!db.prepare('SELECT ldap FROM provider WHERE id=1').get()?.ldap
}
function checkMode(db,fp,kind){
  const proof=db.prepare('SELECT kind FROM directory_sessions WHERE fp=?').get(fp)
  if(mode(db))check(proof&&(!kind||proof.kind===kind),'login_required')
  else check(!proof,'login_required')
}
export function session(db,token,body,kind='cli'){
  const fp=hash(token)
  if(body.op==='login'){
    check(!mode(db),'directory_required')
    const row=db.prepare('SELECT * FROM tickets WHERE fingerprint=?').get(fp)
    check(row&&row.expires>Date.now()&&row.staff===body.employeeNo,'invalid_invitation')
    check(typeof body.session==='string'&&/^[\w-]{43}$/.test(body.session),'invalid_session')
    const expires=Date.now()+7*86400000
    db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hash(body.session),row.staff,expires)
    db.prepare('DELETE FROM tickets WHERE fingerprint=?').run(fp)
    return {employeeNo:row.staff,expires}
  }
  checkMode(db,fp,kind)
  const row=db.prepare('SELECT * FROM sessions WHERE fingerprint=?').get(fp)
  check(row&&row.expires>Date.now(),'login_required')
  if(body.op==='logout'){
    if(kind==='cli'&&mode(db))db.prepare('DELETE FROM sessions WHERE fingerprint=(SELECT parent FROM login_children WHERE child=?)').run(fp)
    db.prepare('DELETE FROM sessions WHERE fingerprint=?').run(fp)
    return {loggedOut:true}
  }
  check(body.op==='whoami','invalid_command')
  const person=mode(db)?db.prepare('SELECT name,department FROM directory_people WHERE staff=?').get(row.staff):null
  return {employeeNo:row.staff,...person,expires:row.expires,projects:projects(db,row.staff)}
}
export function viewing(db,fp,scope){
  checkMode(db,fp)
  const row=db.prepare('SELECT staff,expires FROM sessions WHERE fingerprint=?').get(fp)
  check(row&&row.expires>Date.now(),'login_required')
  const seat=projects(db,row.staff).find(p=>p.projectNo===scope.projectNo&&p.versions.includes(scope.projectVersion))
  check(seat&&seat.roles.some(r=>r!=='qa'),'no_access')
  return row.staff
}
export function permissions(db,token,scope,kind='cli'){
  const {employeeNo,projects}=session(db,token,{op:'whoami'},kind)
  const access=projects.find(p=>p.projectNo===scope.projectNo&&p.versions.includes(scope.projectVersion))
  check(access,'no_access')
  return {employeeNo,roles:access.roles}
}
