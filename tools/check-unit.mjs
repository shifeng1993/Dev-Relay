import assert from 'node:assert/strict'
import {runUnits} from './dev-runner.mjs'
const test=(body,src='export const answer = 42')=>runUnits({
 'src/source.js':src,
 'test/unit.test.mjs':"import test from 'node:test'; import assert from 'node:assert/strict'; import {answer} from '../src/source.js'; "+body
})
const standard="test('answer',()=>assert.equal(answer,42))"
assert.equal(test(standard).step,'passed')
assert.equal(test(standard,'export const answer=40').step,'failed')
assert.equal(test('test.skip("unused",()=>{})').step,'blocked')
const empty=test('')
assert.equal(empty.step,'blocked')
assert.equal(empty.reason,'empty_test_file')
assert.equal(empty.passed,0)
const mixed=runUnits({
 'test/real.test.mjs':"import test from 'node:test'; test('real',()=>{})",
 'test/empty.test.mjs':'// no tests registered'
})
assert.equal(mixed.step,'blocked')
assert.equal(mixed.reason,'empty_test_file')
assert.equal(mixed.passed,1)
assert.equal(runUnits({}).step,'blocked')
console.log('PASS · Node 实测区分通过、断言失败、空测试和跳过')
for(const source of [
 'import fs from "node:fs"; export const answer=42',
 'import "unavailable-package"; export const answer=42',
 'import "node:child_process"; export const answer=42',
 'import "node:http"; export const answer=42'
])assert.equal(test(standard,source).step,'blocked')
assert.equal(test(standard,'export const answer=typeof process==="undefined"&&typeof fetch==="undefined"?42:0').step,'passed')
console.log('PASS · 系统模块、外部包和网络模块拒绝，子进程不继承个人凭据')
const timed=test(standard,'export const answer=42; while(true){}')
assert.equal(timed.reason,'timeout')
console.log('PASS · 超时终止，不能当作通过')
