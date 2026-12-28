import { globalSearch } from '../lib/api.js'
import { dateTime } from '../lib/format.js'
import { SEARCH_SCOPES, filterLabel } from '../lib/kinds.js'
import { SearchSurface } from '../interaction/search.jsx'

export function GlobalSearchDialog({ t, onClose, onOpenResult, initialQuery = '' }) {
  const [query, setQuery] = React.useState(initialQuery)
  const [scope, setScope] = React.useState('all')
  const [data, setData] = React.useState(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  const [limit, setLimit] = React.useState(50)
  const composingRef = React.useRef(false)
  const [compositionEpoch, setCompositionEpoch] = React.useState(0)
  const inputRef = React.useRef(null)

  React.useEffect(() => {
    if (!initialQuery) return undefined
    const timer = setTimeout(() => {
      inputRef.current?.focus()
      inputRef.current?.select?.()
    }, 80)
    return () => clearTimeout(timer)
  }, [initialQuery])

  React.useEffect(() => {
    setLimit(50)
  }, [query, scope])

  React.useEffect(() => {
    const value = query.trim()
    if (!value) {
      setData(null); setError(''); setLoading(false)
      return undefined
    }
    // A new query must never leave the previous rows clickable while the
    // next request is debouncing or in flight.
    setData(null)
    setError('')
    if (composingRef.current) { setLoading(false); return undefined }
    let cancelled = false
    setLoading(true)
    const timer = setTimeout(async () => {
      try {
        const result = await globalSearch(value, scope === 'all' ? 'all' : scope, 0, limit)
        if (!cancelled) {
          setData(result)
          setLoading(false)
        }
      } catch (failure) {
        if (!cancelled) {
          setError(failure?.message || String(failure))
          setLoading(false)
        }
      }
    }, 260)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [query, scope, limit, compositionEpoch])

  const allResults = data?.results || []
  const results = allResults.filter((result) => result.kind !== 'calendar')
  const counts = data?.counts || {}
  // Calendar rows are intentionally not navigable from this dialog; the
  // server still counts them, so the displayed total subtracts that count.
  const visibleTotal = data ? Math.max(results.length, (Number(data.total) || 0) - (Number(counts.calendar) || 0)) : 0
  const groups = results.length ? [{
    id: 'results',
    items: results.map((result) => ({ ...result, id: `${result.kind}-${result.id}` }))
  }] : []
  if (data?.has_more) {
    groups.push({
      id: 'more',
      label: '更多',
      items: [{ id: '__more', kind: 'more', title: '加载更多结果' }]
    })
  }
  const scopes = SEARCH_SCOPES.map((item) => ({
    id: item.id,
    label: `${item.label}${visibleCount(item.id, counts) ? ` ${visibleCount(item.id, counts)}` : ''}`
  }))
  const trimmed = query.trim()
  const emptyTitle = !trimmed ? '输入关键词开始搜索'
    : error ? '搜索失败'
      : loading ? '正在搜索…'
        : '没有匹配结果'
  const emptyHint = error ? error : (!trimmed ? '搜索记录、转写与笔记' : '')

  function open(result) {
    if (result?.id === '__more') {
      setLimit((value) => value + 50)
      return
    }
    const handled = onOpenResult?.(result)
    if (handled !== false) onClose()
  }

  return (
    <SearchSurface
      open
      onOpenChange={(next) => { if (!next) onClose?.() }}
      label="搜索"
      placeholder="搜索记录、转写与笔记"
      query={query}
      onQueryChange={setQuery}
      onCompositionChange={(composing) => {
        composingRef.current = composing
        if (!composing) setCompositionEpoch((value) => value + 1)
      }}
      scopes={scopes}
      scope={scope}
      onScopeChange={setScope}
      groups={groups}
      initialFocusRef={inputRef}
      emptyTitle={emptyTitle}
      emptyHint={emptyHint}
      statusText={data ? `${visibleTotal} 条结果${data.has_more ? '（还有更多）' : ''}` : loading ? '正在搜索…' : '输入关键词开始搜索'}
      footerNote={error ? `搜索失败：${error}` : loading ? '正在搜索…' : '↑↓ 选择 · Enter 打开 · Esc 关闭'}
      onSelect={(item) => open(item)}
      renderItem={(item) => (
        item.kind === 'more' ? (
          <span className="mc-ui-search-more">加载更多结果</span>
        ) : (
        <>
          <span className="mc-ui-search-kind">{scopeLabel(item.kind)}</span>
          <span className="mc-ui-search-main">
            <span className="mc-ui-search-title">{item.title}</span>
            <span className="mc-ui-search-snippet">{highlight(item.snippet, query)}</span>
          </span>
          <span className="mc-ui-search-meta">
            <span>{dateTime(item.date)}</span>
            <span>{item.field_label || item.field}{item.match_count > 1 ? ` · ${item.match_count}` : ''}</span>
          </span>
        </>
        )
      )}
    />
  )
}

function visibleCount(id, counts) {
  const total = Number(counts[id]) || 0
  if (id !== 'all') return total
  return Math.max(0, total - (Number(counts.calendar) || 0))
}

function scopeLabel(id) {
  return filterLabel(id, id)
}

function highlight(text, query) {
  const value = String(text || '')
  const needle = query.trim()
  if (!needle) return value
  const lower = value.toLowerCase()
  const target = needle.toLowerCase()
  const parts = []
  let from = 0
  let index = lower.indexOf(target)
  while (index >= 0) {
    if (index > from) parts.push(value.slice(from, index))
    parts.push(<mark key={`${index}-${parts.length}`}>{value.slice(index, index + needle.length)}</mark>)
    from = index + needle.length
    index = lower.indexOf(target, from)
  }
  if (from < value.length) parts.push(value.slice(from))
  return parts
}
