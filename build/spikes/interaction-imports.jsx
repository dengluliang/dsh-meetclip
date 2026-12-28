// Build-only probe: confirms that libraries which import ReactDOM stay
// externalized while the libraries themselves are bundled into the plugin.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster, toast } from 'sonner'
import { Command } from 'cmdk'
import { useFloating } from '@floating-ui/react'
import { DndContext } from '@dnd-kit/core'
import { motion } from 'motion/react'

export function interactionImportsProbe(node) {
  const root = createRoot(node)
  void useFloating
  void DndContext
  void motion
  toast('probe')
  root.render(<><Toaster /><Command /></>)
}
