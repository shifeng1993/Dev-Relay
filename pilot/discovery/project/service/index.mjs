import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'

export function exportRows({role,ids}){
  if(!['巡检员','主管'].includes(role))return 403
  if(!ids.length||ids.length>100)return 400
  const db=new DatabaseSync(':memory:')
  try{
    db.exec(readFileSync(new URL('schema.sql',import.meta.url),'utf8'))
    db.exec("INSERT INTO alarms VALUES (1,'断电','内部字段'),(2,'拥塞','内部字段')")
    return ids.map(id=>db.prepare('SELECT id,title FROM alarms WHERE id=?').get(id)).filter(Boolean)
  }finally{db.close()}
}

export function reopen({role,status}){
  const db=new DatabaseSync(':memory:')
  try{
    db.exec(readFileSync(new URL('schema.sql',import.meta.url),'utf8'))
    db.prepare('INSERT INTO tickets VALUES (1,?)').run(status)
    let code=403
    if(role==='主管'){
      const changed=db.prepare("UPDATE tickets SET status='待处理' WHERE id=1 AND status='已关闭'").run().changes
      code=changed?200:409
      if(changed)db.exec("INSERT INTO audit VALUES(1,'重开')")
    }
    return [code,db.prepare('SELECT status FROM tickets').get().status,db.prepare('SELECT count(*) AS n FROM audit').get().n]
  }finally{db.close()}
}

export function savePreference(){return 405}
