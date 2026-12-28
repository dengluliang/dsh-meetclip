import assert from 'node:assert/strict'
import test from 'node:test'
import {
  packDeletePlan,
  packDeleteSummary,
  runPackDelete
} from '../client-src/components/home/pack-delete-model.js'

function member(type, id, extra = {}) {
  return { type, id, ...extra }
}

function pack(members, extra = {}) {
  return { id: 'pack-1', title: '测试卡包', count: members.length, members, ...extra }
}

function batch(id, members) {
  return {
    id,
    title: `批次 ${id}`,
    members: members.map(([sid, status]) => ({ id: sid, kind: 'link_video', status, title: sid }))
  }
}

test('删除清单按类型计数，并把批次展开成真实记录', () => {
  const rows = pack([
    member('session', 's1', { kind: 'live', status: 'done' }),
    member('batch', 'b1'),
    member('batch', 'b1'),
    member('highlight', '7', { session_id: 'outside' }),
    member('highlight', '8', { session_id: 's1' }),
    member('note', 'n1'),
    member('image', 'i1'),
    member('doc', 'doc:abc123')
  ])
  const plan = packDeletePlan(rows, {
    batches: [batch('b1', [['s2', 'done'], ['s3', 'queued']])]
  })
  assert.equal(plan.total, 8)
  assert.deepEqual(plan.counts, { session: 1, batch: 2, highlight: 2, note: 1, image: 1, doc: 1 })
  assert.deepEqual(plan.sessionIds, ['s1', 's2', 's3'])
  assert.deepEqual(plan.batchIds, ['b1', 'b1'])
  // 记录自带的标记由记录级联删除，只有来源记录不在本次删除范围的标记才单删。
  assert.deepEqual(plan.marks, ['7'])
  assert.deepEqual(plan.notes, ['n1'])
  assert.deepEqual(plan.images, ['i1'])
  assert.deepEqual(plan.docs, ['abc123'])
  assert.deepEqual(plan.activeRecords.map((row) => row.id), ['s3'])
  assert.deepEqual(plan.missingBatches, [])
})

test('不同来源的同一记录只删一次；批次详情缺失时显式报告', () => {
  const plan = packDeletePlan(pack([
    member('session', 's1', { status: 'done' }),
    member('batch', 'b1'),
    member('batch', 'missing')
  ]), { batches: [batch('b1', [['s1', 'done']])] })
  assert.deepEqual(plan.sessionIds, ['s1'])
  assert.deepEqual(plan.missingBatches, ['missing'])
})

test('摘要只列出数量大于零的类型', () => {
  assert.equal(packDeleteSummary(packDeletePlan(pack([
    member('session', 's1', { status: 'done' }),
    member('session', 's2', { status: 'done' }),
    member('doc', 'doc:x')
  ]))), '2 条记录、1 张链接卡片')
  assert.equal(packDeleteSummary(packDeletePlan(pack([]))), '')
})

test('执行删除：先取消进行中任务，重试记录删除，全部成功后才删卡包', async () => {
  const calls = { cancel: [], sessions: 0, notes: [], images: [], docs: [], marks: [], packs: [] }
  const plan = packDeletePlan(pack([
    member('session', 's1', { kind: 'live', status: 'done' }),
    member('session', 's2', { kind: 'meeting', status: 'queued' }),
    member('note', 'n1'),
    member('image', 'i1'),
    member('doc', 'doc:d1'),
    member('highlight', '7', { session_id: 'outside' })
  ]))
  const result = await runPackDelete(plan, {
    cancelSession: async (id) => { calls.cancel.push(id) },
    cancelLink: async (id) => { calls.cancel.push(id) },
    deleteSessions: async (ids) => {
      calls.sessions += 1
      if (calls.sessions === 1) return { failed: [{ id: 's1', message: '还在处理' }], deleted: ['s2'] }
      return { failed: [], deleted: ids }
    },
    deleteStickyNote: async (id) => { calls.notes.push(id) },
    deleteBoardImage: async (id) => { calls.images.push(id) },
    deleteDocCard: async (id) => { calls.docs.push(id) },
    deleteMark: async (id) => { calls.marks.push(id) },
    deletePack: async (id) => { calls.packs.push(id) },
    sleep: async () => {}
  })
  assert.deepEqual(calls.cancel, ['s2'])
  assert.equal(calls.sessions, 2)
  assert.deepEqual(calls.notes, ['n1'])
  assert.deepEqual(calls.images, ['i1'])
  assert.deepEqual(calls.docs, ['d1'])
  assert.deepEqual(calls.marks, ['7'])
  assert.deepEqual(calls.packs, ['pack-1'])
  assert.equal(result.packDeleted, true)
  assert.equal(result.deletedRecords, 2)
  assert.deepEqual(result.failed, [])
})

test('执行删除：任何失败都保留卡包；已不存在的卡片按成功处理', async () => {
  const calls = { packs: 0, attempts: 0 }
  const plan = packDeletePlan(pack([
    member('session', 's1', { status: 'done' }),
    member('note', 'gone'),
    member('image', 'boom')
  ]))
  const result = await runPackDelete(plan, {
    deleteSessions: async () => ({ failed: [{ id: 's1' }] }),
    deleteStickyNote: async () => { const error = new Error('不存在'); error.status = 404; throw error },
    deleteBoardImage: async () => { throw new Error('磁盘错误') },
    deletePack: async () => { calls.packs += 1 },
    sleep: async () => { calls.attempts += 1 },
    retries: 2
  })
  assert.equal(calls.packs, 0)
  assert.equal(calls.attempts, 1)
  assert.equal(result.packDeleted, false)
  assert.equal(result.failed.length, 2)
  assert.deepEqual(result.failed.map((row) => row.type), ['session', 'image'])
})

test('空卡包不需要发删除请求', async () => {
  const plan = packDeletePlan(pack([]))
  const result = await runPackDelete(plan, { deleteSessions: async () => { throw new Error('must not call') } })
  assert.equal(result.total, 0)
  assert.deepEqual(result.failed, [])
})
