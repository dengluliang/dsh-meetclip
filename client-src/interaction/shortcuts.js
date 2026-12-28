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
  // Floating layers own Escape first. Radix and Floating UI close the top
  // layer from their document listener; a business shortcut (inline capture,
  // card drag, ...) running in the same keydown must not also close.
  // Escape is special: a menu that is only playing its exit animation may
  // still preventDefault on the way out; the open-layer guard below decides.
  if (event.defaultPrevented && event.key !== 'Escape') return
  if (event.key === 'Escape' && hasOpenFloatingLayer(event.target)) return
  const ordered = [...entries.values()].sort((a, b) => b.order - a.order)
  for (const entry of ordered) {
    if (entry.handler(event) === true) return
  }
}

function hasOpenFloatingLayer(target) {
  const doc = target?.ownerDocument || (typeof document !== 'undefined' ? document : null)
  if (!doc?.querySelector) return false
  return Boolean(doc.querySelector(
    '.mc-ui-dialog[data-state="open"], .mc-ui-menu[data-state="open"], .mc-ui-popover[data-state="open"]'
  ))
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
