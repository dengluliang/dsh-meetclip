// Dialog primitives: focus trap, Esc/outside dismissal, scroll lock and the
// single floating-layer contract. Kept apart from Popover/Tooltip so every
// screen and the lazy settings chunk only pay for what they render.
import React from 'react'
import { createPortal } from 'react-dom'
import {
  FloatingFocusManager, FloatingOverlay, useDismiss, useFloating, useInteractions, useRole
} from '@floating-ui/react'
import { useReducedMotion } from './motion.js'
import { PresenceContext } from './presence.jsx'
import { resolveRestore } from './focus-restore.js'

/* ------------------------------------------------------------------ */
/* Dialog — one floating-layer implementation for every MeetClip modal */
/* ------------------------------------------------------------------ */

export function Dialog({
  open, onOpenChange, label, children, className = '', overlayClassName = '',
  initialFocus, closeOnOutside = true, dismissOnEscape = true, labelledBy, describedBy,
  contentProps = {}
}) {
  const presenceExiting = React.useContext(PresenceContext)
  const isOpen = Boolean(open) && !presenceExiting
  const reduced = useReducedMotion()
  const exitDuration = reduced ? 0 : 160
  const [mounted, setMounted] = React.useState(isOpen)
  // Start as closed so a Dialog that is conditionally mounted with open=true
  // still captures the trigger before FloatingFocusManager moves focus in.
  const previousOpenRef = React.useRef(false)
  const previousFocusRef = React.useRef(null)
  const previousFallbackFocusRef = React.useRef(null)
  const dialogRef = React.useRef(null)
  const openRef = React.useRef(isOpen)
  openRef.current = isOpen

  // Capture the opener before FloatingFocusManager moves focus into the dialog.
  // The dialog content mounts on the render after `open` turns true.
  // Capture before child autoFocus runs in the layout phase; otherwise a
  // dialog whose first control uses autoFocus records an element inside the
  // dialog as its opener and focus cannot return to the real trigger.
  React.useInsertionEffect(() => {
    if (isOpen && !previousOpenRef.current) {
      const active = document.activeElement
      previousFocusRef.current = active && active !== document.body ? active : null
      let fallback = null
      if (active && active !== document.body) {
        const menuHost = active.closest?.('[data-mc-menu-trigger]')
        if (menuHost) {
          fallback = document.querySelector(`[data-mc-menu-trigger="${menuHost.getAttribute('data-mc-menu-trigger')}"]`)
        }
        const restoreHost = active.closest?.('[data-mc-restore-id]')
        if (restoreHost) fallback = resolveRestore(restoreHost.getAttribute('data-mc-restore-id')) || fallback
      }
      previousFallbackFocusRef.current = fallback
    }
    previousOpenRef.current = isOpen
  }, [isOpen])

  const restoreOpener = () => {
    const primary = previousFocusRef.current
    const fallback = previousFallbackFocusRef.current
    const target = primary?.isConnected ? primary : (fallback?.isConnected ? fallback : null)
    if (!target) return false
    if (!document.activeElement || document.activeElement === document.body) {
      target.focus?.()
      return true
    }
    return false
  }

  React.useEffect(() => {
    if (isOpen) return undefined
    if (!previousFocusRef.current && !previousFallbackFocusRef.current) return undefined
    const timers = [0, 40, 90, 160].map((delay) => setTimeout(restoreOpener, delay))
    return () => timers.forEach((timer) => clearTimeout(timer))
  }, [isOpen])

  // An exit animation keeps the old dialog focused for its duration. Once the
  // content actually unmounts, focus falls to body; restore the opener then.
  React.useEffect(() => {
    if (isOpen || mounted) return
    restoreOpener()
  }, [isOpen, mounted])

  // Conditional mounts (the business screens render <Dialog open> only while
  // visible) never observe open flipping to false. Restore focus on unmount
  // instead; persistent dialogs have already restored via the effect above.
  React.useEffect(() => () => {
    if (!openRef.current) return undefined
    const timer = setTimeout(() => {
      const primary = previousFocusRef.current
      const fallback = previousFallbackFocusRef.current
      const target = primary?.isConnected ? primary : (fallback?.isConnected ? fallback : null)
      if (target && (!document.activeElement || document.activeElement === document.body)) target.focus?.()
    }, 0)
    return () => clearTimeout(timer)
  }, [])

  React.useEffect(() => {
    if (isOpen) {
      setMounted(true)
      return undefined
    }
    if (!mounted) return undefined
    const timer = setTimeout(() => setMounted(false), exitDuration)
    return () => clearTimeout(timer)
  }, [isOpen, mounted, exitDuration])

  // `inert` on the closing overlay removes every control inside from the tab
  // order and pointer hit-testing. Blur explicitly as a fallback so focus can
  // never remain inside a closing layer.
  React.useEffect(() => {
    if (isOpen) return
    const root = dialogRef.current
    const active = document.activeElement
    if (root && active && root.contains(active)) active.blur?.()
  }, [isOpen])

  const { refs, context } = useFloating({ open: isOpen, onOpenChange })
  const dismiss = useDismiss(context, { outsidePress: false, escapeKey: dismissOnEscape })
  const role = useRole(context, { role: 'dialog' })
  const { getFloatingProps } = useInteractions([dismiss, role])
  const setDialogNode = React.useCallback((node) => {
    dialogRef.current = node
    refs.setFloating(node)
  }, [refs])

  // FloatingFocusManager normally handles this. Keep a late fallback so a modal
  // opened from a closing Radix menu still lands its focus inside the new layer.
  React.useEffect(() => {
    if (!isOpen || !mounted) return undefined
    const focusInside = () => {
      const root = dialogRef.current
      if (!root || root.contains(document.activeElement)) return
      let target = null
      if (initialFocus && typeof initialFocus === 'object' && initialFocus.current) target = initialFocus.current
      if (!target || !root.contains(target)) {
        target = root.querySelector('input:not([disabled]), button:not([disabled]), [href], select, textarea, [tabindex]:not([tabindex="-1"])')
      }
      if (target && typeof target.focus === 'function') target.focus()
    }
    const timers = [60, 220].map((delay) => setTimeout(focusInside, delay))
    return () => timers.forEach((timer) => clearTimeout(timer))
  }, [isOpen, mounted, initialFocus])

  if (!mounted) return null

  // contentProps may add its own key handlers (for example the new-capture
  // Enter submit). Merge them with Floating UI's dismiss handler instead of
  // letting contentProps replace it, otherwise Escape stops being stopped at
  // the dialog and can reach window-level shortcuts underneath.
  const floatingProps = getFloatingProps()
  const mergedContentProps = { ...contentProps }
  for (const key of Object.keys(contentProps)) {
    if (!key.startsWith('on') || typeof contentProps[key] !== 'function' || typeof floatingProps[key] !== 'function') continue
    const floating = floatingProps[key]
    const own = contentProps[key]
    mergedContentProps[key] = (event) => {
      floating(event)
      if (!event?.defaultPrevented) own(event)
    }
  }

  return createPortal(
    <FloatingOverlay
      lockScroll
      inert={!isOpen}
      className={`mc-ui-overlay ${overlayClassName}`}
      data-state={isOpen ? 'open' : 'closed'}
      onMouseDown={(event) => {
        if (isOpen && closeOnOutside && event.target === event.currentTarget) onOpenChange(false)
      }}
    >
      <FloatingFocusManager context={context} modal initialFocus={initialFocus}>
        <div
          ref={setDialogNode}
          className={`mc-ui-dialog ${className}`}
          data-state={isOpen ? 'open' : 'closed'}
          aria-modal="true"
          aria-label={label}
          aria-labelledby={labelledBy}
          aria-describedby={describedBy}
          {...floatingProps}
          {...mergedContentProps}
        >
          {children}
        </div>
      </FloatingFocusManager>
    </FloatingOverlay>,
    document.body
  )
}

export function ConfirmDialog({
  open, onOpenChange, title, description, confirmLabel = '确认', cancelLabel = '取消', danger = false, onConfirm
}) {
  const cancelRef = React.useRef(null)
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      label={title}
      className="mc-ui-dialog--confirm"
      closeOnOutside={false}
      initialFocus={cancelRef}
    >
      <div className="mc-ui-confirm-body">
        <div className="mc-ui-confirm-icon" data-danger={danger}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 9v4" /><path d="M12 17h.01" /><path d="M10.3 3.6 2.4 17.2A2 2 0 0 0 4.1 20h15.8a2 2 0 0 0 1.7-2.8L13.7 3.6a2 2 0 0 0-3.4 0Z" />
          </svg>
        </div>
        <div>
          <h2 className="mc-ui-confirm-title">{title}</h2>
          <p className="mc-ui-confirm-desc">{description}</p>
        </div>
      </div>
      <div className="mc-ui-dialog-actions">
        <button ref={cancelRef} type="button" className="mc-ui-button" onClick={() => onOpenChange(false)}>{cancelLabel}</button>
        <button
          type="button"
          className="mc-ui-button"
          data-variant={danger ? 'danger' : 'primary'}
          onClick={() => { onConfirm?.(); onOpenChange(false) }}
        >
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  )
}
