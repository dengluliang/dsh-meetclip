import React from 'react'
import { prefersReducedMotion } from './motion.js'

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
