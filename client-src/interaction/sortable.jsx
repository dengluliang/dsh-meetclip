import React from 'react'
import {
  closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors
} from '@dnd-kit/core'
import {
  arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useShortcut } from './shortcuts.js'
import { MOTION } from './motion.js'

function GripIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" />
      <circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" />
      <circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" />
    </svg>
  )
}

function SortableRow({ item, id, label, index, total, renderItem, reduced, disabled }) {
  const {
    attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging
  } = useSortable({
    id,
    disabled,
    transition: reduced ? null : { duration: MOTION.base * 1000, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
  })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition: transition || undefined,
    zIndex: isDragging ? 2 : undefined,
    position: 'relative'
  }
  return (
    <li ref={setNodeRef} style={style} className="mc-ui-sortable-row" data-mc-ui-sortable-row={id} data-id={id} data-dragging={isDragging}>
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="mc-ui-drag-handle"
        aria-label={`拖动排序：${label}`}
        disabled={disabled}
        {...attributes}
        {...listeners}
      >
        <GripIcon />
      </button>
      <div className="mc-ui-sortable-content">{renderItem(item, { index, total })}</div>
    </li>
  )
}

export function SortableStack({
  items, getId, getLabel, renderItem, onReorder, reduced = false, ariaLabel = '可拖动排序的列表',
  layout = 'list', className = '', disabled = false, onDragStart, onDragEnd, onDragCancel
}) {
  const ids = items.map(getId)
  // Pointer drags have no built-in Escape handling in dnd-kit (only the
  // keyboard sensor listens for cancel). Remounting the DndContext tears the
  // drag down without committing an order; the parent dialog stays open.
  const [dragSession, setDragSession] = React.useState(0)
  const dragRef = React.useRef({ active: false, pointer: false, event: null })
  useShortcut((event) => {
    if (event.key !== 'Escape' || !dragRef.current.active || !dragRef.current.pointer) return false
    event.preventDefault()
    const cancelledEvent = dragRef.current.event || {}
    dragRef.current = { active: false, pointer: false, event: null }
    setDragSession((value) => value + 1)
    onDragCancel?.(cancelledEvent)
    return true
  }, { order: 30, escapeThroughLayers: true })
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
  const titleOf = (id) => {
    const item = items.find((row) => getId(row) === id)
    return item ? getLabel(item) : String(id)
  }
  const announcements = React.useMemo(() => ({
    onDragStart({ active }) {
      return `已拾起「${titleOf(active.id)}」。用方向键移动，按空格键放下，按 Esc 取消。`
    },
    onDragMove({ active, over }) {
      return over ? `正在移动「${titleOf(active.id)}」，目前在「${titleOf(over.id)}」的位置。` : `正在移动「${titleOf(active.id)}」。`
    },
    onDragOver({ active, over }) {
      return over ? `「${titleOf(active.id)}」已移动到「${titleOf(over.id)}」的位置。` : undefined
    },
    onDragEnd({ active, over }) {
      return over ? `已把「${titleOf(active.id)}」放到「${titleOf(over.id)}」的位置。` : `已放下「${titleOf(active.id)}」。`
    },
    onDragCancel({ active }) { return `已取消移动「${titleOf(active.id)}」。` }
  }), [items])

  return (
    <DndContext
      key={dragSession}
      sensors={disabled ? [] : sensors}
      collisionDetection={closestCenter}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: '按空格键拾起，用方向键移动，按空格键放下，按 Esc 取消。' }
      }}
      onDragStart={(event) => {
        dragRef.current = {
          active: true,
          pointer: event.activatorEvent?.type !== 'keydown',
          event
        }
        onDragStart?.(event.active)
      }}
      onDragEnd={(event) => {
        dragRef.current = { active: false, pointer: false, event: null }
        onDragEnd?.(event)
        const { active, over } = event
        if (!over || active.id === over.id) return
        const oldIndex = ids.indexOf(active.id)
        const newIndex = ids.indexOf(over.id)
        if (oldIndex < 0 || newIndex < 0) return
        onReorder(arrayMove(items, oldIndex, newIndex))
      }}
      onDragCancel={(event) => {
        dragRef.current = { active: false, pointer: false, event: null }
        onDragCancel?.(event)
      }}
    >
      <SortableContext items={ids} strategy={layout === 'grid' ? rectSortingStrategy : verticalListSortingStrategy}>
        <ul className={`mc-ui-sortable mc-ui-sortable--${layout}${className ? ` ${className}` : ''}`} aria-label={ariaLabel}>
          {items.map((item, index) => (
            <SortableRow
              key={getId(item)}
              item={item}
              id={getId(item)}
              label={getLabel(item)}
              index={index}
              total={items.length}
              renderItem={renderItem}
              reduced={reduced}
              disabled={disabled}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  )
}
