// Only describe changed fields. Examples, credentials, bodies and executable
// templates have no place in the project ledger.
import { check, hash } from './common.mjs'

export function schema(fields) {
  check(fields && typeof fields === 'object' && !Array.isArray(fields), 'invalid_interfaces')
  const keys = Object.keys(fields).sort()
  check(keys.length <= 64, 'invalid_interfaces')
  for (const k of keys) {
    check(/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(k) &&
      !['constructor','prototype','toString','valueOf'].includes(k) &&
      typeof fields[k] === 'string' &&
      /^(string|date|datetime|integer|number|boolean|object|array)\??$/.test(fields[k]), 'invalid_interfaces')
  }
  return Object.fromEntries(keys.map(k => [k,fields[k]]))
}

export function interfaces(raw) {
  check(typeof raw === 'string' && raw.length <= 16000, 'invalid_interfaces')
  let entries
  try { entries = JSON.parse(raw) } catch { throw Error('invalid_interfaces') }
  check(Array.isArray(entries) && entries.length > 0 && entries.length <= 24, 'invalid_interfaces')
  const seen = new Set()
  return entries.map(item => {
    check(item && Object.keys(item).every(k => ['method','path','request','response'].includes(k)), 'invalid_interfaces')
    const {method,path} = item
    check(['GET','POST','PATCH','PUT','DELETE'].includes(method) &&
      typeof path==='string' && path.length<=200 && /^(?:\/(?:[A-Za-z0-9_-]+|:[A-Za-z]\w*|\{[A-Za-z]\w*\}))+$/.test(path),'invalid_interfaces')
    const key=method+' '+path.replace(/:[A-Za-z]\w*|\{[A-Za-z]\w*\}/g,':')
    check(!seen.has(key),'invalid_interfaces')
    seen.add(key)
    const request=schema(item.request===undefined?{}:item.request)
    const response=schema(item.response===undefined?{}:item.response)
    check(Object.keys(request).length+Object.keys(response).length>0,'invalid_interfaces')
    return {method,path,request,response}
  })
}

// Actual receipts still identify builds. Only dependency guards may keep
// a stable identity after a schema-compatible publication.
export function dependency(plan,key){
 const r=plan.jobs.find(t=>t.key===key)?.result
 return r?.inputReceipt??r?.receipt
}
export function contractStamp(plan,job){
  const inputs=plan.jobs.filter(t=>job.after.includes(t.key)&&t.result?.interfaces)
  if(inputs.length)return hash(inputs.map(t=>[t.key,t.result.receipt,t.result.interfaces])).slice(0,24)
}
