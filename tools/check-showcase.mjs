import {componentIndex} from './component-index.mjs'
import {trial} from './local-trial.mjs'
import assert from 'node:assert/strict'
const query='告警列表按部门筛选'
const vue={'src/components/OrgFilter.vue':'<template><select /></template><script setup lang="ts">defineProps<{department: string}>()</script>',
 'src/views/AlarmList.vue':'<script setup>\nimport OrgFilter from "@/components/OrgFilter.vue"\n</script>\n<template>告警列表<org-filter :department="org" @change="reload"/><a-table :columns="cols" /></template>',
 'src/components/Other.vue':'<template>其他</template>',
 'src/theme.scss':':root{--primary-color: #234abc}',
 'src/secret.spec.vue':'<template><secret-password /></template>'}
const react={'src/components/OrgFilter.tsx':'export default function OrgFilter(){return <input/>}',
 'src/pages/AlarmList.tsx':'import F from "../components/OrgFilter";\nimport { Table } from "antd";\nexport function AlarmList(){return <><F value={org} onChange={reload}/><Table columns={columns}/></>}'}
const files={...vue,...react}
for(const [kind,ext] of [['vue3','vue'],['react','tsx']]){
 const result=componentIndex(files,{kind,dir:'.'},query)
 assert.equal(result.components[0].path,'src/components/OrgFilter.'+ext,JSON.stringify(result))
 assert.equal(result.components[0].examples[0].events[0],kind==='react'?'onChange':'@change')
 assert.equal(result.theme.primary,'#234abc')
 assert.equal(result.components[0].examples[0].line,kind==='react'?3:4)
 assert(result.pages[0].file.endsWith('AlarmList.'+ext))
 assert(!JSON.stringify(result).includes('secret'))
}
const business=componentIndex({
 'src/components/DepartmentPanel.vue':'<template><a-tree-select v-model:value="org" /></template>',
 'src/pages/Operations.vue':'<template>选择部门<department-panel @change="reload" /></template>',
 'src/components/Archive.vue':'<template>归档</template>',
 'src/pages/A.vue':'<template><a-table v-bind:columns="columns"/></template>',
 'src/sub/views/Other.vue':'<template>选择部门<h-private-tree/></template>'
},{dir:'.',kind:'vue3',exclude:['src/sub']},'组织树选择')
const panel=business.components.find(c=>c.name==='DepartmentPanel')
assert(panel?.inferred&&panel.wraps.includes('ATreeSelect'))
assert.equal(business.components[0].name,panel.name)
assert(!JSON.stringify(business).includes('private'))
assert(business.components.find(c=>c.name==='ATreeSelect').events.includes('update:value'))
assert.deepEqual(componentIndex(files,{dir:'.',kind:'react'},'陌生业务冷藏柜').components,[])
await trial(async(ctx)=>{
const {componentDocs}=await import('../pilot/live/technical.mjs')
const docs=componentDocs({norms:{revision:1,items:[{topic:'technical.test',text:'组件说明',source:'测试',document:'# 第二章\nOrgTree 使用说明'}]}},'OrgTree')
assert.equal(docs.references[0].excerpt,'OrgTree 使用说明')
console.log('PASS · Vue 与 React 分流、真实引用行、属性事件、相似页面与组件排序')
 const {call,ids}=ctx
 const {control,admins}=await import('../pilot/live/control.mjs')
 const {root}=await import('../pilot/live/common.mjs')
 const {accounts}=await import('../pilot/live/accounts.mjs')
 admins(ids.product)
 const id='REQ-1'
 const read=(op,args={})=>accounts(root,db=>control(db,{employeeNo:ids.product,projects:[{projectNo:'ALERT',versions:['R1'],roles:['product']}]},{op,projectNo:'ALERT',projectVersion:'R1',...args}))
 const doc=(await call('product','next')).document.sections.find(s=>s.id===id)
 assert.throws(()=>read('showcase',{id}),/stale_plan/)
 await call('product','approve',{id,stamp:doc.stamp})
 const {stamp,proposal}= (await call('product','delivery')).plans[0]
 await call('product','plan',{id,stamp,spec:'auto',apply:proposal.review})
 assert(read('read').showcases.includes(id))
 const demo=read('showcase',{id}).demos[0]
 assert(demo.screens.length&&demo.mode==='mock')
 const key=(await call('front','delivery')).plans[0].jobs.find(t=>t.kind==='front').key
 const preview=await call('front','showcase',{id,key,action:'preview'})
 assert.deepEqual(preview.screens,demo.screens)
 if(process.env.RELAY_VUE_MODULES)await (await import('../web/check-showcase.mjs')).verify(ctx,id,key)
 assert.equal((await call('front','delivery')).plans[0].jobs.find(t=>t.key===key).status,'waiting')
 console.log('PASS · 已排程前端可直接演示，接口未就绪、无页面原型、无数据仍能预览，不影响正式任务')
},{requirement:{boundary:'告警前端调用告警后端的接口，告警后端支持新增筛选条件。'}})
