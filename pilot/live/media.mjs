import {createHash} from 'node:crypto'
import {readFileSync,statSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {check} from './common.mjs'
const limit=4*1024*1024
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
function format(bytes){
  check(bytes.length>=20&&bytes.length<=limit,'image_size')
  if(bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&bytes.toString('ascii',12,16)==='IHDR')return 'png'
  if(bytes.subarray(0,3).toString('hex')==='ffd8ff'&&bytes.subarray(-2).toString('hex')==='ffd9')return 'jpg'
  if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')return 'webp'
  throw Error('invalid_image')
}
// Preview-only uploads never enter the shared visual store.
export function previewImage(data){
  check(typeof data==='string'&&data.length<=1750000,'image_size')
  const bytes=Buffer.from(data,'base64')
  check(bytes.toString('base64')===data&&format(bytes)==='jpg','invalid_image')
  return {type:'image_url',image_url:{url:'data:image/jpeg;base64,'+data}}
}
export function upload(file){
  check(/\.(png|jpe?g|webp)$/i.test(file),'invalid_image')
  const info=statSync(file)
  check(info.isFile()&&info.size<=limit,'image_size')
  const bytes=readFileSync(file)
  format(bytes)
  return bytes.toString('base64')
}
export function putImage(db,data){
  check(typeof data==='string'&&data.length<=5600000,'image_size')
  const bytes=Buffer.from(data,'base64')
  const ext=format(bytes),sha=digest(bytes)
  db.exec('CREATE TABLE IF NOT EXISTS visuals(sha TEXT PRIMARY KEY, bytes BLOB NOT NULL)')
  db.prepare('INSERT OR IGNORE INTO visuals VALUES(?,?)').run(sha,bytes)
  return {sha,ext}
}
export function getImage(db,sha){
  check(/^[a-f0-9]{64}$/.test(sha),'invalid_image')
  const found=db.prepare('SELECT bytes FROM visuals WHERE sha=?').get(sha)
  check(found&&digest(found.bytes)===sha,'missing_image')
  const bytes=Buffer.from(found.bytes)
  return {ext:format(bytes),data:bytes.toString('base64')}
}
export const pictures=doc=>[...doc.sections,...(doc.boards??[])].flatMap(t=>t.visuals??[])
export const filename=v=>'design-'+v.sha+'.'+v.ext
export async function exportImages(doc,dir,fetch){
  for(const v of pictures(doc)){
    check(/^[a-f0-9]{64}$/.test(v.sha)&&['png','jpg','webp'].includes(v.ext),'invalid_image')
    const path=join(dir,filename(v))
    if(existsSync(path)){check(digest(readFileSync(path))===v.sha,'image_file_changed');continue}
    const bytes=Buffer.from((await fetch(v.sha)).data,'base64')
    check(digest(bytes)===v.sha&&format(bytes)===v.ext,'invalid_image')
    writeFileSync(path,bytes,{mode:0o600,flag:'wx'})
  }
}
