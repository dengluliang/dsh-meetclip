// 拖动起手的短促 lift：只让 WAAPI 动画 CSS 独立变换属性 rotate/scale，
// 位移仍由 ScatterCanvas 在每个 pointermove 里直接写 inline transform。
// 这样抬起动画有自己的短时间轴，指针跟手完全不经过 WAAPI；不支持独立变换属性时
// 调用方退回原来的即时 lift（inline transform），不强行拖慢拖拽。
export const LIFT_DURATION = 140
export const LIFT_RELEASE_DURATION = 160
export const LIFT_EASING = 'cubic-bezier(.2, .8, .24, 1)'

/** 从 base 倾角收到略小的拖动倾角并抬起 4%。hovered 时视觉倾角已被 hover 归零。 */
export function liftKeyframes(tilt, startTilt = tilt) {
  const start = Number.isFinite(Number(startTilt)) ? Number(startTilt) : 0
  const end = Math.round((Number.isFinite(Number(tilt)) ? Number(tilt) : 0) * 350) / 1000
  return [
    { rotate: `${start}deg`, scale: '1' },
    { rotate: `${end}deg`, scale: '1.04' }
  ]
}

export function canAnimateLift(node) {
  if (!node || typeof node.animate !== 'function') return false
  try {
    if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false
    return CSS.supports('rotate', '1deg') && CSS.supports('scale', '1')
  } catch {
    return false
  }
}

/**
 * 起手 lift。返回 WAAPI Animation 表示 rotate/scale 已交给它托管；
 * 返回 null 时调用方继续把 rotate/scale 写进 inline transform。
 */
export function startCardLift(node, tilt, { reduced = false, hovered = false } = {}) {
  if (reduced || !canAnimateLift(node)) return null
  try {
    return node.animate(liftKeyframes(tilt, hovered ? 0 : tilt), {
      duration: LIFT_DURATION,
      easing: LIFT_EASING,
      fill: 'forwards'
    })
  } catch {
    return null
  }
}

/**
 * 松手/取消时把独立 rotate/scale 用一小段 WAAPI 淡回基准值，再释放托管。
 * 在取消旧动画前先读取它当前的视觉值，快速轻甩也不会先跳回终点再落位。
 */
export function releaseCardLift(node, animation) {
  if (!animation) return null
  let from = null
  try {
    if (node && typeof getComputedStyle === 'function') {
      const style = getComputedStyle(node)
      const rotate = style?.rotate
      const scale = style?.scale
      if (rotate && rotate !== 'none' && rotate !== '0deg') {
        from = { rotate, scale: scale && scale !== 'none' ? scale : '1' }
      }
    }
  } catch {
    from = null
  }
  try {
    animation.cancel()
  } catch {
    // 已经结束或被别处取消。
  }
  if (!from || !node || typeof node.animate !== 'function') return null
  try {
    const release = node.animate([
      from,
      { rotate: '0deg', scale: '1' }
    ], {
      duration: LIFT_RELEASE_DURATION,
      easing: LIFT_EASING,
      fill: 'forwards'
    })
    if (typeof release?.addEventListener === 'function') {
      release.addEventListener('finish', () => {
        try {
          release.cancel()
        } catch {
          // 组件卸载/新动画接管时可能已经被取消。
        }
      })
    }
    return release
  } catch {
    return null
  }
}
