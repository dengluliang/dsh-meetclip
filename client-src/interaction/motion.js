import React from 'react'

// Single source of truth for interaction timing. Anything that moves should
// use one of these tokens (or the matching CSS custom properties) rather than
// inventing a new duration or curve.
export const MOTION = {
  instant: 0.001,
  fast: 0.14,
  base: 0.22,
  slow: 0.34,
  ease: [0.22, 0.82, 0.24, 1],
  easeIn: [0.4, 0, 1, 1],
  spring: { type: 'spring', stiffness: 380, damping: 32, mass: 0.8 },
  softSpring: { type: 'spring', stiffness: 220, damping: 26, mass: 0.9 },
  pressSpring: { type: 'spring', stiffness: 560, damping: 30, mass: 0.6 },
  fade: { duration: 0.22, ease: [0.22, 0.82, 0.24, 1] },
  view: { duration: 0.22, ease: [0.22, 0.82, 0.24, 1] }
}

// Shared reduced-motion preference for interaction primitives that need to
// disable springs/transitions at the JavaScript level.
export function prefersReducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

export function useReducedMotion() {
  const read = () => prefersReducedMotion()
  const [reduced, setReduced] = React.useState(read)
  React.useEffect(() => {
    let media
    try { media = window.matchMedia('(prefers-reduced-motion: reduce)') } catch { return undefined }
    const onChange = (event) => setReduced(event.matches)
    media.addEventListener?.('change', onChange)
    return () => media.removeEventListener?.('change', onChange)
  }, [])
  return reduced
}
