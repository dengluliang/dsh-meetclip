import React from 'react'
import { MOTION, prefersReducedMotion } from './motion.js'

/**
 * FLIP for DOM lists whose order/filter changes without a transition library.
 * Every animated child carries data-flip-id. Remaining items slide from their
 * previous box to the new one; items that appear after the first measurement
 * fade in. Elements removed by React still unmount immediately.
 *
 * Important: this never blocks pointer input (unlike document View
 * Transitions, which make the page inert for the duration of the snapshot).
 */
export function useFlip(containerRef, signature) {
  const previousRef = React.useRef(null)

  React.useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) {
      previousRef.current = null
      return
    }
    const reduced = prefersReducedMotion()
    const previous = previousRef.current
    const next = new Map()
    const nodes = container.querySelectorAll('[data-flip-id]')
    for (const node of nodes) {
      const id = node.getAttribute('data-flip-id')
      if (!id) continue
      // Rows that are only waiting for their exit animation stay out of the
      // layout bookkeeping: they are absolutely positioned ghosts and must
      // neither slide nor trigger a second entrance when they come back.
      if (node.getAttribute('data-mc-leaving') === 'true') continue
      const rect = node.getBoundingClientRect()
      next.set(id, rect)
      if (reduced || typeof node.animate !== 'function') continue
      const old = previous?.get(id)
      try {
        if (old) {
          const dx = old.left - rect.left
          const dy = old.top - rect.top
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
            node.animate([
              { transform: `translate(${dx}px, ${dy}px)` },
              { transform: 'translate(0, 0)' }
            ], { duration: 280, easing: 'cubic-bezier(.22,.82,.24,1)' })
          }
        } else if (previous) {
          node.animate([
            { opacity: 0, transform: 'translateY(6px)' },
            { opacity: 1, transform: 'translateY(0)' }
          ], { duration: 200, easing: 'cubic-bezier(.22,.82,.24,1)' })
        }
      } catch {}
    }
    previousRef.current = next
  }, [signature, containerRef])
}

// How long a removed row stays mounted as an absolutely-positioned ghost.
// The CSS exit animation runs for --mc-dur-fast (140ms); the extra 20ms keeps
// the node around until the animation has actually finished.
export const LIST_EXIT_MS = Math.round(MOTION.fast * 1000) + 20
const EXIT_VIEWPORT_PAD = 80

function viewTransitionActive() {
  try {
    return typeof document !== 'undefined'
      && typeof document.documentElement?.matches === 'function'
      && document.documentElement.matches(':active-view-transition')
  } catch {
    return false
  }
}

function insideBand(rect, band) {
  if (!band) return true
  return rect.left < band.right && rect.left + rect.width > band.left
    && rect.top < band.bottom && rect.top + rect.height > band.top
}

// Visible band expressed in the same (scroll-content) coordinates as the
// measured rows. A non-scrolling container (the feed wall) asks its nearest
// scrolling ancestor, and falls back to the window for the scatter-free shell.
function measureBand(container, box) {
  const pad = EXIT_VIEWPORT_PAD
  const scrolls = (node) => node && node.scrollHeight > node.clientHeight + 4
    && /(auto|scroll|overlay)/.test(String(
      typeof window !== 'undefined' && window.getComputedStyle
        ? window.getComputedStyle(node).overflowY
        : node.style?.overflowY || ''
    ))
  let scroller = scrolls(container) ? container : null
  let parent = scroller ? null : container.parentElement
  while (!scroller && parent) {
    if (scrolls(parent)) { scroller = parent; break }
    parent = parent.parentElement
  }
  if (scroller) {
    const scrollerBox = scroller === container ? box : scroller.getBoundingClientRect()
    return {
      top: scrollerBox.top - box.top + container.scrollTop - pad,
      bottom: scrollerBox.bottom - box.top + container.scrollTop + pad,
      left: scrollerBox.left - box.left + container.scrollLeft - pad,
      right: scrollerBox.right - box.left + container.scrollLeft + pad
    }
  }
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : box.width
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : box.height
  return {
    top: -box.top + container.scrollTop - pad,
    bottom: viewportHeight - box.top + container.scrollTop + pad,
    left: -box.left + container.scrollLeft - pad,
    right: viewportWidth - box.left + container.scrollLeft + pad
  }
}

/**
 * Keep removed rows mounted just long enough for an exit transition, without
 * touching the remaining rows' layout or blocking pointer/keyboard input.
 *
 * Callers render `rows` instead of their source items. Current rows are
 * returned unchanged; exiting rows are appended with `leaving: true` and an
 * inline `style` that pins them over their last measured box (their container
 * must be positioned). The hook marks exiting nodes inert, clears timers on
 * return/unmount, skips the exit when the user asked for reduced motion, and
 * yields to a running document View Transition so the two never stack.
 *
 * The lookup uses `[data-exit-id]` on the row root; rows currently leaving
 * carry `data-mc-leaving="true"`.
 */
export function useExitRows(containerRef, items, getId, options = {}) {
  const duration = Number(options.duration) > 0 ? Number(options.duration) : LIST_EXIT_MS
  const max = Math.max(1, Number(options.max) || 48)
  const [held, setHeld] = React.useState([])
  const heldRef = React.useRef(held)
  heldRef.current = held
  const previousRef = React.useRef([])
  const rectsRef = React.useRef(new Map())
  const bandRef = React.useRef(null)
  const timersRef = React.useRef(new Map())
  const lastSignatureRef = React.useRef('')
  const lastContainerRef = React.useRef(null)

  const rows = []
  const currentKeys = new Set()
  for (const item of Array.isArray(items) ? items : []) {
    if (item == null) continue
    const key = typeof getId === 'function' ? String(getId(item) ?? '') : ''
    if (!key || currentKeys.has(key)) continue
    currentKeys.add(key)
    rows.push({ key, item, leaving: false })
  }
  const signature = rows.map((row) => row.key).join('\u0001')
  const reduced = typeof window !== 'undefined' && prefersReducedMotion()
  const transitioning = viewTransitionActive()
  const returning = new Set()
  for (const row of held) {
    if (row && currentKeys.has(row.key)) returning.add(row.key)
  }
  const leaving = []
  if (!reduced && !transitioning) {
    for (const row of held) {
      if (!row || currentKeys.has(row.key)) continue
      if (leaving.length >= max) break
      leaving.push({ key: row.key, item: row.item, rect: row.rect })
    }
    for (const row of previousRef.current) {
      if (!row || currentKeys.has(row.key)) continue
      if (leaving.some((entry) => entry.key === row.key)) continue
      if (leaving.length >= max) break
      const rect = rectsRef.current.get(row.key)
      if (!rect || rect.width <= 0 || rect.height <= 0) continue
      if (!insideBand(rect, bandRef.current)) continue
      leaving.push({ key: row.key, item: row.item, rect })
    }
  }
  const output = rows.slice()
  for (const row of leaving) {
    output.push({
      key: row.key,
      item: row.item,
      leaving: true,
      style: {
        position: 'absolute',
        left: `${row.rect.left}px`,
        top: `${row.rect.top}px`,
        width: `${row.rect.width}px`,
        height: `${row.rect.height}px`,
        margin: 0,
        zIndex: 2,
        pointerEvents: 'none'
      }
    })
  }

  // Runs after every commit (measurement only when the row set or container
  // actually changed) so a wall that unmounts on a filter change cannot leave
  // stale ghosts or timers behind.
  React.useLayoutEffect(() => {
    const container = containerRef?.current || null
    const clearTimers = () => {
      for (const timer of timersRef.current.values()) clearTimeout(timer)
      timersRef.current.clear()
    }
    if (!container) {
      clearTimers()
      previousRef.current = []
      rectsRef.current = new Map()
      bandRef.current = null
      lastSignatureRef.current = ''
      lastContainerRef.current = null
      if (heldRef.current.length) setHeld([])
      return
    }
    const containerChanged = lastContainerRef.current !== container
    const signatureChanged = lastSignatureRef.current !== signature
    if (!containerChanged && !signatureChanged) {
      previousRef.current = rows
      return
    }
    if (containerChanged) {
      clearTimers()
      if (heldRef.current.length) setHeld([])
      lastContainerRef.current = container
    }
    const box = container.getBoundingClientRect()
    const measured = new Map()
    for (const node of container.querySelectorAll('[data-exit-id]')) {
      const key = node.getAttribute('data-exit-id')
      if (!key) continue
      const isLeaving = node.getAttribute('data-mc-leaving') === 'true'
      node.inert = isLeaving
      if (isLeaving) continue
      const rect = node.getBoundingClientRect()
      measured.set(key, {
        left: rect.left - box.left + container.scrollLeft,
        top: rect.top - box.top + container.scrollTop,
        width: rect.width,
        height: rect.height
      })
    }
    rectsRef.current = measured
    bandRef.current = measureBand(container, box)
    lastSignatureRef.current = signature
    previousRef.current = rows

    // A row that returns before its exit finished (failed delete rollback,
    // filter toggled back) reuses the ghost's DOM node; replay a short
    // entrance so it does not snap back at full opacity.
    if (returning.size && !reduced) {
      for (const node of container.querySelectorAll('[data-exit-id]:not([data-mc-leaving="true"])')) {
        const key = node.getAttribute('data-exit-id')
        if (!key || !returning.has(key) || typeof node.animate !== 'function') continue
        try {
          node.animate([
            { opacity: 0, transform: 'translateY(-4px) scale(.985)' },
            { opacity: 1, transform: 'translateY(0) scale(1)' }
          ], { duration: Math.round(MOTION.fast * 1000), easing: 'cubic-bezier(.22,.82,.24,1)' })
        } catch {}
      }
    }

    const nextHeld = containerChanged
      ? []
      : leaving.map((row) => ({ key: row.key, item: row.item, rect: row.rect }))
    const wanted = new Set(nextHeld.map((row) => row.key))
    for (const [key, timer] of timersRef.current) {
      if (wanted.has(key)) continue
      clearTimeout(timer)
      timersRef.current.delete(key)
    }
    for (const row of nextHeld) {
      if (timersRef.current.has(row.key)) continue
      const timer = setTimeout(() => {
        timersRef.current.delete(row.key)
        setHeld((current) => current.filter((entry) => entry.key !== row.key))
      }, duration)
      timersRef.current.set(row.key, timer)
    }
    const before = heldRef.current.map((row) => row.key).join('\u0001')
    const after = nextHeld.map((row) => row.key).join('\u0001')
    if (before !== after) setHeld(nextHeld)
  })

  React.useEffect(() => () => {
    for (const timer of timersRef.current.values()) clearTimeout(timer)
    timersRef.current.clear()
  }, [])

  return { rows: output, leavingCount: leaving.length }
}

/**
 * Make the root of a component that is being kept mounted only for its exit
 * animation non-interactive: pointer events are handled by CSS, while inert
 * also stops keyboard activation and moves focus out of a disappearing bar.
 */
export function useInertWhileExiting(ref, exiting) {
  React.useEffect(() => {
    const node = ref?.current
    if (!node) return
    node.inert = Boolean(exiting)
    if (!exiting) return
    const active = typeof document !== 'undefined' ? document.activeElement : null
    if (active && node.contains?.(active) && typeof active.blur === 'function') {
      try { active.blur() } catch {}
    }
  }, [ref, exiting])
}
