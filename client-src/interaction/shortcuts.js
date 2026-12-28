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
  const ordered = [...entries.values()].sort((a, b) => b.order - a.order)
  if (event.key === 'Escape' && (hasOpenFloatingLayer(event.target) || insideFloatingLayer(event.target))) {
    // A layer owns Escape, except for explicit drag-cancel handlers. A drag
    // inside a dialog (pack member sorting) must still cancel without closing
    // the dialog; only entries opting in receive this event.
    for (const entry of ordered) {
      if (entry.escapeThroughLayers && entry.handler(event) === true) return
    }
    return
  }
  for (const entry of ordered) {
    if (entry.handler(event) === true) return
  }
}

function insideFloatingLayer(target) {
  // React can flush a layer's close synchronously before this window listener
  // runs. The original event target may already be detached, but closest()
  // still walks its old tree, so an Escape that started inside a menu/dialog
  // must not fall through to a business shortcut underneath.
  return Boolean(target?.closest?.('.mc-ui-menu, .mc-ui-dialog, .mc-ui-popover'))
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

export function useShortcut(handler, { enabled = true, order = 0, escapeThroughLayers = false } = {}) {
  const handlerRef = React.useRef(handler)
  handlerRef.current = handler
  const keyRef = React.useRef(null)
  if (!keyRef.current) keyRef.current = `shortcut-${++sequence}`

  React.useEffect(() => {
    if (!enabled) return undefined
    const key = keyRef.current
    entries.set(key, { order, escapeThroughLayers, handler: (event) => handlerRef.current?.(event) })
    syncListener()
    return () => {
      entries.delete(key)
      syncListener()
    }
  }, [enabled, order, escapeThroughLayers])
}
