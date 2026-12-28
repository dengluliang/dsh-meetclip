import { clock, dateTime, kindInfo, statusText } from '../../lib/format.js'
import { packMemberKey } from './pack-model.js'
import { packMemberMenuItems } from './pack-member-menu.js'
import { Dialog } from '../../interaction/dialog.jsx'
import { SortableStack } from '../../interaction/sortable.jsx'
import { useReducedMotion } from '../../interaction/motion.js'
import { useExitRows } from '../../interaction/flip.js'

function memberLabel(member) {
  if (!member) return ''
  if (member.type === 'session') return kindInfo(member.kind).label
  if (member.type === 'batch') return '批次'
  if (member.type === 'highlight') return '标记'
  if (member.type === 'note') return member.kind === 'todo' ? '待办清单' : '便利签'
  if (member.type === 'image') return '图片'
  if (member.type === 'doc') {
    if (member.doc_type === 'wiki') return '飞书知识库'
    if (member.doc_type === 'sheet') return '飞书表格'
    if (member.doc_type === 'base') return '飞书多维表格'
    if (member.doc_type === 'wechat') return member.site ? `公众号 · ${member.site}` : '公众号'
    if (member.doc_type === 'web') return member.site ? `网页 · ${member.site}` : '网页'
    return '飞书文档'
  }
  return '卡片'
}

function memberMeta(member, t) {
  if (!member) return ''
  if (member.type === 'session') {
    return [statusText(member.status, t), member.duration ? clock(member.duration) : '',
      dateTime(member.created_at)].filter(Boolean).join(' · ')
  }
  if (member.type === 'batch') {
    return [member.count ? `${member.count} 条` : '', member.active ? `${member.active} 进行中` : '批次']
      .filter(Boolean).join(' · ')
  }
  if (member.type === 'highlight') return `${dateTime(member.created_at)} · ${clock(member.ts)}`
  if (member.type === 'note') return dateTime(member.created_at)
  if (member.type === 'image') return [member.width && member.height ? `${member.width}×${member.height}` : '', dateTime(member.created_at)].filter(Boolean).join(' · ')
  if (member.type === 'doc') return [member.has_content ? '有正文快照' : '仅链接', dateTime(member.created_at)].filter(Boolean).join(' · ')
  return dateTime(member.created_at)
}

function canOpen(member) {
  return ['session', 'batch', 'highlight', 'doc'].includes(member?.type)
}

function FallbackCard({ member, t, onOpen }) {
  const body = (
    <>
      <span className="mc-pack-fallback-badge" data-tone={member?.type} aria-hidden="true">{memberLabel(member).slice(0, 1)}</span>
      <span className="mc-pack-fallback-main">
        <span className="mc-pack-fallback-top">
          <span>{memberLabel(member)}</span>
          <span>{memberMeta(member, t)}</span>
        </span>
        <strong>{member?.title || member?.id}</strong>
      </span>
      {canOpen(member) ? <span className="mc-pack-fallback-open">打开</span> : null}
    </>
  )
  return canOpen(member) ? (
    <button type="button" className="mc-pack-fallback-card" onClick={onOpen}>{body}</button>
  ) : (
    <div className="mc-pack-fallback-card is-static">{body}</div>
  )
}

export function PackOverlay({
  pack, t, busy = false, renameFocus = false, memberEntries = null, renderEntry, menuOpen = false,
  onClose, onOpenMember, onRemoveMember, onDissolve, onDeleteAll, onRename, onReorder, onAskMember, onOpenMenu
}) {
  const inputRef = React.useRef(null)
  const closeButtonRef = React.useRef(null)
  const gridRef = React.useRef(null)
  const cancelRef = React.useRef(false)
  const draggingRef = React.useRef(false)
  const [title, setTitle] = React.useState(pack?.title || '')
  const [saving, setSaving] = React.useState(false)
  const [order, setOrder] = React.useState(() => (Array.isArray(pack?.members) ? pack.members : []))
  const orderRef = React.useRef(order)
  orderRef.current = order
  const [savingOrder, setSavingOrder] = React.useState(false)
  const reduced = useReducedMotion()
  // C7: 被移出的成员绝对定位在原格上再播退场；排序列表本身立即重排，
  // 不把幽灵行塞回 SortableStack，因此不干扰拖拽/键盘排序。
  const memberExit = useExitRows(gridRef, order, packMemberKey, { max: 24 })
  const leavingMembers = memberExit.rows.filter((row) => row.leaving)
  // Keep the dialog from collapsing mid-exit when the last member leaves.
  const leavingHeight = leavingMembers.reduce((max, row) => {
    const top = Number.parseFloat(row.style?.top) || 0
    const height = Number.parseFloat(row.style?.height) || 0
    return Math.max(max, top + height)
  }, 0)

  React.useEffect(() => {
    setTitle(pack?.title || '')
  }, [pack?.id, pack?.title])

  // 服务端顺序变化（加/移成员、另一窗口或重新排序成功）时同步本地顺序；
  // 拖动和保存期间不覆盖用户正在操作的列表。
  React.useEffect(() => {
    if (draggingRef.current || savingOrder) return
    const next = Array.isArray(pack?.members) ? pack.members : []
    orderRef.current = next
    setOrder(next)
  }, [pack?.id, pack?.members, savingOrder])

  React.useEffect(() => {
    if (!renameFocus) return
    const node = inputRef.current
    if (!node) return
    node.focus()
    try { node.select() } catch {}
  }, [renameFocus, pack?.id])

  function handleOpenChange(next) {
    if (next) return
    // 输入框里的 Esc 由输入框自己撤回标题；右键菜单由 Radix 收起；
    // 拖拽排序中的 Esc 只取消排序，不关闭整个卡包。
    if (document.activeElement === inputRef.current) return
    if (menuOpen) return
    if (draggingRef.current) return
    onClose?.()
  }

  async function handleReorder(next) {
    if (busy || savingOrder) return
    const previous = orderRef.current
    orderRef.current = next
    setOrder(next)
    if (typeof onReorder !== 'function') return
    setSavingOrder(true)
    try {
      const ok = await onReorder(next)
      if (!ok && orderRef.current === next) {
        orderRef.current = previous
        setOrder(previous)
      }
    } catch {
      if (orderRef.current === next) {
        orderRef.current = previous
        setOrder(previous)
      }
    } finally {
      setSavingOrder(false)
    }
  }

  async function commitTitle() {
    if (cancelRef.current) {
      cancelRef.current = false
      return true
    }
    if (saving || busy) return false
    const value = String(title || '').trim()
    if (!value) {
      setTitle(pack?.title || '')
      return true
    }
    if (value === (pack?.title || '')) return true
    setSaving(true)
    try {
      const ok = Boolean(await onRename?.(value))
      if (!ok) setTitle(pack?.title || '')
      return ok
    } finally {
      setSaving(false)
    }
  }

  // 移出/解散先在原地保存标题，再执行动作；mousedown 已经阻止失焦，
  // 因此不会出现“改名请求把动作按钮 disabled 掉、点了没反应”的竞态。
  function runAfterTitleSave(event, action) {
    event.preventDefault()
    if (saving || savingOrder) return
    const value = String(title || '').trim()
    if (value && value !== (pack?.title || '')) {
      commitTitle().finally(() => action())
    } else {
      action()
    }
  }

  // 右键菜单的动作同样先落地正在编辑的卡包名，避免「提问 / 打开」把刚改的名字丢掉。
  function runWithSavedTitle(action) {
    if (typeof action !== 'function') return
    const value = String(title || '').trim()
    if (value && value !== (pack?.title || '')) {
      commitTitle().finally(() => action())
    } else {
      action()
    }
  }

  // 菜单项在首页（ContextMenu）渲染，z-index 高于卡包浮层；这里只负责组装动作。
  function openMemberMenu(member, event) {
    event.preventDefault()
    event.stopPropagation()
    if (typeof onOpenMenu !== 'function') return
    onOpenMenu(event, packMemberMenuItems(member, {
      locked: busy || savingOrder,
      onAsk: (target) => runWithSavedTitle(() => onAskMember?.(target)),
      onOpen: (target) => runWithSavedTitle(() => onOpenMember?.(pack, target)),
      onRemove: (target) => runWithSavedTitle(() => onRemoveMember?.(pack, target))
    }))
  }

  if (!pack) return null
  const members = order
  const count = members.length
  const renderCard = (member) => {
    const key = packMemberKey(member)
    const entry = memberEntries?.get?.(key) || null
    return (
      <div className="mc-pack-row-card">
        {entry && typeof renderEntry === 'function'
          ? renderEntry(entry, { packMode: true, onOpenMember: () => onOpenMember?.(pack, member) })
          : <FallbackCard member={member} t={t} onOpen={() => onOpenMember?.(pack, member)} />}
      </div>
    )
  }
  return (
    <>
      <Dialog open onOpenChange={handleOpenChange} label={`卡包：${pack.title || '未命名卡包'}`}
        className="mc-modal mc-pack-modal" closeOnOutside={false} initialFocus={closeButtonRef}
        contentProps={{ 'data-pack-id': pack.id }}>
        <div className="mc-modal-head mc-pack-modal-head">
          <div className="mc-pack-modal-title">
            <input
              ref={inputRef}
              className="mc-pack-title-input"
              value={title}
              maxLength={80}
              disabled={busy || saving || savingOrder}
              aria-label="卡包名称"
              onChange={(event) => setTitle(event.target.value)}
              onBlur={commitTitle}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  event.currentTarget.blur()
                } else if (event.key === 'Escape') {
                  event.stopPropagation()
                  cancelRef.current = true
                  setTitle(pack.title || '')
                  event.currentTarget.blur()
                }
              }}
            />
            <span className="mc-foot-meta">
              {count} 张卡片 · 悬停后拖左上角手柄排序 / 聚焦手柄按空格与方向键 · 更新 {dateTime(pack.updated_at || pack.created_at)}
              {busy || saving || savingOrder ? ' · 正在保存…' : ''}
            </span>
          </div>
          <button ref={closeButtonRef} type="button" className="mc-icon-button" onClick={onClose} aria-label="关闭卡包">×</button>
        </div>

        {members.length === 0 && leavingMembers.length === 0 ? (
          <div className="mc-pack-modal-empty">
            <strong>空卡包</strong>
            <p>把墙面上的卡片拖到这张卡包上，就会收进来。</p>
          </div>
        ) : (
          <div className="mc-pack-grid" ref={gridRef}
            style={leavingMembers.length ? { minHeight: `${Math.ceil(leavingHeight + 16)}px` } : undefined}>
            {members.length > 0 ? (
              <SortableStack
                layout="grid"
                className="mc-pack-card-grid"
                items={members}
                getId={packMemberKey}
                getLabel={(member) => member?.title || memberLabel(member)}
                onReorder={handleReorder}
                reduced={reduced}
                disabled={busy || savingOrder}
                ariaLabel="卡包成员，可拖动排序"
                onDragStart={() => { draggingRef.current = true }}
                onDragEnd={() => { draggingRef.current = false }}
                onDragCancel={() => { draggingRef.current = false }}
                renderItem={(member) => {
                  const key = packMemberKey(member)
                  return (
                    <div
                      className="mc-pack-row"
                      data-pack-member-key={key}
                      data-type={member.type}
                      data-exit-id={key}
                      onContextMenuCapture={(event) => openMemberMenu(member, event)}>
                      {renderCard(member)}
                      <div className="mc-pack-row-tools">
                        <button type="button" className="mc-pack-row-remove" disabled={busy || savingOrder}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={(event) => runAfterTitleSave(event, () => onRemoveMember?.(pack, member))}>移出</button>
                      </div>
                    </div>
                  )
                }}
              />
            ) : null}
            {leavingMembers.map((row) => (
              <div key={`leaving-${row.key}`} className="mc-pack-row mc-pack-row-leaving"
                data-pack-member-key={row.key}
                data-exit-id={row.key}
                data-mc-leaving="true"
                data-type={row.item.type}
                aria-hidden="true"
                style={row.style}>
                {renderCard(row.item)}
              </div>
            ))}
          </div>
        )}

        <div className="mc-modal-actions mc-pack-modal-actions">
          {count ? (
            <button type="button" className="mc-button" data-variant="danger" disabled={busy || savingOrder}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => runAfterTitleSave(event, () => onDeleteAll?.(pack))}>全部删除</button>
          ) : null}
          <button type="button" className="mc-button" data-variant="danger" disabled={busy || savingOrder}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => runAfterTitleSave(event, () => onDissolve?.(pack))}>{count ? '解散卡包' : '删除卡包'}</button>
          <span className="mc-pack-modal-hint">{count ? '解散只把卡片放回墙面；全部删除会连同记录一起删' : ''}</span>
          <button type="button" className="mc-button" data-variant="primary" onClick={onClose}>关闭</button>
        </div>
      </Dialog>
    </>
  )
}
