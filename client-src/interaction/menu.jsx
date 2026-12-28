// Menu primitives: Radix owns keyboard navigation, focus and outside
// dismissal. Kept in a separate module so non-menu screens do not pull in the
// floating dialog/popover stack (and vice versa).
import React from 'react'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import * as ContextMenu from '@radix-ui/react-context-menu'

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

export function Menu({ trigger, items, align = 'start', label, className = '', defaultOpen = false }) {
  const triggerRef = React.useRef(null)

  return (
    <DropdownMenu.Root modal={false} defaultOpen={defaultOpen}>
      <DropdownMenu.Trigger ref={triggerRef} asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={`mc-ui-menu ${className}`}
          align={align}
          sideOffset={8}
          collisionPadding={12}
          aria-label={label}
          onCloseAutoFocus={(event) => {
            // Radix restores focus asynchronously after close. Left alone, that
            // retake can pull focus out of a dialog opened by a menu action.
            // Restore to the trigger now, only when no dialog is taking over.
            event.preventDefault()
            const target = triggerRef.current
            setTimeout(() => {
              if (!target || !target.isConnected) return
              if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
              const active = document.activeElement
              if (!active || active === document.body) target.focus?.()
            }, 0)
          }}
        >
          {renderItems(DropdownMenu, items)}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

export function ContextMenuArea({ children, items, className = '' }) {
  return (
    <ContextMenu.Root modal={false}>
      <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className={`mc-ui-menu ${className}`} collisionPadding={12}>
          {renderItems(ContextMenu, items)}
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

// Imperative context menu for existing "openMenu(event, items)" call sites.
// Radix still owns focus, keyboard and outside-dismiss; a 1px trigger is
// positioned at the pointer coordinates so the menu opens where it was asked.
export function useContextMenu() {
  const [menu, setMenu] = React.useState(null)
  const open = React.useCallback((event, items) => {
    if (!event || !Array.isArray(items) || items.length === 0) return
    event.preventDefault()
    event.stopPropagation()
    setMenu({ x: event.clientX, y: event.clientY, items })
  }, [])
  const close = React.useCallback(() => setMenu(null), [])
  return { menu, open, close }
}

export function ContextMenuOverlay({ menu, onClose }) {
  const triggerRef = React.useRef(null)
  // Radix's context menu records the anchor point in its Trigger's own
  // contextmenu handler. Opening it through a controlled `open` prop before
  // that interaction leaves the position indeterminate (top-left of the
  // viewport, often under the top bar), so fire the event at the original
  // pointer coordinates first and let Radix open + anchor itself.
  React.useLayoutEffect(() => {
    if (!menu || !triggerRef.current) return
    triggerRef.current.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2,
      clientX: menu.x, clientY: menu.y
    }))
  }, [menu])
  if (!menu) return null
  const items = normalizeLegacyItems(menu.items)
  return (
    <ContextMenu.Root
      modal={false}
      onOpenChange={(next) => { if (!next) onClose?.() }}
    >
      <ContextMenu.Trigger asChild>
        <span
          ref={triggerRef}
          aria-hidden="true"
          style={{
            position: 'fixed', left: menu.x, top: menu.y, width: 1, height: 1,
            pointerEvents: 'none'
          }}
        />
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content
          className="mc-ui-menu"
          collisionPadding={12}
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
