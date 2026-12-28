import React from 'react'

// Keeps a conditionally rendered dialog/overlay child mounted for its exit
// window. Business screens still write `open ? <Dialog open> : null`; while
// the parent has already dropped its state, this caches the last non-null
// element so the dialog can render its closed state and finish its animation.
export const PresenceContext = React.createContext(false)

export function Presence({ open, children, duration = 170 }) {
  // `exited` is only flipped after a close has finished its exit window.
  // Opening never waits for an effect/state update: the children mount in the
  // same render and the flag is reset in that render for the next close.
  const [exited, setExited] = React.useState(!open)
  const lastChildRef = React.useRef(children)

  if (open && children != null) lastChildRef.current = children
  // Reset the close flag during the opening render (React restarts this
  // component's render before committing), so open never schedules a
  // post-paint effect update just to keep the component alive later.
  if (open && exited) setExited(false)

  React.useEffect(() => {
    if (open || exited) return undefined
    const timer = setTimeout(() => setExited(true), duration)
    return () => clearTimeout(timer)
  }, [open, exited, duration])

  if (open) {
    return (
      <PresenceContext.Provider value={false}>
        {children}
      </PresenceContext.Provider>
    )
  }
  if (exited) return null
  return (
    <PresenceContext.Provider value={true}>
      {lastChildRef.current}
    </PresenceContext.Provider>
  )
}
