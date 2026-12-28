import React from 'react'
import { createPortal } from 'react-dom'
import {
  autoUpdate, flip, FloatingFocusManager, FloatingOverlay, offset, shift, useClick, useDismiss,
  useFloating, useInteractions, useRole
} from '@floating-ui/react'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { notify } from './runtime.js'
import { MOTION } from './motion.js'

function useReducedMotionPreference() {
  const read = () => {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
  }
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

/* ------------------------------------------------------------------ */
/* Dialog — one floating-layer implementation for every MeetClip modal */
/* ------------------------------------------------------------------ */

export function Dialog({
  open, onOpenChange, label, children, className = '', overlayClassName = '',
  initialFocus, closeOnOutside = true, labelledBy, describedBy
}) {
  const reduced = useReducedMotionPreference()
  const exitDuration = reduced ? 0 : 160
  const [mounted, setMounted] = React.useState(open)
  const previousOpenRef = React.useRef(open)
  const previousFocusRef = React.useRef(null)
  const dialogRef = React.useRef(null)

  // Capture the opener before FloatingFocusManager moves focus into the dialog.
  // The dialog content mounts on the render after `open` turns true.
  React.useLayoutEffect(() => {
    if (open && !previousOpenRef.current) {
      const active = document.activeElement
      previousFocusRef.current = active && active !== document.body ? active : null
    }
    previousOpenRef.current = open
  }, [open])

  React.useEffect(() => {
    if (open) return undefined
    const target = previousFocusRef.current
    if (!target) return undefined
    const restore = () => {
      if (target.isConnected && (!document.activeElement || document.activeElement === document.body)) {
        target.focus?.()
      }
    }
    const timers = [0, 40, 90].map((delay) => setTimeout(restore, delay))
    return () => timers.forEach((timer) => clearTimeout(timer))
  }, [open])

  // An exit animation keeps the old dialog focused for its duration. Once the
  // content actually unmounts, focus falls to body; restore the opener then.
  React.useEffect(() => {
    if (open || mounted) return
    const target = previousFocusRef.current
    if (target?.isConnected && (!document.activeElement || document.activeElement === document.body)) {
      target.focus?.()
    }
  }, [open, mounted])

  React.useEffect(() => {
    if (open) {
      setMounted(true)
      return undefined
    }
    if (!mounted) return undefined
    const timer = setTimeout(() => setMounted(false), exitDuration)
    return () => clearTimeout(timer)
  }, [open, mounted, exitDuration])

  const { refs, context } = useFloating({ open, onOpenChange })
  const dismiss = useDismiss(context, { outsidePress: false })
  const role = useRole(context, { role: 'dialog' })
  const { getFloatingProps } = useInteractions([dismiss, role])
  const setDialogNode = React.useCallback((node) => {
    dialogRef.current = node
    refs.setFloating(node)
  }, [refs])

  // FloatingFocusManager normally handles this. Keep a late fallback so a modal
  // opened from a closing Radix menu still lands its focus inside the new layer.
  React.useEffect(() => {
    if (!open || !mounted) return undefined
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
  }, [open, mounted, initialFocus])

  if (!mounted) return null

  return createPortal(
    <FloatingOverlay
      lockScroll
      className={`mc-ui-overlay ${overlayClassName}`}
      data-state={open ? 'open' : 'closed'}
      onMouseDown={(event) => {
        if (open && closeOnOutside && event.target === event.currentTarget) onOpenChange(false)
      }}
    >
      <FloatingFocusManager context={context} modal initialFocus={initialFocus}>
        <div
          ref={setDialogNode}
          className={`mc-ui-dialog ${className}`}
          data-state={open ? 'open' : 'closed'}
          aria-modal="true"
          aria-label={label}
          aria-labelledby={labelledBy}
          aria-describedby={describedBy}
          {...getFloatingProps()}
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

/* --------------------------- */
/* Popover — anchored surfaces */
/* --------------------------- */

export function Popover({
  open, onOpenChange, placement = 'bottom-end', renderTrigger, label, children, className = ''
}) {
  const {
    refs, floatingStyles, context, placement: actualPlacement, isPositioned
  } = useFloating({
    open,
    onOpenChange,
    placement,
    strategy: 'fixed',
    middleware: [
      offset(8),
      flip({ padding: 12, fallbackPlacements: ['bottom-start', 'top-end', 'top-start'] }),
      shift({ padding: 12 })
    ],
    whileElementsMounted: autoUpdate
  })
  const click = useClick(context)
  const dismiss = useDismiss(context)
  const role = useRole(context, { role: 'dialog' })
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss, role])

  return (
    <>
      {renderTrigger({ ref: refs.setReference, ...getReferenceProps() })}
      {open ? createPortal(
        <FloatingFocusManager context={context} modal={false} initialFocus={-1} returnFocus>
          <div
            ref={refs.setFloating}
            className={`mc-ui-popover ${className}`}
            aria-label={label}
            data-placement={actualPlacement}
            style={{ ...floatingStyles, visibility: isPositioned ? 'visible' : 'hidden' }}
            {...getFloatingProps()}
          >
            {children}
          </div>
        </FloatingFocusManager>,
        document.body
      ) : null}
    </>
  )
}

/* --------------------------------------------------------- */
/* Menu / context menu — shared item schema on Radix          */
/* --------------------------------------------------------- */

export function Tooltip({ content, children, side = 'top' }) {
  // A local provider keeps Tooltip self-contained: business views never need
  // to remember a second global provider, and settings/main chunks can each
  // use the primitive without sharing React context.
  return (
    <TooltipPrimitive.Provider delayDuration={360} skipDelayDuration={120}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content className="mc-ui-tooltip" side={side} sideOffset={7} collisionPadding={10}>
            {content}
            <TooltipPrimitive.Arrow className="mc-ui-tooltip-arrow" />
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  )
}


export { notify, MOTION }

export { Menu, ContextMenuArea, useContextMenu, ContextMenuOverlay } from './menu.jsx'
