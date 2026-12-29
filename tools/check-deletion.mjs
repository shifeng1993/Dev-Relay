// In-memory project, no external services.
import assert from 'node:assert/strict'
import { shared, removalStamp, newBook } from '../pilot/live/book.mjs'
import { hash } from '../pilot/live/common.mjs'
import { tasks, handoffs } from '../pilot/live/collab.mjs'
const team = { product: ['A', 'B'], front: [], back: [], ui: [], devtest: [] }
const book = newBook('需求管理验证')
const s = { scope: { projectNo: 'P', projectVersion: 'R1' }, book }
const row = { id: 'REQ-1', revision: 2, owner: 'A', notes: [], assignments: { front: [], back: [], ui: [] } }
const linked = {
  ...row,
  id: 'REQ-2',
  owner: 'B',
  confirmed: 'prior',
  decisions: [{ topic: 'format', status: 'linked', source: row.id }],
}
book.sections.push(row, linked)
const web = shared(s, team, 'product', 'A', 'web')
const stamp = () => removalStamp(s, row.id, hash(row).slice(0, 20))
const old = stamp()
assert.throws(() => shared(s, team, 'product', 'B', 'web').remove(row.id, old), /other_owner/)
assert.throws(() => shared(s, team, 'product', 'A', 'mcp').remove(row.id, old), /product_only/)
assert.throws(() => shared(s, team, 'front', 'A', 'web').remove(row.id, old), /product_only/)
s.discussions = [{ id: row.id, threads: [], posts: [] }]
assert.throws(() => web.remove(row.id, old), /stale_section/)
for (const list of ['routing', 'autoEdits']) s[list] = [{ id: row.id }, { id: linked.id }]
book.journal.push({ route: 'personal', employeeNo: 'A', role: 'product', id: row.id, record: {} })
assert.equal(handoffs(s, team, 'A').length, 1)
assert.equal(web.remove(row.id, stamp()).step, 'removed')
assert.equal(handoffs(s, team, 'A').length, 0)
assert.deepEqual(book.sections, [linked])
assert.equal(linked.decisions[0].status, 'check')
assert.equal(linked.confirmed, undefined)
assert.equal(s.discussions.length, 0)
assert(!tasks(s, team, 'A').some((t) => t.id === row.id))
for (const list of ['routing', 'autoEdits']) assert.deepEqual(s[list], [{ id: linked.id }])
assert.throws(() => web.act(['flow', row.id, 'new', '{}']), /missing_section/)
assert.equal(book.journal.at(-1).op, 'remove_requirement')
console.log('PASS · 需求删除归属、并发保护、关联决策复核、任务关闭与禁止旧编号重用')

// JSON round-trip as on a Hub restart. Deleted records stay out of every live view.
const state = JSON.parse(JSON.stringify(s))
const handler = (who = 'A', route = 'web') => shared(state, team, 'product', who, route)
const api = handler()
const ticket = api.bin()[0].ticket
assert.deepEqual(
  api.snapshot().sections.map((r) => r.id),
  [linked.id],
)
assert.deepEqual(handler('B').bin(), [])
assert.deepEqual(handler('A', 'mcp').bin(), [])
assert.throws(() => handler('B').restore(row.id, ticket), /other_owner/)
assert.throws(() => handler('A', 'mcp').restore(row.id, ticket), /product_only/)
assert.throws(() => api.restore(row.id, 'stale'), /missing_section/)
assert.equal(api.restore(row.id, ticket).step, 'restored')
assert.equal(api.bin().length, 0)
assert.throws(() => api.restore(row.id, ticket), /missing_section/)
assert.deepEqual(
  state.book.sections.map((r) => r.id),
  [row.id, linked.id],
)
assert.equal(state.book.sections[0].revision, 3)
assert.equal(state.book.sections[1].decisions[0].status, 'check')
assert.equal(state.discussions.length, 1)
assert.equal(state.book.journal.at(-1).op, 'restore_requirement')
const live = state.book.sections[0]
const id = live.id
const stampFor = () => removalStamp(state, id, hash(live).slice(0, 20))
team.front.push('C')
live.confirmed = 'approval'
live.consults = [
  { role: 'front', employeeNo: 'C', topic: 'example', state: 'open', question: '如何实现下载？', number: 1 },
]
live.prototype = {
  layout: 'flow',
  version: 1,
  pages: [{ id: 'index' }],
  comments: [
    {
      version: 1,
      number: 1,
      work: { role: 'front', member: 'C', state: 'waiting', thread: [], seq: 1 },
      text: '请检查下载',
    },
  ],
}
state.discussions[0].posts = [{ number: 2, version: 1, text: '讨论', discussion: true }]
state.discussions[0].threads = [{ number: 2, replies: [{ text: '答复' }] }]
state.book.devTests = [{ id, build: 'demo', employeeNo: 'C', caseId: 'case1', stamp: 'old' }]
state.book.impacts = [{ id, topic: 'test', state: 'waiting', member: 'C', role: 'front' }]
const stale = hash(live).slice(0, 20)
api.remove(id, stampFor())
const entry = api.bin()[0]
assert.equal(entry.comments, 2)
assert.equal(entry.pages, 1)
assert.throws(() => api.restore(id, ticket), /missing_section/)
assert.equal(api.restore(id, entry.ticket).step, 'restored')
assert.equal(live.confirmed, undefined)
assert.equal(live.prototype.version, 2)
assert.equal(live.prototype.comments[0].restoredVersion, 2)
assert.equal(state.discussions[0].posts[0].restoredVersion, 2)
assert.equal(state.discussions[0].threads[0].replies[0].text, '答复')
assert.equal(api.snapshot().sections[0].devTests[0].state, '待复验')
assert.equal(tasks(state, team, 'C').length, 0)
assert.equal(tasks(state, team, 'A').length, 0)
assert.equal(api.act(['inbox', id]).step, 'waiting')
assert.throws(() => api.act(['flow', id, stale, '{}']), /stale_section/)
assert(!state.routing.some((t) => t.id === id))
assert(!state.autoEdits.some((t) => t.id === id))
console.log('PASS · 回收站持久化、归属与二次删除、复核、自测失效、标注及回复保留、旧任务不重启')
