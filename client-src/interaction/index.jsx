import React from 'react'
import { createPortal } from 'react-dom'
import {
  autoUpdate, flip, FloatingFocusManager, offset, shift, useClick, useDismiss, useFloating, useInteractions, useRole
} from '@floating-ui/react'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { notify } from './runtime.js'
import { MOTION } from './motion.js'

/* --------------------------- */
/* Popover — anchored surfaces */
/* --------------------------- */

export function Popover({
  open, onOpenChange, placement = 'bottom-end', renderTrigger, label, children, className = ''
}) {
  // Portal stays mounted for the exit animation; `open` still drives
  // positioning and dismissal, so no stale listeners or focus traps remain.
  const [mounted, setMounted] = React.useState(Boolean(open))
  React.useEffect(() => {
    if (open) {
      setMounted(true)
      return undefined
    }
    if (!mounted) return undefined
    const timer = setTimeout(() => setMounted(false), 170)
    return () => clearTimeout(timer)
  }, [open, mounted])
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
  const floatingRef = React.useRef(null)
  const setFloating = React.useCallback((node) => {
    floatingRef.current = node
    refs.setFloating(node)
  }, [refs.setFloating])
  React.useEffect(() => {
    if (open) return
    const active = document.activeElement
    if (floatingRef.current && active && floatingRef.current.contains(active)) active.blur?.()
  }, [open])
  const click = useClick(context)
  const dismiss = useDismiss(context)
  const role = useRole(context, { role: 'dialog' })
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss, role])

  return (
    <>
      {renderTrigger({ ref: refs.setReference, ...getReferenceProps() })}
      {mounted ? createPortal(
        <FloatingFocusManager context={context} modal={false} initialFocus={-1} returnFocus>
          <div
            ref={setFloating}
            className={`mc-ui-popover ${className}`}
            aria-label={label}
            inert={!open}
            data-state={open ? 'open' : 'closed'}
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
  const [open, setOpen] = React.useState(false)
  // Radix 1.5 keeps hoverable content open by waiting for a later
  // pointermove outside its grace area after the trigger's pointerleave.
  // When the pointer leaves the viewport there is no such move, so the
  // tooltip would stay open while the pointer is outside the window. Close
  // on window leave (relatedTarget === null) while keeping the
  // trigger→content hover path intact.
  React.useEffect(() => {
    if (!open) return undefined
    const handlePointerOut = (event) => {
      if (event.relatedTarget == null) setOpen(false)
    }
    document.addEventListener('pointerout', handlePointerOut, true)
    return () => document.removeEventListener('pointerout', handlePointerOut, true)
  }, [open])
  return (
    <TooltipPrimitive.Root open={open} onOpenChange={setOpen}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content className="mc-ui-tooltip" side={side} sideOffset={7} collisionPadding={10} inert={!open}>
          {content}
          <TooltipPrimitive.Arrow className="mc-ui-tooltip-arrow" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}

// One provider per mounted view shares the open delay, so scanning from one
// tooltip trigger to the next does not restart the delay (Radix skipDelay).
export function TooltipProvider({ children }) {
  return (
    <TooltipPrimitive.Provider delayDuration={360} skipDelayDuration={120}>
      {children}
    </TooltipPrimitive.Provider>
  )
}


export { notify, MOTION }

export { Menu, ContextMenuArea, useContextMenu, ContextMenuOverlay } from './menu.jsx'

export { Dialog, ConfirmDialog } from './dialog.jsx'
