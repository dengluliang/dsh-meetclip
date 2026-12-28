import React from 'react'

// Keeps a conditionally rendered dialog/overlay child mounted for its exit
// window. Business screens still write `open ? <Dialog open> : null`; while
// the parent has already dropped its state, this caches the last non-null
// element so the dialog can render its closed state and finish its animation.
export const PresenceContext = React.createContext(false)

export function Presence({ open, children, duration = 170 }) {
  const [present, setPresent] = React.useState(Boolean(open))
  const lastChildRef = React.useRef(children)

  if (open && children != null) lastChildRef.current = children

  React.useEffect(() => {
    if (open) {
      setPresent(true)
      return undefined
    }
    if (!present) return undefined
    const timer = setTimeout(() => setPresent(false), duration)
    return () => clearTimeout(timer)
  }, [open, present, duration])

  if (!present) return null
  return (
    <PresenceContext.Provider value={!open}>
      {lastChildRef.current}
    </PresenceContext.Provider>
  )
}
