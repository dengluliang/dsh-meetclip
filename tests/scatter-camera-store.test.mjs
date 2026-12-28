import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  SCATTER_CAMERA_KEY,
  cameraSnapshot,
  normalizeCamera,
  readSavedCamera,
  writeSavedCamera
} from '../client-src/components/home/scatter-camera-store.js'

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)) },
    dump: () => Object.fromEntries(data)
  }
}

test('相机存档跨卸载/重挂往返：平移和缩放原样恢复', () => {
  const storage = memoryStorage()
  assert.equal(readSavedCamera(storage), null)

  // 组件卸载前把相机目标存下；这里模拟「散落 → 信息流 → 散落」的两次挂载。
  writeSavedCamera({ x: 0, y: 0, s: 1, tx: 412.4, ty: -128.6, ts: 1.18 }, storage)
  assert.deepEqual(readSavedCamera(storage), { x: 412, y: -129, s: 1.18 })
  assert.deepEqual(JSON.parse(storage.dump()[SCATTER_CAMERA_KEY]), { x: 412, y: -129, s: 1.18 })
})

test('未落地的 rAF 目标（x/y/s）和当前相机（tx/ty/ts）产出同一份存档', () => {
  const target = memoryStorage()
  const current = memoryStorage()
  writeSavedCamera({ x: 10.6, y: 20.4, s: 0.7543 }, target)
  writeSavedCamera({ tx: 10.6, ty: 20.4, ts: 0.7543 }, current)
  assert.deepEqual(readSavedCamera(target), readSavedCamera(current))
  assert.deepEqual(readSavedCamera(target), { x: 11, y: 20, s: 0.754 })
})

test('损坏、缺失、超出可读区间的存档被拒绝，不抛错', () => {
  assert.equal(normalizeCamera(null), null)
  assert.equal(normalizeCamera({ x: 'a', y: 1, s: 1 }), null)
  assert.equal(normalizeCamera({ x: 1, y: 1, s: 0.1 }), null)
  assert.equal(normalizeCamera({ x: 1, y: 1, s: 3 }), null)
  assert.equal(cameraSnapshot({}), null)

  assert.equal(readSavedCamera(memoryStorage({ [SCATTER_CAMERA_KEY]: '{broken' })), null)
  assert.equal(readSavedCamera(memoryStorage({ [SCATTER_CAMERA_KEY]: JSON.stringify({ x: 1, y: 1, s: 3 }) })), null)
  assert.equal(readSavedCamera({ getItem() { throw new Error('denied') } }), null)
  assert.equal(readSavedCamera(null), null)

  const throwing = {
    getItem() { throw new Error('denied') },
    setItem() { throw new Error('quota') }
  }
  assert.doesNotThrow(() => writeSavedCamera({ x: 1, y: 2, s: 1 }, throwing))
  assert.equal(writeSavedCamera({}), null)
})

test('ScatterCanvas 在 layout 清理里同步落盘，并在挂载 layout 阶段恢复相机', () => {
  const source = readFileSync(
    new URL('../client-src/components/home/ScatterCanvas.jsx', import.meta.url),
    'utf8'
  )
  assert.match(
    source,
    /useLayoutEffect\(\(\) => \(\) => \{\s*writeSavedCamera\(camTargetRef\.current \|\| cam\.current\)\s*\}, \[\]\)/,
    '卸载时必须用 layout 清理保存相机（passive cleanup 会晚于下一棵树挂载读档）'
  )
  assert.match(
    source,
    /const saved = readSavedCamera\(\)\s*if \(saved\) \{\s*flyTo\(saved, \{ instant: true \}\)\s*restoredRef\.current = true\s*return\s*\}/,
    '重新挂载时必须先恢复存档相机，而不是落到 frameHome'
  )
})
