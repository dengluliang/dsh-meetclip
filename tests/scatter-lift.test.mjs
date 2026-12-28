import assert from 'node:assert/strict'
import test from 'node:test'
import {
  LIFT_DURATION,
  LIFT_RELEASE_DURATION,
  canAnimateLift,
  liftKeyframes,
  releaseCardLift,
  startCardLift
} from '../client-src/components/home/scatter-lift.js'

function withGlobals(overrides, run) {
  const previous = new Map()
  for (const key of Object.keys(overrides)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { value: overrides[key], configurable: true, writable: true })
  }
  try {
    return run()
  } finally {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  }
}

test('lift 关键帧从基准倾角收到 35% 并抬起 4%，hover 起手从 0 开始', () => {
  assert.deepEqual(liftKeyframes(10), [
    { rotate: '10deg', scale: '1' },
    { rotate: '3.5deg', scale: '1.04' }
  ])
  assert.deepEqual(liftKeyframes(-8), [
    { rotate: '-8deg', scale: '1' },
    { rotate: '-2.8deg', scale: '1.04' }
  ])
  assert.deepEqual(liftKeyframes(-8, 0), [
    { rotate: '0deg', scale: '1' },
    { rotate: '-2.8deg', scale: '1.04' }
  ])
})

test('没有 WAAPI 或独立变换属性时降级，不创建动画', () => {
  assert.equal(canAnimateLift(null), false)
  assert.equal(canAnimateLift({}), false)
  const node = { animate() { throw new Error('must not be called') } }
  withGlobals({ CSS: { supports: () => false } }, () => {
    assert.equal(canAnimateLift(node), false)
    assert.equal(startCardLift(node, 10), null)
  })
})

test('支持时只动画 rotate/scale，reducedMotion 不启动', () => {
  const calls = []
  const node = {
    animate(frames, options) {
      calls.push({ frames, options })
      return { cancel() {} }
    }
  }
  withGlobals({ CSS: { supports: () => true } }, () => {
    const animation = startCardLift(node, 10, { hovered: true })
    assert.ok(animation)
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].frames, liftKeyframes(10, 0))
    assert.equal(calls[0].options.duration, LIFT_DURATION)
    assert.equal(calls[0].options.easing, 'cubic-bezier(.2, .8, .24, 1)')
    assert.equal(calls[0].options.fill, 'forwards')
    const keyframeProperties = new Set(calls[0].frames.flatMap((frame) => Object.keys(frame)))
    assert.deepEqual([...keyframeProperties].sort(), ['rotate', 'scale'], '位移不能经过 WAAPI')
    assert.equal(startCardLift(node, 10, { reduced: true }), null)
    assert.equal(calls.length, 1)
  })
})

test('松手先读当前视觉值，取消旧动画后再从该值淡回基准', () => {
  const log = []
  let finish = null
  const old = { cancel() { log.push('cancel-old') } }
  const release = {
    cancel() { log.push('cancel-release') },
    addEventListener(type, listener) { if (type === 'finish') finish = listener }
  }
  const node = {
    animate(frames, options) {
      log.push('animate-release')
      assert.deepEqual(frames, [
        { rotate: '3.5deg', scale: '1.04' },
        { rotate: '0deg', scale: '1' }
      ])
      assert.equal(options.duration, LIFT_RELEASE_DURATION)
      assert.equal(options.fill, 'forwards')
      return release
    }
  }
  withGlobals({
    getComputedStyle: () => {
      log.push('read-style')
      return { rotate: '3.5deg', scale: '1.04' }
    }
  }, () => {
    assert.equal(releaseCardLift(node, old), release)
    assert.deepEqual(log, ['read-style', 'cancel-old', 'animate-release'])
    assert.equal(typeof finish, 'function')
    finish()
    assert.deepEqual(log, ['read-style', 'cancel-old', 'animate-release', 'cancel-release'])
  })
})

test('已经回到基准或拿不到计算样式时只取消旧动画', () => {
  const log = []
  const old = { cancel() { log.push('cancel') } }
  withGlobals({ getComputedStyle: () => ({ rotate: 'none', scale: 'none' }) }, () => {
    assert.equal(releaseCardLift({ animate() { throw new Error('must not animate') } }, old), null)
    assert.deepEqual(log, ['cancel'])
  })
  const restored = []
  withGlobals({ getComputedStyle: undefined }, () => {
    assert.equal(releaseCardLift({ animate() { throw new Error('must not animate') } }, { cancel() { restored.push(true) } }), null)
    assert.deepEqual(restored, [true])
  })
})
