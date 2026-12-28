// Search surface: cmdk provides the input/keyboard shell, Dialog owns the
// layer/focus/Esc contract. Results remain caller-supplied, so MeetClip's
// server-side search (scopes, debounce, snippets) stays untouched.
import React from 'react'
import { Command } from 'cmdk'
import { Dialog } from './dialog.jsx'

function SearchGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" /><path d="m20 20-3.4-3.4" />
    </svg>
  )
}

export function SearchSurface({
  open, onOpenChange, label = '搜索', placeholder = '搜索…', query, onQueryChange,
  scopes = [], scope = 'all', onScopeChange, groups = [], onSelect, renderItem,
  emptyTitle = '没有匹配结果', emptyHint = '', initialFocusRef, className = '', footerNote, statusText
}) {
  const fallbackRef = React.useRef(null)
  const inputRef = initialFocusRef || fallbackRef
  const count = React.useMemo(
    () => groups.reduce((sum, group) => sum + (group.items?.length || 0), 0),
    [groups]
  )

  React.useEffect(() => {
    if (!open) return undefined
    const timer = setTimeout(() => inputRef.current?.focus(), 60)
    return () => clearTimeout(timer)
  }, [open, inputRef])

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      label={label}
      className={`mc-ui-search-dialog ${className}`}
      overlayClassName="mc-ui-overlay--search"
      initialFocus={inputRef}
    >
      <Command shouldFilter={false} loop label={label} className="mc-ui-command">
        <div className="mc-ui-search-head">
          <SearchGlyph />
          <Command.Input
            ref={inputRef}
            className="mc-ui-search-input"
            value={query}
            onValueChange={onQueryChange}
            placeholder={placeholder}
            aria-label={label}
          />
          <button type="button" className="mc-ui-search-close" onClick={() => onOpenChange(false)} aria-label="关闭搜索">×</button>
        </div>
        {scopes.length ? (
          <div className="mc-ui-search-filters" role="group" aria-label="搜索范围">
            {scopes.map((item) => (
              <button
                key={item.id}
                type="button"
                className="mc-ui-chip"
                data-active={scope === item.id}
                onClick={() => {
                  onScopeChange?.(item.id)
                  requestAnimationFrame(() => inputRef.current?.focus())
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        ) : null}
        <Command.List className="mc-ui-search-results">
          {count === 0 ? (
            <div className="mc-ui-search-empty" role="status">
              <strong>{emptyTitle}</strong>
              {emptyHint ? <span>{emptyHint}</span> : null}
            </div>
          ) : groups.map((group) => (
            group.items?.length ? (
              <Command.Group key={group.id} heading={group.label}>
                {group.items.map((item) => (
                  <Command.Item
                    key={item.id}
                    value={item.id}
                    className="mc-ui-search-item"
                    onSelect={() => onSelect?.(item, group)}
                  >
                    {renderItem(item, group)}
                  </Command.Item>
                ))}
              </Command.Group>
            ) : null
          ))}
        </Command.List>
        <div className="mc-ui-search-foot">
          <span role="status" aria-live="polite">{statusText ?? `${count} 条结果`}</span>
          <span>{footerNote || '↑↓ 选择 · Enter 打开 · Esc 关闭'}</span>
        </div>
      </Command>
    </Dialog>
  )
}
