// Only a bounded set of data values can cross workspaces. Never load peer code.
export const policyFile='api/src/filter-policy.json'
export const consumerFile='api/test/consumer.mjs'
export function rulesOf(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).join()!=='others'||
  !['self','peers','assigned','empty'].includes(raw.others))throw Error('invalid_policy')
 return {others:raw.others}
}
export function pairedStamp(requirement,stamp){
 if(!Object.values(requirement??{}).some(text=>/他人负责|assignee\s*=\s*others/.test(text)))return
 if(!stamp)throw Error('missing_contract')
 return stamp
}
