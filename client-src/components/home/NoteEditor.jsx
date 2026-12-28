// 便利签 / 待办的浮动编辑器：新建（双击空白）和编辑（双击卡片）共用同一套外观与快捷键。
import { ConfirmDialog } from '../../interaction/dialog.jsx'
import { PresenceContext } from '../../interaction/presence.jsx'

export function NoteEditor({ left, top, text = '', title = '便利签', hint = '以 “- ” 开头会自动变成待办',
  onChange, onCancel, onSave }) {
  const inputRef = React.useRef(null)
  const exiting = React.useContext(PresenceContext)
  const initialTextRef = React.useRef(text)
  const [confirmOpen, setConfirmOpen] = React.useState(false)

  // Leaving with edits is a two-step action; otherwise a stray Esc discards
  // the note permanently. Saving never asks.
  const requestCancel = () => {
    if (text !== initialTextRef.current) {
      // Open the confirmation after the current Escape keydown finishes
      // bubbling; otherwise the newly mounted Dialog's dismiss listener
      // catches that same event and closes the confirmation immediately.
      window.setTimeout(() => setConfirmOpen(true), 0)
    } else {
      onCancel?.()
    }
  }

  React.useEffect(() => {
    const node = inputRef.current
    if (!node) return undefined
    const timer = setTimeout(() => {
      node.focus()
      try { node.setSelectionRange(node.value.length, node.value.length) } catch {}
    }, 20)
    return () => clearTimeout(timer)
  }, [])

  return (
    <>
    <div
      className="mc-note-editor"
      style={{ left, top }}
      data-state={exiting ? 'closed' : 'open'}
      aria-hidden={exiting ? 'true' : undefined}
      inert={exiting}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <div className="mc-note-editor-head">
        <span>{title}</span>
        <span>{hint}</span>
      </div>
      <textarea
        ref={inputRef}
        className="mc-note-editor-input"
        value={text}
        onChange={(event) => onChange?.(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            requestCancel()
          }
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            onSave?.()
          }
        }}
        placeholder={'写点什么…\n- 记得跟进这件事'}
      />
      <div className="mc-note-editor-actions">
        <span>⌘Enter 保存 · Esc 取消</span>
        <button type="button" className="mc-button mc-button-small" onClick={requestCancel}>取消</button>
        <button type="button" className="mc-button mc-button-small" data-variant="primary" onClick={onSave}>保存</button>
      </div>
    </div>
    <ConfirmDialog
      open={confirmOpen}
      onOpenChange={setConfirmOpen}
      title="放弃未保存的修改？"
      description="关闭后，这次编辑的内容不会保留。"
      confirmLabel="放弃修改"
      cancelLabel="继续编辑"
      danger
      onConfirm={() => onCancel?.()}
    />
    </>
  )
}
