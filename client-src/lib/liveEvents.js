// 采集中的记录会通过 SSE 推很多「只是指示器」的事件：画面运动分数每 0.5 秒一条、
// 还有 noop / heartbeat。它们不该触发整份详情重拉——重拉一次要解析几百 KB 的
// 快照并重绘整页，采集时整个渲染进程都会被它占满（表现为整个 DSH 窗口点不动）。
// 这里把「哪些事件值得重拉」收成一条规则，方便测试。
const INDICATOR_EVENTS = new Set(['noop', 'closed', 'motion', 'heartbeat', 'ping', 'tick'])

export function isIndicatorEvent(payload) {
  if (!payload || typeof payload !== 'object') return true
  return INDICATOR_EVENTS.has(String(payload.kind || ''))
}

/** 只有带有内容变化的事件才值得重拉详情。 */
export function shouldReloadForEvent(payload) {
  if (!payload || typeof payload !== 'object') return false
  if (!payload.kind) return true
  return !isIndicatorEvent(payload)
}

/** motion 事件只驱动侧栏那根灵敏度指示条。 */
export function motionOf(payload) {
  if (payload?.kind !== 'motion') return null
  const score = Number(payload.score)
  if (!Number.isFinite(score)) return null
  const threshold = Number(payload.threshold)
  return { score, threshold: Number.isFinite(threshold) && threshold > 0 ? threshold : null }
}

/**
 * live_media 事件：首个 HLS 分片 / 预览图落盘时后端只推一次，带的是可直接挂
 * 播放器的相对路径。它属于「数据」而不是「指示器」：前端打补丁即可，不重拉快照。
 */
export function liveMediaOf(payload) {
  if (payload?.kind !== 'live_media') return null
  const pick = (value) => (typeof value === 'string' && value.trim() ? value.trim() : '')
  const hls = pick(payload.hls)
  const preview = pick(payload.preview)
  if (!hls && !preview) return null
  return { hls, preview }
}

/**
 * 把 live_media 事件或 /live-media 探活结果并进详情：只补采集中的记录，
 * 空值不覆盖已有路径；没有变化时原对象返回，避免每秒一次的无谓重绘。
 */
export function withLiveMedia(detail, media) {
  if (!detail?.recording || !media || media.recording === false) return detail
  const hls = media.hls || detail.live_hls_path || null
  const preview = media.preview || detail.live_preview_path || null
  if (hls === (detail.live_hls_path || null) &&
      preview === (detail.live_preview_path || null)) return detail
  return { ...detail, live_hls_path: hls, live_preview_path: preview }
}
