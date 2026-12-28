// One window-level keyboard dispatcher for MeetClip business shortcuts.
// Components register handlers here instead of attaching their own window
// keydown listeners; higher order runs first and a handler can consume the
// event by returning true.
import React from 'react'

const entries = new Map()
let sequence = 0
let listening = false
let listeningWindow = null

function dispatch(event) {
  const ordered = [...entries.values()].sort((a, b) => b.order - a.order)
  for (const entry of ordered) {
    if (entry.handler(event) === true) return
  }
}

function syncListener() {
  const win = typeof window !== 'undefined' ? window : null
  if (!win?.addEventListener) return
  if (entries.size > 0 && !listening) {
    win.addEventListener('keydown', dispatch)
    listening = true
    listeningWindow = win
  } else if (entries.size === 0 && listening) {
    listeningWindow?.removeEventListener('keydown', dispatch)
    listening = false
    listeningWindow = null
  }
}

export function useShortcut(handler, { enabled = true, order = 0 } = {}) {
  const handlerRef = React.useRef(handler)
  handlerRef.current = handler
  const keyRef = React.useRef(null)
  if (!keyRef.current) keyRef.current = `shortcut-${++sequence}`

  React.useEffect(() => {
    if (!enabled) return undefined
    const key = keyRef.current
    entries.set(key, { order, handler: (event) => handlerRef.current?.(event) })
    syncListener()
    return () => {
      entries.delete(key)
      syncListener()
    }
  }, [enabled, order])
}
