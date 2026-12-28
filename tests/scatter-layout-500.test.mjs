import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import {
  SCATTER_GAP,
  buildLayout,
  entryKey,
  rectOverlap
} from '../client-src/components/home/scatter-layout.js'

function session(id, extra = {}) {
  return { type: 'session', item: { id, title: id, kind: 'live', ...extra } }
}

function highlight(id) {
  return { type: 'highlight', item: { id, note: '金句', session_id: 's1', ts: 1 } }
}

function note(id, extra = {}) {
  return { type: 'note', item: { id, text: '便利签', kind: 'note', ...extra } }
}

function image(id, extra = {}) {
  return { type: 'image', item: { id, width: 600, height: 400, ...extra } }
}

function pack(id) {
  return { type: 'pack', item: { id, title: '卡包', created_at: 1, updated_at: 2, count: 2, members: [] } }
}

function doc(id) {
  return { type: 'doc', item: { id, title: `文档 ${id}` } }
}

function batch(id) {
  return { type: 'batch', item: { id, title: '批量视频', created_at: 1, total: 2, active: 1, counts: { done: 1, queued: 1 }, members: [] } }
}

/** 和线上摘录墙相同的混合构成：会话、便利签、图片、金句、卡包、文档、批次。 */
function mixedEntries(count) {
  return Array.from({ length: count }, (_, index) => {
    const id = `card-${index}`
    switch (index % 11) {
      case 0: return note(id)
      case 1: return note(id, { kind: 'todo' })
      case 2: return image(id, { width: 500 + (index % 5) * 40, height: 380 + (index % 3) * 90 })
      case 3: return highlight(id)
      case 4: return pack(id)
      case 5: return doc(id)
      case 6: return batch(id)
      default: return session(id, index % 3 === 0 ? { cover: { value: 'c.jpg' } } : {})
    }
  })
}

function rectOf(position) {
  return { x: position.x, y: position.y, w: position.w, h: position.h }
}

function assertNoOverlap(layout, gap = SCATTER_GAP) {
  const keys = Object.keys(layout.positions)
  const hero = { x: layout.hero.x, y: layout.hero.y, w: layout.hero.w, h: layout.hero.h }
  for (let i = 0; i < keys.length; i += 1) {
    const a = layout.positions[keys[i]]
    assert.equal(rectOverlap(rectOf(a), hero, gap), false, `${keys[i]} 压住了 Hero`)
    for (let j = i + 1; j < keys.length; j += 1) {
      const b = layout.positions[keys[j]]
      assert.equal(rectOverlap(rectOf(a), rectOf(b), gap), false, `${keys[i]} 和 ${keys[j]} 间距不足`)
    }
  }
}

test('500 张混合卡片冷启动一次落位：收敛、零重叠、确定、previous 不漂移', () => {
  const entries = mixedEntries(500)
  const started = performance.now()
  const first = buildLayout(entries)
  const elapsed = performance.now() - started

  assert.equal(first.converged, true)
  assert.equal(Object.keys(first.positions).length, entries.length)
  assertNoOverlap(first, SCATTER_GAP)
  // 取整后也不能吃掉 1px 间距；旧实现 500 张会留下几十处重叠。
  assertNoOverlap(first, SCATTER_GAP - 1)

  const second = buildLayout(entries)
  assert.deepEqual(second.positions, first.positions, '同样输入必须得到同样结果')
  const reused = buildLayout(entries, { previous: first })
  assert.deepEqual(reused.positions, first.positions, 'previous 不应让已稳定的墙面漂移')
  assert.ok(elapsed < 1500, `500 张布局耗时 ${elapsed.toFixed(1)}ms`)
})

test('500 张卡片带图钉/手动位置仍零重叠，新增卡片不挪动固定卡', () => {
  const entries = mixedEntries(500)
  const manualKey = entryKey(entries[3])
  const pinnedKeys = [entryKey(entries[10]), entryKey(entries[260])]
  const manual = { [manualKey]: { x: 0, y: 0 } }
  const pins = Object.fromEntries(pinnedKeys.map((key) => [key, true]))

  const layout = buildLayout(entries, { manual, pins })
  assert.equal(layout.converged, true)
  assertNoOverlap(layout, SCATTER_GAP)

  const before = pinnedKeys.map((key) => layout.positions[key])
  const added = buildLayout([...entries, session('extra')], { manual, pins, previous: layout })
  assert.equal(added.converged, true)
  assertNoOverlap(added, SCATTER_GAP)
  pinnedKeys.forEach((key, index) => {
    assert.deepEqual(added.positions[key], before[index], `图钉卡 ${key} 被挪动了`)
  })
})

test('散落墙按 8 张一批渐进挂载，避免 24 张批次在 4× CPU 下的长帧回退', () => {
  const source = readFileSync(new URL('../client-src/components/home/ScatterCanvas.jsx', import.meta.url), 'utf8')
  assert.match(source, /React\.useState\(8\)/)
  assert.match(source, /setPaintLimit\(\(value\) => Math\.min\(value \+ 8, renderEntries\.length\)\)/)
})
