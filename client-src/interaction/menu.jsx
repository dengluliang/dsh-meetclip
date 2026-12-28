// Menu primitives: Radix owns keyboard navigation, focus and outside
// dismissal. Kept in a separate module so non-menu screens do not pull in the
// floating dialog/popover stack (and vice versa).
import React from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import * as ContextMenu from '@radix-ui/react-context-menu'
import { registerRestore, releaseRestore } from './focus-restore.js'

function LayerIcon({ name, size = 14 }) {
  const common = {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true
  }
  if (name === 'chevron-right') return <svg {...common}><path d="m9 6 6 6-6 6" /></svg>
  if (name === 'check') return <svg {...common}><path d="m20 6-11 11-5-5" /></svg>
  if (name === 'grip') return (
    <svg {...common}>
      <circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" />
      <circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" />
      <circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" />
    </svg>
  )
  return null
}

function renderItems(Radix, items, level = 0) {
  return (items || []).map((item, index) => {
    const key = item.id || `${level}-${index}-${item.label || item.type}`
    if (item.type === 'separator') return <Radix.Separator key={key} className="mc-ui-menu-separator" />
    if (item.type === 'label') return <Radix.Label key={key} className="mc-ui-menu-label">{item.label}</Radix.Label>
    if (item.type === 'submenu') {
      return (
        <Radix.Sub key={key}>
          <Radix.SubTrigger className="mc-ui-menu-item mc-ui-menu-subtrigger" disabled={item.disabled}>
            <span className="mc-ui-menu-icon">{item.icon || null}</span>
            <span className="mc-ui-menu-text">{item.label}</span>
            {item.hint ? <span className="mc-ui-menu-hint">{item.hint}</span> : null}
            <LayerIcon name="chevron-right" size={13} />
          </Radix.SubTrigger>
          <Radix.Portal>
            <Radix.SubContent className="mc-ui-menu mc-ui-menu--sub" sideOffset={8} alignOffset={-4} collisionPadding={12}>
              {renderItems(Radix, item.items, level + 1)}
            </Radix.SubContent>
          </Radix.Portal>
        </Radix.Sub>
      )
    }
    const Comp = item.checked !== undefined ? Radix.CheckboxItem : Radix.Item
    const checkedProps = item.checked !== undefined ? { checked: Boolean(item.checked) } : {}
    return (
      <Comp
        key={key}
        {...checkedProps}
        className={`mc-ui-menu-item${item.danger ? ' is-danger' : ''}${item.description ? ' has-description' : ''}`}
        disabled={item.disabled}
        onSelect={() => { if (!item.disabled) item.onSelect?.() }}
      >
        <span className="mc-ui-menu-icon">
          {item.checked !== undefined ? (item.checked ? <LayerIcon name="check" size={14} /> : null) : (item.icon || null)}
        </span>
        <span className="mc-ui-menu-text">
          {item.label}
          {item.description ? <span className="mc-ui-menu-description">{item.description}</span> : null}
        </span>
        {item.shortcut || item.hint ? <span className="mc-ui-menu-hint">{item.shortcut || item.hint}</span> : null}
      </Comp>
    )
  })
}

let menuSequence = 0

export function Menu({ trigger, items, align = 'start', label, className = '', defaultOpen = false }) {
  const triggerRef = React.useRef(null)
  const triggerIdRef = React.useRef(null)
  const [open, setOpen] = React.useState(Boolean(defaultOpen))
  const [portalMounted, setPortalMounted] = React.useState(Boolean(defaultOpen))
  if (!triggerIdRef.current) triggerIdRef.current = `mc-menu-trigger-${++menuSequence}`
  const triggerWithId = React.isValidElement(trigger)
    ? React.cloneElement(trigger, { 'data-mc-menu-trigger': triggerIdRef.current })
    : trigger

  React.useEffect(() => {
    if (open) {
      setPortalMounted(true)
      return undefined
    }
    if (!portalMounted) return undefined
    const timer = setTimeout(() => setPortalMounted(false), 140)
    return () => clearTimeout(timer)
  }, [open, portalMounted])

  return (
    <DropdownMenu.Root
      modal={false}
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setPortalMounted(true)
        else if (document.activeElement?.closest?.('.mc-ui-menu')) document.activeElement.blur()
      }}
    >
      <DropdownMenu.Trigger ref={triggerRef} asChild>{triggerWithId}</DropdownMenu.Trigger>
      {portalMounted ? (
      <DropdownMenu.Portal forceMount={!open}>
        <DropdownMenu.Content
          forceMount={!open}
          inert={!open}
          className={`mc-ui-menu ${className}`}
          align={align}
          sideOffset={8}
          collisionPadding={12}
          aria-label={label}
          data-mc-menu-trigger={triggerIdRef.current}
          onCloseAutoFocus={(event) => {
            // Radix restores focus asynchronously after close. Left alone, that
            // retake can pull focus out of a dialog opened by a menu action.
            // Restore after the menu's exit animation unless a dialog is
            // taking over; dialogs then restore to the same trigger through
            // the data-mc-menu-trigger marker above.
            event.preventDefault()
            const target = triggerRef.current
            const restore = () => {
              if (!target || !target.isConnected) return
              if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
              const active = document.activeElement
              const inClosingMenu = active?.closest?.('.mc-ui-menu[data-state="closed"]')
              if (!active || active === document.body || inClosingMenu) target.focus?.()
            }
            const timers = [0, 80, 150].map((delay) => setTimeout(restore, delay))
            window.setTimeout(() => timers.forEach((timer) => clearTimeout(timer)), 200)
          }}
        >
          {renderItems(DropdownMenu, items)}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
      ) : null}
    </DropdownMenu.Root>
  )
}

export function ContextMenuArea({ children, items, className = '' }) {
  const [open, setOpen] = React.useState(false)
  const [portalMounted, setPortalMounted] = React.useState(false)
  React.useEffect(() => {
    if (open) {
      setPortalMounted(true)
      return undefined
    }
    if (!portalMounted) return undefined
    const timer = setTimeout(() => setPortalMounted(false), 140)
    return () => clearTimeout(timer)
  }, [open, portalMounted])
  return (
    <ContextMenu.Root
      modal={false}
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setPortalMounted(true)
        else if (document.activeElement?.closest?.('.mc-ui-menu')) document.activeElement.blur()
      }}
    >
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      {portalMounted ? (
      <ContextMenu.Portal forceMount={!open}>
        <ContextMenu.Content forceMount={!open} inert={!open} className={`mc-ui-menu ${className}`} collisionPadding={12}>
          {renderItems(ContextMenu, items)}
        </ContextMenu.Content>
      </ContextMenu.Portal>
      ) : null}
    </ContextMenu.Root>
  )
}

// Imperative context menu for existing "openMenu(event, items)" call sites.
// Radix still owns focus, keyboard and outside-dismiss; a 1px trigger is
// positioned at the pointer coordinates so the menu opens where it was asked.
let contextMenuSequence = 0
let contextKeyUsers = 0
let contextKeyHandler = null

function syncContextMenuKeyboard() {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => {}
  if (!contextKeyHandler) {
    contextKeyHandler = (event) => {
      if (event.defaultPrevented || event.isComposing) return
      const isMenuKey = event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')
      if (!isMenuKey) return
      const target = document.activeElement
      if (!target || target === document.body) return
      event.preventDefault()
      const rect = target.getBoundingClientRect?.()
      const x = rect ? rect.left + Math.max(8, Math.min(rect.width - 8, rect.width / 2)) : 0
      const y = rect ? rect.top + Math.max(8, Math.min(rect.height - 8, rect.height / 2)) : 0
      target.dispatchEvent(new MouseEvent('contextmenu', {
        bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y
      }))
    }
    window.addEventListener('keydown', contextKeyHandler)
  }
  contextKeyUsers += 1
  let released = false
  return () => {
    if (released) return
    released = true
    contextKeyUsers -= 1
    if (contextKeyUsers <= 0 && contextKeyHandler) {
      window.removeEventListener('keydown', contextKeyHandler)
      contextKeyHandler = null
      contextKeyUsers = 0
    }
  }
}

export function useContextMenu() {
  const [menu, setMenu] = React.useState(null)
  React.useEffect(() => syncContextMenuKeyboard(), [])
  const open = React.useCallback((event, items) => {
    if (!event || !Array.isArray(items) || items.length === 0) return
    event.preventDefault()
    event.stopPropagation()
    const anchor = event.currentTarget && event.currentTarget !== document
      ? event.currentTarget
      : (document.activeElement && document.activeElement !== document.body ? document.activeElement : null)
    setMenu({
      id: registerRestore(anchor),
      x: event.clientX,
      y: event.clientY,
      items,
      anchor
    })
  }, [])
  const close = React.useCallback(() => setMenu(null), [])
  return { menu, open, close }
}

export function ContextMenuOverlay({ menu, onClose }) {
  const triggerRef = React.useRef(null)
  const [closing, setClosing] = React.useState(null)
  const lastClosedRef = React.useRef(null)
  const restoreTimersRef = React.useRef([])
  // Radix's context menu records the anchor point in its Trigger's own
  // contextmenu handler. Opening it through a controlled `open` prop before
  // that interaction leaves the position indeterminate (top-left of the
  // viewport, often under the top bar), so fire the event at the original
  // pointer coordinates first and let Radix open + anchor itself.
  const displayed = menu || closing
  React.useLayoutEffect(() => {
    if (!displayed || !triggerRef.current) return
    triggerRef.current.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2,
      clientX: displayed.x, clientY: displayed.y
    }))
  }, [displayed])
  React.useEffect(() => () => {
    for (const timer of restoreTimersRef.current) clearTimeout(timer)
    restoreTimersRef.current = []
  }, [])
  // The closing menu is force-mounted for 180ms, so focus is still on a menu
  // item during the 0/80/150 retries and they all skip. Once the menu has
  // actually unmounted (focus falls to body), restore the anchor on the next
  // frame. Opening another layer first must keep focus there.
  React.useEffect(() => {
    if (displayed) return undefined
    const previous = lastClosedRef.current
    if (!previous) return undefined
    lastClosedRef.current = null
    const frame = requestAnimationFrame(() => {
      if (document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"]')) return
      const active = document.activeElement
      if (active && active !== document.body) return
      if (previous.anchor?.isConnected) previous.anchor.focus?.()
    })
    return () => cancelAnimationFrame(frame)
  }, [displayed])

  function requestClose() {
    if (!menu) return
    const previous = menu
    if (document.activeElement?.closest?.('.mc-ui-menu')) document.activeElement.blur()
    lastClosedRef.current = previous
    setClosing(previous)
    onClose?.()
    const restore = () => {
      if (document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"]')) return
      const active = document.activeElement
      if (active && active !== document.body) return
      if (previous.anchor?.isConnected) previous.anchor.focus?.()
    }
    for (const delay of [0, 80, 150]) restoreTimersRef.current.push(setTimeout(restore, delay))
    restoreTimersRef.current.push(setTimeout(() => {
      releaseRestore(previous.id)
      setClosing((current) => (current?.id === previous.id ? null : current))
    }, 180))
  }

  if (!displayed) return null
  const items = normalizeLegacyItems(displayed.items)
  return (
    <ContextMenu.Root
      modal={false}
      onOpenChange={(next) => { if (!next) requestClose() }}
    >
      <ContextMenu.Trigger asChild>
        <span
          ref={triggerRef}
          aria-hidden="true"
          style={{
            position: 'fixed', left: displayed.x, top: displayed.y, width: 1, height: 1,
            pointerEvents: 'none'
          }}
        />
      </ContextMenu.Trigger>
      <ContextMenu.Portal forceMount={!menu}>
        <ContextMenu.Content
          forceMount={!menu}
          inert={!menu}
          className="mc-ui-menu"
          collisionPadding={12}
          data-mc-restore-id={displayed.id}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          {renderItems(ContextMenu, items)}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

function normalizeLegacyItems(items) {
  return (items || []).map((item, index) => {
    if (item.separator) return { type: 'separator' }
    const id = item.id || `legacy-${index}-${item.label || ''}`
    if (Array.isArray(item.submenu)) {
      return {
        id, type: 'submenu', label: item.label, disabled: item.disabled,
        hint: item.hint, items: normalizeLegacyItems(item.submenu)
      }
    }
    return {
      id, type: 'item', label: item.label, disabled: item.disabled, danger: item.danger,
      hint: item.hint, shortcut: item.shortcut, checked: item.checked, onSelect: item.onSelect
    }
  })
}
