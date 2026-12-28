// 散落画布布局：Hero 居中的世界坐标，所有卡片（记录/金句/便利签/图片）一起参与避让。
//
// 位置是卡片中心点，纵横向都可以为负；组件渲染时换算成 left/top。
// 布局是幂等的：同样的 entries + manual + pins + previous 一定得到同样结果，
// 这样轮询刷新和 React 重渲染都不会让墙面漂移。

export const SCATTER_GAP = 24
export const HERO_SIZE = { w: 540, h: 372 }
export const SPIRAL = {
  angle: 2.39996,
  radius: 220,
  radiusStep: 118,
  stretchX: 1.34,
  stretchY: 0.88
}

function textHash(value) {
  let hash = 2166136261
  for (const ch of String(value ?? '')) {
    hash ^= ch.charCodeAt(0)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function seeded(seed) {
  let value = (seed || 1) >>> 0
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0
    return value / 4294967296
  }
}

export function entryKey(entry) {
  return `${entry?.type || 'entry'}-${entry?.item?.id ?? ''}`
}

function widthOf(entry) {
  const hash = textHash(entry?.item?.id)
  if (entry?.type === 'pack') return 272
  if (entry?.type === 'batch') return 268
  if (entry?.type === 'note') return 246
  if (entry?.type === 'image') return 232 + (hash % 3) * 18
  if (entry?.type === 'highlight') return 210 + (hash % 3) * 16
  if (entry?.type === 'doc') return 252
  return entry?.item?.cover?.value ? 242 + (hash % 4) * 16 : 220 + (hash % 4) * 16
}

function heightOf(entry, width = widthOf(entry)) {
  if (entry?.type === 'pack') return 208
  if (entry?.type === 'batch') return 196
  if (entry?.type === 'note') return entry?.item?.kind === 'todo' ? 224 : 190
  if (entry?.type === 'image') {
    const ratio = Number(entry?.item?.width) > 0 && Number(entry?.item?.height) > 0
      ? Number(entry.item.height) / Number(entry.item.width)
      : 0.75
    return Math.round(Math.min(330, Math.max(150, width * ratio)))
  }
  if (entry?.type === 'highlight') return 196
  if (entry?.type === 'doc') return 112
  return entry?.item?.cover?.value ? Math.round(width * 0.78) + 182 : 204 + (textHash(entry?.item?.id) % 3) * 16
}

/** 卡片估算尺寸：和 CSS 里的固定宽高保持一致，避免求解出的间距和眼睛看到的不一样。 */
export function entrySize(entry) {
  const w = widthOf(entry)
  return { w, h: heightOf(entry, w) }
}

/** 卡片轻微倾斜，按 id 稳定；范围约 ±2.5°。 */
export function entryTilt(entry) {
  return ((textHash(entry?.item?.id) % 17) - 8) * 0.32
}

function toPosition(value) {
  if (!value || typeof value !== 'object') return null
  const x = Number(value.x)
  const y = Number(value.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x, y }
}

/** 便利签和图片卡在服务端存了创建时的世界坐标，只在没有手动位置时当种子。 */
function serverSeed(entry) {
  if (entry?.type !== 'note' && entry?.type !== 'image') return null
  const x = Number(entry?.item?.x)
  const y = Number(entry?.item?.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  if (x === 0 && y === 0) return null
  return { x, y }
}

function spiralPoint(index, rand) {
  const angle = index * SPIRAL.angle + rand() * 0.5
  const radius = SPIRAL.radius + SPIRAL.radiusStep * Math.sqrt(index + 1)
  return {
    x: Math.cos(angle) * radius * SPIRAL.stretchX,
    y: Math.sin(angle) * radius * SPIRAL.stretchY
  }
}

function heroRect(hero) {
  return {
    x: 0,
    y: 0,
    w: Math.max(120, Number(hero?.w) || HERO_SIZE.w),
    h: Math.max(120, Number(hero?.h) || HERO_SIZE.h)
  }
}

function overlapX(a, b, gap) {
  return (a.w + b.w) / 2 + gap - Math.abs(a.x - b.x)
}

function overlapY(a, b, gap) {
  return (a.h + b.h) / 2 + gap - Math.abs(a.y - b.y)
}

export function rectOverlap(a, b, gap = 0) {
  return overlapX(a, b, gap) > 0 && overlapY(a, b, gap) > 0
}

/** 把一张卡从一堆障碍里用最小位移顶出来；用于落点归一和固定卡落位。 */
export function nudgeOutOf(node, obstacles, gap = SCATTER_GAP, maxSteps = 48) {
  const next = { x: Number(node.x) || 0, y: Number(node.y) || 0, w: node.w, h: node.h }
  for (let step = 0; step < maxSteps; step += 1) {
    let moved = false
    for (const other of obstacles) {
      if (!other || other === node) continue
      const ox = overlapX(next, other, gap)
      const oy = overlapY(next, other, gap)
      if (ox <= 0 || oy <= 0) continue
      moved = true
      if (ox < oy) {
        next.x += (Math.sign(next.x - other.x) || 1) * ox
      } else {
        next.y += (Math.sign(next.y - other.y) || 1) * oy
      }
    }
    if (!moved) break
  }
  return next
}

const GRID_BIAS = 1 << 21
const GRID_STRIDE = 1 << 23

function gridKey(cx, cy) {
  // 坐标超出安全范围时退回字符串键，避免极端的持久化坐标把两格挤成同一键。
  if (cx < -GRID_BIAS || cx >= GRID_BIAS || cy < -GRID_BIAS || cy >= GRID_BIAS) return `${cx},${cy}`
  return (cx + GRID_BIAS) * GRID_STRIDE + (cy + GRID_BIAS)
}

/**
 * 已落位卡片的占位网格。格子边长大于最大卡片的宽/高 + gap，
 * 所以任何可能与候选落点重叠的卡片只会在它所在格子的 3×3 邻域里。
 */
function createOccupancy(nodes, gap, hero) {
  let widest = 0
  let tallest = 0
  for (const node of nodes) {
    if (node.w > widest) widest = node.w
    if (node.h > tallest) tallest = node.h
  }
  const cell = Math.max(1, widest + gap, tallest + gap)
  const buckets = new Map()
  let rightmost = hero.x + hero.w / 2
  function insert(node) {
    const key = gridKey(Math.floor(node.x / cell), Math.floor(node.y / cell))
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = []
      buckets.set(key, bucket)
    }
    bucket.push(node)
    const right = node.x + node.w / 2
    if (right > rightmost) rightmost = right
  }
  function clear(candidate, clearance) {
    const heroX = (candidate.w + hero.w) / 2 + clearance - Math.abs(candidate.x - hero.x)
    if (heroX > 0) {
      const heroY = (candidate.h + hero.h) / 2 + clearance - Math.abs(candidate.y - hero.y)
      if (heroY > 0) return false
    }
    const cx = Math.floor(candidate.x / cell)
    const cy = Math.floor(candidate.y / cell)
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const bucket = buckets.get(gridKey(cx + dx, cy + dy))
        if (!bucket) continue
        for (const other of bucket) {
          if ((candidate.w + other.w) / 2 + clearance - Math.abs(candidate.x - other.x) <= 0) continue
          if ((candidate.h + other.h) / 2 + clearance - Math.abs(candidate.y - other.y) <= 0) continue
          return false
        }
      }
    }
    return true
  }
  function beyondRight(node, clearance) {
    // 环搜索理论上不会落空；真落空时放到所有已占位卡右侧，绝不留重叠。
    return { x: Math.round(rightmost + clearance + node.w / 2), y: Math.round(node.y), w: node.w, h: node.h }
  }
  return { insert, clear, beyondRight }
}

/** 从落点向外按环找最近的空地；每圈只用一次网格查询，不再扫描满墙障碍。 */
function findSpotInGrid(node, occupancy, gap, step) {
  const startX = node.x
  const startY = node.y
  const offset = (textHash(node.key || '') % 12) / 12 * Math.PI * 2
  for (let radius = step; radius <= 200000; radius += step) {
    const count = radius <= 96 ? 8 : 12
    for (let index = 0; index < count; index += 1) {
      const angle = offset + (index / count) * Math.PI * 2
      const candidate = {
        x: Math.round(startX + Math.cos(angle) * radius),
        y: Math.round(startY + Math.sin(angle) * radius),
        w: node.w,
        h: node.h
      }
      if (occupancy.clear(candidate, gap)) return candidate
    }
  }
  return null
}

function ringStepFor(count) {
  // 小墙面允许更细的环，排得更紧；大墙面用粗环把候选点数量压下来。结果只由输入决定。
  return count <= 120 ? 24 : 64
}

/**
 * 确定性顺序落位：固定卡先按原语义落位；其余卡按列表顺序占自己的种子点，
 * 种子被占（或取整后相碰）时才在网格里向外找最近的空地。
 * 每张卡一旦落位就不再移动，因此没有全局松弛的 O(n²) 每轮扫描和来回振荡。
 */
function placeNodes(nodes, hero, gap) {
  const occupancy = createOccupancy(nodes, gap, hero)
  const fixed = []
  for (const node of nodes) {
    if (!node.fixed) continue
    const settled = nudgeOutOf(node, [hero, ...fixed], gap)
    node.x = Math.round(settled.x)
    node.y = Math.round(settled.y)
    fixed.push({ x: node.x, y: node.y, w: node.w, h: node.h })
    occupancy.insert(node)
  }
  const step = ringStepFor(nodes.length)
  for (const node of nodes) {
    if (node.fixed) continue
    const seed = {
      x: Math.round(node.x),
      y: Math.round(node.y),
      w: node.w,
      h: node.h
    }
    const spot = occupancy.clear(seed, gap)
      ? seed
      : (findSpotInGrid({ x: seed.x, y: seed.y, w: seed.w, h: seed.h, key: node.key }, occupancy, gap, step)
        || occupancy.beyondRight(seed, gap))
    node.x = spot.x
    node.y = spot.y
    occupancy.insert(node)
  }
}

/**
 * 计算整面墙的位置。
 *
 * @param {Array} entries 全部可上墙的卡片，顺序决定落位优先级
 * @param {object} options
 * @param {object} options.manual   手动位置 { [key]: { x, y } }
 * @param {object} options.pins     图钉 { [key]: true }
 * @param {object|null} options.previous 上一次布局结果，用来保持稳定
 * @returns {{ positions: object, hero: object, converged: boolean }}
 */
export function buildLayout(entries, options = {}) {
  const list = Array.isArray(entries) ? entries.filter((entry) => entry?.item?.id != null) : []
  const manual = options.manual && typeof options.manual === 'object' ? options.manual : {}
  const pins = options.pins && typeof options.pins === 'object' ? options.pins : {}
  const previous = options.previous?.positions && typeof options.previous.positions === 'object'
    ? options.previous.positions
    : null
  const gap = Number.isFinite(Number(options.gap)) ? Math.max(0, Number(options.gap)) : SCATTER_GAP
  const hero = heroRect(options.hero)
  const rand = seeded(7919)
  const nodes = []
  const seen = new Set()

  list.forEach((entry, index) => {
    const key = entryKey(entry)
    if (seen.has(key)) return
    seen.add(key)
    const size = entrySize(entry)
    const manualPos = toPosition(manual[key])
    const previousPos = toPosition(previous?.[key])
    const seed = manualPos || serverSeed(entry) || previousPos || spiralPoint(index, rand)
    const pinned = Boolean(pins[key])
    nodes.push({
      key,
      entry,
      x: seed.x,
      y: seed.y,
      w: size.w,
      h: size.h,
      tilt: entryTilt(entry),
      fixed: Boolean(manualPos) || pinned,
      pinned,
      manual: Boolean(manualPos)
    })
  })

  placeNodes(nodes, hero, gap)

  const positions = {}
  for (const node of nodes) {
    positions[node.key] = {
      x: node.x,
      y: node.y,
      w: node.w,
      h: node.h,
      tilt: node.tilt
    }
  }
  return {
    positions,
    hero: { x: 0, y: 0, w: hero.w, h: hero.h },
    converged: true
  }
}
