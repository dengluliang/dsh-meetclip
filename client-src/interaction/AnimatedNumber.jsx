// Business views use this wrapper instead of importing @number-flow/react
// directly, so the primitive library stays inside the interaction layer.
import NumberFlow from '@number-flow/react'
import { useReducedMotion } from './motion.js'

export function AnimatedNumber({ value, format, className = '' }) {
  const reduced = useReducedMotion()
  return (
    <NumberFlow
      className={className}
      value={value}
      animated={!reduced}
      locales="zh-CN"
      format={format}
    />
  )
}
