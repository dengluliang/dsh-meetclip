import test from 'node:test'
import assert from 'node:assert/strict'
import { isIndicatorEvent, liveMediaOf, motionOf, shouldReloadForEvent, withLiveMedia } from '../client-src/lib/liveEvents.js'

test('motion 事件不触发详情重拉', () => {
  // 采集时每 0.5 秒一条：重拉等于每半秒解析并重绘整份记录，整窗会点不动。
  assert.equal(shouldReloadForEvent({ kind: 'motion', score: 3.1, threshold: 4 }), false)
  assert.equal(isIndicatorEvent({ kind: 'motion' }), true)
})

test('noop/closed/heartbeat 也不重拉', () => {
  for (const kind of ['noop', 'closed', 'heartbeat', 'ping', 'tick']) {
    assert.equal(shouldReloadForEvent({ kind }), false, kind)
  }
})

test('内容类事件仍然重拉：转写、截图、标记、状态、结束', () => {
  for (const kind of ['status', 'transcript', 'shot', 'mark', 'warn', 'end_prompt', 'done', 'error', 'cancelled']) {
    assert.equal(shouldReloadForEvent({ kind }), true, kind)
  }
})

test('未知/缺失 kind 保守地重拉，避免漏掉新事件类型', () => {
  assert.equal(shouldReloadForEvent({}), true)
  assert.equal(shouldReloadForEvent({ kind: 'something_new' }), true)
  assert.equal(shouldReloadForEvent(null), false)
})

test('motionOf 只接受有限的 score，阈值缺失时给 null', () => {
  assert.deepEqual(motionOf({ kind: 'motion', score: '3.2', threshold: 4 }), { score: 3.2, threshold: 4 })
  assert.deepEqual(motionOf({ kind: 'motion', score: 2 }), { score: 2, threshold: null })
  assert.equal(motionOf({ kind: 'motion', score: 'x' }), null)
  assert.equal(motionOf({ kind: 'status', score: 2 }), null)
})

test('live_media 只认自己的 kind，并归一化空路径', () => {
  assert.deepEqual(liveMediaOf({ kind: 'live_media', hls: 'live/index.m3u8' }), { hls: 'live/index.m3u8', preview: '' })
  assert.deepEqual(liveMediaOf({ kind: 'live_media', hls: 'live/index.m3u8', preview: 'preview.jpg' }),
    { hls: 'live/index.m3u8', preview: 'preview.jpg' })
  assert.deepEqual(liveMediaOf({ kind: 'live_media', hls: '  live/index.m3u8  ', preview: 42 }),
    { hls: 'live/index.m3u8', preview: '' })
  assert.equal(liveMediaOf({ kind: 'live_media' }), null)
  assert.equal(liveMediaOf({ kind: 'live_media', hls: '', preview: '   ' }), null)
  assert.equal(liveMediaOf({ kind: 'progress', hls: 'live/index.m3u8' }), null)
  assert.equal(liveMediaOf(null), null)
})

test('live_media 是数据事件：旧 client 会保守重拉，新 client 自己打补丁', () => {
  // 保守重拉是有意的降级：旧版本收到未知 kind 时至少还能拿到快照里的路径。
  assert.equal(shouldReloadForEvent({ kind: 'live_media', hls: 'live/index.m3u8' }), true)
  assert.equal(isIndicatorEvent({ kind: 'live_media' }), false)
})

test('withLiveMedia 只补采集中的记录，空值不覆盖已有路径', () => {
  const live = { id: 's1', recording: true, live_hls_path: null, live_preview_path: null, title: '发布会' }
  const merged = withLiveMedia(live, { hls: 'live/index.m3u8', preview: 'preview.jpg' })
  assert.equal(merged.live_hls_path, 'live/index.m3u8')
  assert.equal(merged.live_preview_path, 'preview.jpg')
  assert.equal(merged.title, '发布会')

  // 事件只带一个字段时，另一个已有路径不能被清掉。
  const both = withLiveMedia({ ...live, live_hls_path: 'live/index.m3u8' }, { hls: '', preview: 'preview.jpg' })
  assert.equal(both.live_hls_path, 'live/index.m3u8')
  assert.equal(both.live_preview_path, 'preview.jpg')

  // 没有变化时返回原对象：每秒一次的探活不能触发无谓重绘。
  const settled = { ...live, live_hls_path: 'live/index.m3u8' }
  assert.equal(withLiveMedia(settled, { hls: 'live/index.m3u8', preview: '' }), settled)
  assert.equal(withLiveMedia(live, { hls: '', preview: '' }), live)
})

test('withLiveMedia 不碰已结束/非采集的记录', () => {
  const done = { id: 's2', recording: false, live_hls_path: 'live/index.m3u8' }
  assert.equal(withLiveMedia(done, { hls: 'live/index.m3u8' }), done)
  const live = { id: 's3', recording: true, live_hls_path: null }
  assert.equal(withLiveMedia(live, { recording: false, hls: 'live/index.m3u8' }), live)
  assert.equal(withLiveMedia(null, { hls: 'live/index.m3u8' }), null)
})
