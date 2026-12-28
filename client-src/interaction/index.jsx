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

export { Dialog, ConfirmDialog } from './dialog.jsx'
