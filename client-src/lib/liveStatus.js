import { clock } from './format.js'

/**
 * 播放健康是“播放器自己的事”，采集健康是“后端的事”。
 * 旧界面只拿 detail.recording 当 LIVE，导致暂停/卡住/落后仍显示直播中。
 *
 * 这些常量放在纯函数模块里，便于单测；页面只负责提供 paused/connecting/stalled。
 */
export const LIVE_EDGE_SECONDS = 12        // 超过 12 秒没追到直播最新画面，就算“落后”
export const PLAYER_STALL_MS = 8_000       // 8 秒 currentTime 不动，判定画面卡住
export const PLAYER_REBUILD_COOLDOWN_MS = 30_000
export const PLAYER_REBUILD_LIMIT = 2
export const PLAYER_REBUILD_WINDOW_MS = 60_000

/** 直播最新位置（后端已录秒数）与播放位置的差，夹到非负。 */
export function liveLag(captureSeconds, playerSeconds) {
  const capture = Number(captureSeconds)
  const player = Number(playerSeconds)
  if (!Number.isFinite(capture) || !Number.isFinite(player)) return 0
  return Math.max(0, capture - player)
}

/**
 * 播放角标。只描述“播放器看到的现实”，不碰采集状态：
 * - recording=false：不显示
 * - error：出错
 * - paused：已暂停 + 落后多久（暂停越久数字越大）
 * - stalled：看门狗已确认画面不动
 * - connecting：播放器在重连
 * - behind：在播，但落后超过 LIVE_EDGE_SECONDS
 * - live：在播且贴着直播边缘
 */
export function livePlaybackState({ recording, paused, connecting, stalled, error, lag } = {}) {
  const seconds = Math.max(0, Number(lag) || 0)
  const base = { lag: seconds, atLiveEdge: false }
  if (!recording) return { ...base, state: 'idle', tone: 'idle', label: '' }
  if (error) return { ...base, state: 'error', tone: 'error', label: '播放出错 · 可重试' }
  // 首帧还没挂上时 video.paused=true，这时该说“正在连接”而不是“已暂停”。
  if (connecting) return { ...base, state: 'connecting', tone: 'busy', label: '正在连接直播…' }
  if (paused) {
    return {
      ...base,
      state: 'paused',
      tone: 'warn',
      label: seconds >= 2 ? `已暂停 · 落后 ${clock(seconds)}` : '已暂停'
    }
  }
  if (stalled) return { ...base, state: 'stalled', tone: 'warn', label: '画面卡住 · 正在恢复' }
  if (seconds > LIVE_EDGE_SECONDS) {
    return { ...base, state: 'behind', tone: 'warn', label: `落后 ${clock(seconds)}` }
  }
  return { ...base, state: 'live', tone: 'ok', label: '直播中', atLiveEdge: true }
}

/** 看门狗是否该重建播放器；纯函数便于测试冷却/次数上限。 */
export function shouldRebuildPlayer({ now, lastRebuildAt, rebuilds, frozenMs, paused, hidden, error }) {
  if (paused || hidden || error) return false
  if (!Number.isFinite(frozenMs) || frozenMs < PLAYER_STALL_MS) return false
  if (!Number.isFinite(lastRebuildAt) || now - lastRebuildAt < PLAYER_REBUILD_COOLDOWN_MS) return false
  if (Number(rebuilds) >= PLAYER_REBUILD_LIMIT) return false
  return true
}
