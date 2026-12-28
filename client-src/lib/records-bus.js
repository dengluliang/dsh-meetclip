/**
 * 记录列表的唯一事实来源。
 *
 * 之前这套东西长在两个地方：`RecordsBrowser` 自己 useState 存 `sessions`
 * 并每 3 秒轮询 `listSessions()`，而「我要看哪条记录」这件事由 `Panel` 用
 * `focus` 对象当 prop 一层层传给 `RecordsBrowser`，再由 `RecordsBrowser`
 * 用 `appliedFocus` 反推「这条 focus 用过了没有」。
 *
 * 现在：列表和「打开某条记录」的意图都在这里，`Panel` 只说
 * `focusRecord({ id, time })`，谁在渲染谁订阅。好处是定位不再依赖
 * 「RecordsBrowser 恰好已经挂载」——从首页/搜索点进记录时，意图先落库，
 * 视图挂载后自然读到，省掉了 nonce/appliedFocus 那套对账。
 *
 * 约定：
 * - 轮询按订阅数启停。没有订阅者（例如关掉资料库视图）就不发请求。
 * - `refreshRecords()` 只刷新列表；调用方自己决定要不要 await。
 * - 所有写入都走 `publish()`，订阅者拿到的是同一份不可变快照。
 */
import { listSessions } from './api.js'

const POLL_INTERVAL = 3000

const listeners = new Set()
let state = { sessions: [], loading: true, error: '', focus: null }
let timer = null
let inFlight = null
let focusSeq = 0
let generation = 0

function publish(next) {
  state = next
  for (const listener of [...listeners]) {
    try { listener(state) } catch {}
  }
}

export function getRecords() {
  return state
}

export function subscribeRecords(listener) {
  listeners.add(listener)
  if (listeners.size === 1) startPolling()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) stopPolling()
  }
}

function startPolling() {
  if (timer) return
  const tick = () => {
    if (document?.visibilityState === 'visible') refreshRecords()
  }
  refreshRecords({ quiet: false })
  timer = setInterval(tick, POLL_INTERVAL)
}

function stopPolling() {
  if (!timer) return
  clearInterval(timer)
  timer = null
}

/** 拉一次列表。并发调用合并到同一次请求，避免批量删除时打出一串。 */
export function refreshRecords({ quiet = true } = {}) {
  if (inFlight) return inFlight
  if (!quiet) publish({ ...state, loading: true })
  const myGeneration = generation
  const run = (async () => {
    try {
      const rows = await listSessions()
      if (myGeneration !== generation) return
      publish({ ...state, sessions: Array.isArray(rows) ? rows : [], loading: false, error: '' })
    } catch (failure) {
      if (myGeneration !== generation) return
      publish({ ...state, loading: false, error: failure?.message || String(failure) })
    } finally {
      if (inFlight === run) inFlight = null
    }
  })()
  inFlight = run
  return inFlight
}

/** 切换资料空间：立即丢弃上一个空间的列表、错误与定位目标，
 *  并让旧空间在途的请求结果失效（generation 校验）。 */
export function resetRecords() {
  generation += 1
  inFlight = null
  publish({ sessions: [], loading: true, error: '', focus: null })
  if (listeners.size) refreshRecords({ quiet: false })
}

/**
 * 「打开这条记录」的意图。`time` 是可选的起播时间点，
 * `nonce` 让同一条记录的第二次定位也能被消费（例如从首页再点一次同一张卡）。
 */
export function focusRecord({ id, title = '', kind = '', time = null } = {}) {
  if (!id) return
  focusSeq += 1
  publish({ ...state, focus: { id, title, kind, time, nonce: focusSeq } })
}

export function consumeRecordFocus() {
  if (!state.focus) return
  publish({ ...state, focus: null })
}

export function clearFocus() {
  if (!state.focus) return
  publish({ ...state, focus: null })
}

/** 测试与非浏览器环境用：把轮询定时器停掉，别把进程挂住。 */
export function __resetRecordsForTest() {
  stopPolling()
  generation += 1
  inFlight = null
  listeners.clear()
  state = { sessions: [], loading: true, error: '', focus: null }
}
