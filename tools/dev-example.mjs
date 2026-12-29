// Standalone synthetic problem. Test files and implementation are separate.
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
export function example(cwd){
 for(const folder of ['src','test'])mkdirSync(join(cwd,folder))
 const files={
 'src/filter.mjs':`export function matches(alert, filter, me) {
  if (filter === 'mine') return true
  return true
}
`,
 'src/export.mjs':`import { matches } from './filter.mjs'
export function exportRows(rows, filter, me, selected) {
  return rows
}
`,
 'test/alerts.test.mjs':`import test from 'node:test'
import assert from 'node:assert/strict'
import { matches } from '../src/filter.mjs'
import { exportRows } from '../src/export.mjs'
const rows=[{id:1,owner:'mei'},{id:2,owner:null},{id:3,owner:'lin'},{id:4,owner:undefined}]
const ids=filter=>rows.filter(r=>matches(r,filter,'mei')).map(r=>r.id)
test('全部保持顺序',()=>assert.deepEqual(ids('all'),[1,2,3,4]))
test('我负责只含当前用户',()=>assert.deepEqual(ids('mine'),[1]))
test('未接单包含空和缺省值',()=>assert.deepEqual(ids('unassigned'),[2,4]))
test('按条件导出与列表一致',()=>assert.deepEqual(exportRows(rows,'mine','mei',[]),[rows[0]]))
test('勾选优先且不重复',()=>assert.deepEqual(exportRows(rows,'mine','mei',[3,2,3]),[rows[1],rows[2]]))
` }
 for(const [file,content] of Object.entries(files))writeFileSync(join(cwd,file),content)
 return files
}
