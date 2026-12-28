import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LIVE_EDGE_SECONDS, PLAYER_REBUILD_LIMIT, PLAYER_REBUILD_COOLDOWN_MS, PLAYER_STALL_MS,
  liveLag, livePlaybackState, shouldRebuildPlayer
} from '../client-src/lib/liveStatus.js'

test('lag：后端进度减播放位置，负数/脏值夹到 0', () => {
  assert.equal(liveLag(104, 20), 84)
  assert.equal(liveLag(20, 104), 0)
  assert.equal(liveLag('104', '20'), 84)
  assert.equal(liveLag(104, 'x'), 0)
  assert.equal(liveLag(null, 20), 0)
})

test('未采集时不给直播角标', () => {
  for (const recording of [false, undefined, null]) {
    const status = livePlaybackState({ recording, paused: true })
    assert.equal(status.state, 'idle')
    assert.equal(status.label, '')
  }
})

test('在播且贴着直播边缘：直播中', () => {
  const status = livePlaybackState({ recording: true, paused: false, lag: LIVE_EDGE_SECONDS })
  assert.equal(status.state, 'live')
  assert.equal(status.label, '直播中')
  assert.equal(status.atLiveEdge, true)
})

test('在播但落后：显示落后时长，不再叫 LIVE', () => {
  const status = livePlaybackState({ recording: true, paused: false, lag: 79 })
  assert.equal(status.state, 'behind')
  assert.equal(status.label, '落后 01:19')
  assert.equal(status.atLiveEdge, false)
})

test('暂停：显示已暂停 + 落后时长；短于 2 秒不报数', () => {
  assert.equal(livePlaybackState({ recording: true, paused: true, lag: 59 }).label, '已暂停 · 落后 00:59')
  assert.equal(livePlaybackState({ recording: true, paused: true, lag: 1 }).label, '已暂停')
  assert.equal(livePlaybackState({ recording: true, paused: true, lag: 59 }).state, 'paused')
})

test('状态优先级：error > connecting > paused > stalled > behind > live', () => {
  assert.equal(livePlaybackState({ recording: true, error: true, connecting: true, paused: true, lag: 99 }).state, 'error')
  assert.equal(livePlaybackState({ recording: true, connecting: true, paused: true, lag: 99 }).state, 'connecting')
  assert.equal(livePlaybackState({ recording: true, paused: true, stalled: true, lag: 99 }).state, 'paused')
  assert.equal(livePlaybackState({ recording: true, stalled: true, lag: 99 }).state, 'stalled')
  assert.equal(livePlaybackState({ recording: true, lag: 99 }).state, 'behind')
})

test('看门狗只在“在播 + 前台 + 8 秒不动 + 冷却外”触发', () => {
  const now = 1_800_000
  const base = { now, lastRebuildAt: now - PLAYER_REBUILD_COOLDOWN_MS - 1, rebuilds: 0, frozenMs: PLAYER_STALL_MS }
  assert.equal(shouldRebuildPlayer(base), true)
  assert.equal(shouldRebuildPlayer({ ...base, paused: true }), false)
  assert.equal(shouldRebuildPlayer({ ...base, hidden: true }), false)
  assert.equal(shouldRebuildPlayer({ ...base, error: true }), false)
  assert.equal(shouldRebuildPlayer({ ...base, frozenMs: PLAYER_STALL_MS - 1 }), false)
  assert.equal(shouldRebuildPlayer({ ...base, lastRebuildAt: now - 1 }), false)
  assert.equal(shouldRebuildPlayer({ ...base, rebuilds: PLAYER_REBUILD_LIMIT }), false)
})
