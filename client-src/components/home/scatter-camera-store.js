// 散落相机在「信息流 ⇄ 散落」整树重挂之间的会话级记忆。
// 纯函数 + 可注入 storage，避免只靠组件生命周期口口相传、没法回归测试。
import { ZOOM_MAX, ZOOM_MIN } from './scatter-camera.js'

export const SCATTER_CAMERA_KEY = 'meetclip.scatter.cam.v1'

function defaultStorage() {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

/** 校验并归一化相机；缺失、非数字或缩放超出可读区间时当作没有存档。 */
export function normalizeCamera(value) {
  if (!value || typeof value !== 'object') return null
  const x = Number(value.x)
  const y = Number(value.y)
  const s = Number(value.s)
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(s)) return null
  if (s < ZOOM_MIN || s > ZOOM_MAX) return null
  return { x, y, s }
}

export function readSavedCamera(storage = defaultStorage()) {
  try {
    if (typeof storage?.getItem !== 'function') return null
    return normalizeCamera(JSON.parse(storage.getItem(SCATTER_CAMERA_KEY) || 'null'))
  } catch {
    return null
  }
}

/** 相机目标（tx/ty/ts）或当前值（x/y/s）都能落成的四舍五入快照。 */
export function cameraSnapshot(camera) {
  const x = Number.isFinite(Number(camera?.tx)) ? Number(camera.tx) : Number(camera?.x)
  const y = Number.isFinite(Number(camera?.ty)) ? Number(camera.ty) : Number(camera?.y)
  const s = Number.isFinite(Number(camera?.ts)) ? Number(camera.ts) : Number(camera?.s)
  const normalized = normalizeCamera({ x, y, s })
  if (!normalized) return null
  return {
    x: Math.round(normalized.x),
    y: Math.round(normalized.y),
    s: Math.round(normalized.s * 1000) / 1000
  }
}

export function writeSavedCamera(camera, storage = defaultStorage()) {
  const snapshot = cameraSnapshot(camera)
  if (!snapshot) return null
  try {
    if (typeof storage?.setItem !== 'function') return snapshot
    storage.setItem(SCATTER_CAMERA_KEY, JSON.stringify(snapshot))
  } catch {
    // 隐私模式或配额满：视角只在本次挂载内有效。
  }
  return snapshot
}
