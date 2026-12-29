import {createHash} from 'node:crypto'
import {request as httpRequest} from 'node:http'
import {isIPv4} from 'node:net'
export const allowed=ip=>isIPv4(ip)&&/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|127\.0\.0\.1$)/.test(ip)
export function post({url,ca,token,scope},op,body,route='cli'){
  const target=new URL(url)
  const plain=target.protocol==='http:'&&ca==='http'
  if(!allowed(target.hostname)||!plain||target.origin!==url||
     !['pair','requirement','stage','visual'].includes(op))
    throw Error('invalid_target')
  const headers={}
  if(scope){
    const {projectNo,projectVersion}=scope
    headers['x-patrol-scope']=createHash('sha256').update(JSON.stringify({projectNo,projectVersion})).digest('hex')
    body={projectNo,projectVersion,payload:body}
  }
  return new Promise((resolve,reject)=>{
    const fail=msg=>reject(Error(msg))
    const r=httpRequest(url+'/v1/'+op,{method:'POST',agent:false,
      signal:AbortSignal.timeout(6000),headers:{...headers,'content-type':'application/json','x-collab-route':route,authorization:'Bearer '+token}},res=>{
      let raw=''
      res.setEncoding('utf8')
      res.on('error',()=>fail('hub_unavailable'))
      res.on('data',s=>{raw+=s;if(raw.length>(op==='visual'?8388608:op==='requirement'?32*1024*1024:1048576))res.destroy()})
      res.on('end',()=>{
        let data
        try{data=JSON.parse(raw)}catch{return fail('invalid_reply')}
        if(res.statusCode!==200)return fail(data.error??'invalid_reply')
        resolve(data)
      })
    })
    r.on('error',()=>fail('hub_unavailable'))
    r.end(JSON.stringify(body))
  })
}
