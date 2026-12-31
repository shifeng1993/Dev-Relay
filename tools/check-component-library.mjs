import test from 'node:test'
import assert from 'node:assert/strict'
import {componentIndex} from './component-index.mjs'
const index=(kind,files,query='')=>componentIndex(files,{kind,dir:'.',exclude:['other']},query)
test('Vue global registration, auto-import types, slots and recurring examples',()=>{
 const result=index('vue3',{
  'src/main.ts':"import { TextField } from '@example/forms'; app.component('h-input',TextField)",
  'components.d.ts':"declare module 'vue' { interface GlobalComponents { AGrid: typeof import('@example/core')['Grid'] } }",
  'src/pages/Orders.vue':'<template>工单<h-input v-model="privateValue"/><a-grid :rows="privateRows" @sort="refresh"><template #cell>内容</template></a-grid><!-- <unrelated-tag/> --></template>',
  'src/pages/Reports.vue':'<template><a-grid :rows="items" @sort="load"><template #cell>数据</template></a-grid></template>',
  'other/main.ts':"import {Grid} from 'unrelated';app.component('a-grid',Grid)"
 },'工单')
 assert.deepEqual(result.libraries.sort(),['@example/core','@example/forms'])
 const grid=result.components.find(c=>c.exported==='Grid')
 assert.equal(grid.uses,2)
 assert.equal(grid.patterns[0].files,2)
 assert.deepEqual(grid.examples[0].slots,['cell'])
 assert.deepEqual(grid.examples[0].with,['HInput'])
 assert.equal(result.reusable.input.model,'modelValue')
 assert.equal(result.reusable.input.exported,'TextField')
 assert.doesNotMatch(JSON.stringify(result),/unrelated|privateValue|privateRows/)
})
test('React barrel, namespace, aliases and per-file ranking, no fake JSX',()=>{
 const result=index('react',{
  'src/ui/index.ts':"export {Button as Action} from '@example/one';export * from './form'",
  'src/ui/form.ts':"export {Input} from '@example/one'",
  'src/pages/Orders.tsx':`import {Action as Run,Input} from '@/ui'
import * as Ui from '@example/one'
const msg="<Ui.Secret/>"
export const Orders=()=> <><Run onClick={go}>工单</Run><Ui.Button onClick={save}>保存</Ui.Button>
<Input value={term} onChange={e=>update(e.target.value)}/><Ui.Tag>状态</Ui.Tag></>`,
  'src/pages/Other.jsx':"import {Button} from '@example/two'; export default ()=> <Button>返回</Button>"
 },'工单')
 assert.deepEqual(result.libraries.sort(),['@example/one','@example/two'])
 assert.equal(result.reusable.button.library,'@example/one')
 assert.equal(result.reusable.input.exported,'Input')
 assert.equal(result.reusable.tag.exported,'Tag')
 const button=result.components.find(c=>c.exported==='Button')
 assert.equal(button.uses,1)
 assert.equal(button.patterns[0].files,1)
 assert.deepEqual(button.examples[0].events,['onClick'])
 assert.doesNotMatch(JSON.stringify(result),/Secret|target.value/)
})
test('unresolved plugin tags and conflicting registrations remain advisory',()=>{
 const result=index('vue3',{
  'main.ts':"import Kit from '@example/design';app.use(Kit);import {Button} from '@example/one';app.component('x-button',Button)",
  'other-app.ts':"import {Button} from '@example/two';app.component('x-button',Button)",
  'View.vue':'<template><x-button/><x-grid/><x-tree/></template>'
 })
 assert.deepEqual(result.reusable,{})
 assert.deepEqual(result.globalFamilies[0].tags,['x-button','x-grid','x-tree'])
 assert.deepEqual(result.plugins,['@example/design'])
})
test('Vue plugin exports get linked only by exact evidence, not a prefix guess',()=>{
 const result=index('vue3',{
  'main.ts':"import Kit from '@example/enterprise'; app.use(Kit)",
  'src/Settings.vue':"<script setup>import {HInput} from '@example/enterprise'</script><template><HInput v-model:value=\"filter\"/></template>",
  'src/Tickets.vue':'<template>工单<h-input v-model:value="text"/><h-admin-button @click="remove">危险</h-admin-button></template>'
 },'工单')
 const c=result.components.find(c=>c.name==='HInput')
 assert.equal(c.source,'@example/enterprise')
 assert.equal(c.uses,2)
 assert.equal(c.examples[0].resolution,'plugin-match')
 assert.equal(result.reusable.input.model,'value')
 assert(!result.reusable.button)
})
test('React source links and patterns survive different business aliases, more than 500 uses',()=>{
 const files=Object.fromEntries(Array.from({length:505},(_,i)=>['src/pages/Page'+i+'.jsx',`import {Tree as Branch} from '@sample/catalog'; export default ()=> <Branch onSelect={pick}/>`]))
 files['src/pages/Orders.jsx']="import {Tree as Departments} from '@sample/catalog';export default ()=> <Departments onSelect={pick}>工单</Departments>"
 const result=index('react',files,'工单')
 const tree=result.components[0]
 assert.equal(tree.uses,506)
 assert.equal(tree.patterns[0].files,505)
 assert.equal(tree.examples[0].file,'src/pages/Orders.jsx')
 assert.equal(index('react',files,'Departments').components[0].source,'@sample/catalog')
})
test('link local and knowledge references without copying examples or values',async()=>{
 const {linkReferences}=await import('./component-index.mjs')
 const result=index('vue3',{
  'views/Page.vue':`<script setup>import {OrgTree} from '@sample/controls'</script><template><org-tree :data="rows"/></template>`,
  'docs/components.md':'# Help\n## OrgTree\nprivate-example',
  'other/docs/org.md':'## OrgTree',
  'docs/other.md':'## OrgTreeList'
 })
 linkReferences(result,[{topic:'tech.help',excerpt:'OrgTreeList'},{topic:'tech.reference',excerpt:'<org-tree>private-example'}])
 assert.deepEqual(result.components[0].docs,[{file:'docs/components.md',line:2},{reference:2}])
 assert.doesNotMatch(JSON.stringify(result),/private-example/)
})
test('host UI plugins are candidates for a child application, never guessed by prefix',()=>{
 const result=componentIndex({
  'src/main.ts':"import Base from '@demo/base-ui'; import Extra from '@demo/extra-design';\napp.use(Base).use(Extra)",
  'apps/orders/src/Index.vue':'<template><a-button @click="query">查询</a-button><h-table-group :rows="items"/></template>',
  'apps/others/src/main.ts':"import Other from 'other-kit';app.use(Other)"
 },{dir:'apps/orders',kind:'vue3'})
 assert.deepEqual(result.libraries.sort(),['@demo/base-ui','@demo/extra-design'])
 assert.equal(result.registrations[0].line,2)
 assert.deepEqual(result.registrations.map(r=>r.library),['@demo/base-ui','@demo/extra-design'])
 assert.equal(result.reusable.button.global,'AButton')
 assert.equal(result.components.find(c=>c.name==='HTableGroup').registrations.length,2)
 assert.doesNotMatch(JSON.stringify(result),/other-kit/)
})

test('action-specific controls are references only',()=>{
 const result=index('react',{'View.jsx':"import { DeleteButton } from '@demo/ui'; export default ()=> <DeleteButton onClick={deleteItem}>移除</DeleteButton>"})
 assert.equal(result.components[0].name,'DeleteButton')
 assert.deepEqual(result.reusable,{})
})
