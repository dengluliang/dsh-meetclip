import {
  backendAction, deleteSessions, deps, duplicateSession, meetingOptions,
  renameSession, revealRecord
} from '../lib/api.js'
import { clock, dateTime, duration, groupSessions, kindInfo, statusTone } from '../lib/format.js'
import { filterLabel } from '../lib/kinds.js'
import {
  consumeRecordFocus, getRecords, refreshRecords, subscribeRecords
} from '../lib/records-bus.js'
import { SessionDetail } from './SessionDetail.jsx'
import { ContextMenuOverlay as ContextMenu, useContextMenu } from '../interaction/menu.jsx'
import { ConfirmDialog } from '../interaction/dialog.jsx'
import { Presence } from '../interaction/presence.jsx'
import { useShortcut } from '../interaction/shortcuts.js'
import { notify } from '../interaction/runtime.js'
import { getCachedSessionDetail, prefetchSessionDetail } from '../lib/session-detail-cache.js'
import { prefersReducedMotion } from '../interaction/motion.js'
import { useExitRows } from '../interaction/flip.js'

const FILTERS = ['all', 'live', 'link_video', 'meeting']

function isActive(session) {
  return session?.status === 'recording' || session?.status === 'processing' || session?.status === 'queued'
}

function copyText(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    document.body.removeChild(area)
    return Promise.resolve()
  } catch (failure) {
    return Promise.reject(failure)
  }
}

export function RecordsBrowser({ t, active = true, statusData, onStatusRefresh }) {
  // 列表、「打开哪条记录」都在 records-bus 里：这里只订阅，不再自己轮询。
  const [records, setRecords] = React.useState(getRecords)
  const { sessions, loading, error, focus } = records
  const [filter, setFilter] = React.useState(() => localStorage.getItem('meetclip.filter') || 'all')
  const [query, setQuery] = React.useState('')
  const [selectedId, setSelectedId] = React.useState(() => localStorage.getItem('meetclip.selected') || '')
  // C4: `selectedId` drives list highlight/selection; `viewId` is the record
  // actually painted in the detail pane. The pane only switches after the new
  // detail is prefetched, so it is always mounted from cache (no skeleton flash).
  const [viewId, setViewId] = React.useState('')
  const [selectedIds, setSelectedIds] = React.useState(() => new Set())
  // C3: rows hidden while a delete request is in flight; restored (with the
  // exit-row entrance) when the request fails.
  const [removingIds, setRemovingIds] = React.useState(() => new Set())
  const [anchorId, setAnchorId] = React.useState('')
  const [renamingId, setRenamingId] = React.useState('')
  const [renameDraft, setRenameDraft] = React.useState('')
  const [starting, setStarting] = React.useState(false)
  const [confirm, setConfirm] = React.useState(null)
  const showToast = React.useCallback((message) => {
    if (!message) return
    notify.info(String(message), { duration: 4000 })
  }, [])
  const [health, setHealth] = React.useState({ depsReady: null, asrReady: null })
  const pinnedRef = React.useRef('')
  const revealRef = React.useRef('')
  const focusRevealRef = React.useRef(0)
  const deletingRef = React.useRef(new Set())
  const listRef = React.useRef(null)
  const { menu, open: openMenu, close: closeMenu } = useContextMenu()

  // 订阅即开轮询，最后一个订阅者走了就停（见 records-bus）。隐藏视图不订阅，
  // 3s 轮询随之停止；切回时重新订阅并补一次刷新，本地选中/滚动状态不动。
  React.useEffect(() => {
    if (!active) return undefined
    const unsubscribe = subscribeRecords(setRecords)
    // 隐藏期间 records-bus 仍可能收到 focusRecord()（例如从搜索打开一条记录）：
    // 重新订阅时先把当前快照同步进来，定位意图不必等网络回来。
    setRecords(getRecords())
    refreshRecords()
    return unsubscribe
  }, [active])

  // 列表到了以后校正选中项：优先「刚被定位的那条」，其次记住的那条，最后第一条。
  React.useEffect(() => {
    if (!sessions.length) return
    const remembered = localStorage.getItem('meetclip.selected')
    let target = pinnedRef.current || selectedId
    if (!pinnedRef.current && (!target || !sessions.some((row) => row.id === target))) {
      target = remembered && sessions.some((row) => row.id === remembered) ? remembered : sessions[0].id
    }
    if (pinnedRef.current && sessions.some((row) => row.id === pinnedRef.current)) pinnedRef.current = ''
    if (target !== selectedId) setSelectedId(target)
    setSelectedIds((current) => {
      const next = new Set([...current].filter((id) => sessions.some((row) => row.id === id)))
      if (next.size === 0 && target) next.add(target)
      return next
    })
    // selectedId 故意不进依赖：这个 effect 是「列表变了」触发的校正，不是「选中变了」。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions])

  // 首页卡片 / 搜索结果 / 新建采集把「要看的记录」交给资料库：选中它，必要时放宽左列
  // 类型筛选让该行可见；数据到位后把这一行滚进视野。
  React.useEffect(() => {
    if (!focus?.id) return
    pinnedRef.current = focus.id
    revealRef.current = focus.id
    focusRevealRef.current = focus.nonce
    setSelectedId(focus.id)
    setSelectedIds(new Set([focus.id]))
    setAnchorId(focus.id)
    const kind = String(focus.kind || '')
    if (filter !== 'all' && filter !== kind) setFilter('all')
  }, [focus?.id, focus?.nonce])

  // focus 只交给「已经选中」的那条记录：进入时先换选中项，等 SessionDetail 用它做时间点
  // 跳转后再消费掉，避免 seek 落空，也避免之后点别的记录时旧时间点被重放。
  const [appliedFocus, setAppliedFocus] = React.useState(0)
  React.useEffect(() => {
    if (!focus?.id) return
    if (focus.id === selectedId) {
      if (focusRevealRef.current === focus.nonce) focusRevealRef.current = 0
      // 详情真正挂到这条记录上之后才消费 focus：时间点 seek 由
      // SessionDetail 的 focus effect 接手，提前消费会让 seek 落空。
      if (focus.id !== viewId) return
      setAppliedFocus(focus.nonce)
      consumeRecordFocus()
      return
    }
    // 用户在目标记录就绪前就切去别的记录：丢弃这次定位，避免以后误重放。
    if (focusRevealRef.current === focus.nonce) return
    consumeRecordFocus()
  }, [focus?.id, focus?.nonce, selectedId, viewId])

  // C4 两阶段渲染：先让选中项/列表高亮立即变化，等详情进缓存后再切详情。
  // 首次打开显示旧详情（或欢迎页），不再闪骨架；请求失败也照常切换，让
  // SessionDetail 走它自己的错误与重试路径。
  React.useLayoutEffect(() => {
    if (!selectedId) {
      setViewId('')
      return undefined
    }
    if (selectedId === viewId) return undefined
    if (getCachedSessionDetail(selectedId)) {
      setViewId(selectedId)
      return undefined
    }
    let cancelled = false
    prefetchSessionDetail(selectedId).then(() => {
      if (!cancelled) setViewId(selectedId)
    })
    return () => { cancelled = true }
  }, [selectedId, viewId])

  // 目标行可能在列表下方（例如批次里的旧记录）：只对刚打开的那次定位滚动一次。
  React.useEffect(() => {
    if (!selectedId || revealRef.current !== selectedId) return undefined
    const timer = setTimeout(() => {
      const node = listRef.current?.querySelector?.('.mc-item[data-active="true"]')
      if (node && typeof node.scrollIntoView === 'function') {
        node.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
        revealRef.current = ''
      }
    }, 80)
    return () => clearTimeout(timer)
  }, [selectedId, sessions.length])

  React.useEffect(() => {
    localStorage.setItem('meetclip.filter', filter)
  }, [filter])

  React.useEffect(() => {
    if (selectedId) localStorage.setItem('meetclip.selected', selectedId)
  }, [selectedId])

  React.useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    async function loadHealth() {
      const next = {}
      try { next.depsReady = Boolean((await deps())?.ready) } catch {}
      try { next.asrReady = Boolean((await meetingOptions())?.asr_ready) } catch {}
      if (!cancelled) setHealth(next)
    }
    loadHealth()
    const timer = setInterval(() => { if (document.visibilityState === 'visible') loadHealth() }, 30000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [active])

  // 删除在途的行走这里暂时隐藏；请求失败把它们放回来，由退出层播入场。
  const listedSessions = removingIds.size
    ? sessions.filter((session) => !removingIds.has(session.id))
    : sessions
  const filtered = listedSessions.filter((session) => {
    if (filter !== 'all' && (session.kind || 'live') !== filter) return false
    const needle = query.trim().toLowerCase()
    if (needle && !String(session.title || '').toLowerCase().includes(needle)) return false
    return true
  })
  const groups = groupSessions(filtered)
  const flat = groups.flatMap((group) => group.items)
  // C6: rows that stop matching a filter/query (and rows removed by delete)
  // stay as absolute, inert ghosts for one exit beat while the rest reflow.
  const listExit = useExitRows(listRef, flat, (session) => session.id, { max: 48 })
  const listRows = listExit.rows
  const rowByKey = new Map(listRows.map((row) => [row.key, row]))
  const displayGroups = groupSessions(listRows.map((row) => row.item))
  const selected = sessions.find((session) => session.id === selectedId)
    || (selectedId ? {
      id: selectedId,
      title: focus?.id === selectedId ? focus.title || '' : '',
      kind: (focus?.id === selectedId && focus.kind) || 'live',
      status: 'pending'
    } : null)
  const viewSession = viewId
    ? (sessions.find((session) => session.id === viewId)
      || (selected?.id === viewId ? selected : { id: viewId, title: '', kind: 'live', status: 'pending' }))
    : null
  const detailFocus = focus && focus.id === viewId && focus.nonce !== appliedFocus ? focus : null
  const backendStopped = statusData?.backend?.state !== 'running'
  const envReady = statusData?.env?.ready !== false
  const chosen = sessions.filter((session) => selectedIds.has(session.id))

  function selectRow(session, event) {
    if (renamingId) return
    const additive = event.metaKey || event.ctrlKey
    const range = event.shiftKey && anchorId
    let next
    if (additive) {
      next = new Set(selectedIds)
      if (next.has(session.id)) next.delete(session.id)
      else next.add(session.id)
      setAnchorId(session.id)
    } else if (range) {
      const from = flat.findIndex((row) => row.id === anchorId)
      const to = flat.findIndex((row) => row.id === session.id)
      if (from >= 0 && to >= 0) {
        const [start, end] = from < to ? [from, to] : [to, from]
        next = new Set(flat.slice(start, end + 1).map((row) => row.id))
      } else {
        next = new Set([session.id])
      }
    } else {
      next = new Set([session.id])
      setAnchorId(session.id)
    }
    setSelectedIds(next)
    if (next.size === 1) setSelectedId([...next][0])
    else if (!next.has(session.id)) setSelectedId('')
  }

  function isPartial(session) {
    return session?.status === 'error'
      && (session.asr_status === 'partial' || Number(session.missing_chunks) > 0)
  }

  function statusLabel(session) {
    if (isPartial(session)) return t('status.partial')
    return t(`status.${session.status || 'pending'}`) || session.status || ''
  }

  function infoText(rows) {
    return rows.map((session) => {
      const lines = [
        session.title || session.id,
        `时间：${dateTime(session.created_at)}`,
        `状态：${statusLabel(session)}`
      ]
      if (session.duration > 0) lines.push(`时长：${duration(session.duration)}`)
      if (session.source_url) lines.push(`来源：${session.source_url}`)
      const counts = []
      if (session.transcripts) counts.push(`${session.transcripts} 段转写`)
      if ((session.kind || 'live') !== 'meeting' && session.screenshots) counts.push(`${session.screenshots} 张截图`)
      if (session.marks) counts.push(`${session.marks} 个标记`)
      if (counts.length) lines.push(counts.join(' · '))
      return lines.join('\n')
    }).join('\n\n')
  }

  async function copyInfo(rows) {
    try {
      await copyText(infoText(rows))
      showToast(rows.length > 1 ? `已复制 ${rows.length} 条记录信息` : '已复制标题与链接')
    } catch (failure) {
      showToast(failure?.message || '复制失败')
    }
  }

  async function copyLink(session) {
    try {
      await copyText(session.source_url || '')
      showToast('已复制直播链接')
    } catch (failure) {
      showToast(failure?.message || '复制失败')
    }
  }

  async function reveal(rows) {
    try {
      for (const row of rows) await revealRecord(row.id)
      showToast(rows.length > 1 ? `已在 Finder 中显示 ${rows.length} 条记录` : '已在 Finder 中显示记录目录')
    } catch (failure) {
      showToast(failure?.message || '无法在 Finder 中显示')
    }
  }

  function startRename(session) {
    setRenamingId(session.id)
    setRenameDraft(session.title || '')
    setSelectedIds(new Set([session.id]))
    setSelectedId(session.id)
  }

  async function commitRename(session) {
    const next = renameDraft.trim()
    setRenamingId('')
    if (!next || next === session.title) return
    try {
      await renameSession(session.id, next)
      await refreshRecords()
      showToast('已重命名')
    } catch (failure) {
      showToast(failure?.message || '重命名失败')
    }
  }

  async function duplicate(session) {
    try {
      const created = await duplicateSession(session.id)
      await refreshRecords()
      if (created?.id) {
        setSelectedId(created.id)
        setSelectedIds(new Set([created.id]))
      }
      showToast('已创建副本')
    } catch (failure) {
      showToast(failure?.message || '创建副本失败')
    }
  }

  function askDelete(rows) {
    if (!rows.length) return
    const title = rows.length > 1 ? `删除 ${rows.length} 条记录？` : `删除「${rows[0].title || rows[0].id}」？`
    setConfirm({
      title,
      body: '媒体、截图、转写与标记会移到废纸篓，清空废纸篓前可找回。'
        + (rows.some(isActive) ? '正在采集或处理中的记录不会删除，请先停止。' : ''),
      label: '移到废纸篓',
      danger: true,
      run: async () => {
        // C3: hide rows immediately so the delete is visible while the request
        // is in flight. A failure (or partial failure) unhides them, which
        // replays the row entrance instead of snapping them back.
        const ids = rows.map((row) => row.id).filter(Boolean)
        const fresh = ids.filter((id) => !deletingRef.current.has(id))
        if (!fresh.length) return
        for (const id of fresh) deletingRef.current.add(id)
        setRemovingIds((current) => new Set([...current, ...fresh]))
        try {
          const result = await deleteSessions(fresh)
          const deleted = Array.isArray(result?.deleted) ? result.deleted : fresh
          if (deleted.includes(selectedId)) { setSelectedId(''); pinnedRef.current = '' }
          setSelectedIds((current) => new Set([...current].filter((id) => !deleted.includes(id))))
          await refreshRecords()
          setRemovingIds((current) => {
            const next = new Set(current)
            for (const id of fresh) next.delete(id)
            return next
          })
          if (Array.isArray(result?.failed) && result.failed.length) {
            showToast(`${result.failed.length} 条记录未能删除：${result.failed[0]?.message || '未知原因'}`)
          } else {
            showToast('已移到废纸篓')
          }
        } catch (failure) {
          setRemovingIds((current) => {
            const next = new Set(current)
            for (const id of fresh) next.delete(id)
            return next
          })
          showToast(failure?.message || '删除失败')
        } finally {
          for (const id of fresh) deletingRef.current.delete(id)
        }
      }
    })
  }

  function menuFor(session) {
    const rows = selectedIds.has(session.id) && chosen.length > 0 ? chosen : [session]
    const single = rows.length === 1
    const active = rows.some(isActive)
    const items = []
    if (single) {
      items.push({ id: 'rename', label: '重命名', hint: '↵', onSelect: () => startRename(session) })
      items.push({
        id: 'duplicate',
        label: '创建副本',
        disabled: active || (session.kind || 'live') === 'link_video',
        onSelect: () => duplicate(session)
      })
      items.push({ separator: true })
    }
    items.push({
      id: 'copy',
      label: single ? '复制标题与链接' : `复制 ${rows.length} 条信息`,
      hint: '⌘C',
      onSelect: () => copyInfo(rows)
    })
    if (single && session.source_url) {
      items.push({ id: 'copyLink', label: '复制直播链接', onSelect: () => copyLink(session) })
    }
    items.push({ id: 'reveal', label: '在 Finder 中显示', onSelect: () => reveal(rows) })
    items.push({ separator: true })
    items.push({
      id: 'delete',
      label: single ? '删除…' : `删除 ${rows.length} 项…`,
      danger: true,
      onSelect: () => askDelete(rows)
    })
    return items
  }

  useShortcut((event) => {
    const active = document.activeElement
    if (!active || !active.closest('.mc-item') || active.closest('.mc-detail')) return false
    if (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable) return false
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (!chosen.length) return false
      event.preventDefault()
      askDelete(chosen)
      return true
    } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') {
      if (!chosen.length) return false
      event.preventDefault()
      copyInfo(chosen)
      return true
    } else if (event.key === 'F2') {
      // Enter/Space stay native button semantics (select the row). F2 is the
      // explicit rename shortcut, matching desktop file managers.
      if (chosen.length !== 1) return false
      event.preventDefault()
      startRename(chosen[0])
      return true
    }
    return false
  }, { order: 20, enabled: active })

  async function startEngine() {
    setStarting(true)
    try {
      await backendAction('start')
      onStatusRefresh?.()
      await refreshRecords({ quiet: false })
    } catch (failure) {
      showToast(failure?.message || String(failure))
    } finally {
      setStarting(false)
    }
  }

  return (
    <div className="mc-workspace">
      <aside className="mc-side">
        <div className="mc-side-head">
          <div className="mc-side-title">
            <strong>记录</strong>
            <span>{filtered.length} 条</span>
          </div>
          <input
            className="mc-input"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="筛选此列表"
            aria-label="筛选此列表"
          />
          <div className="mc-filters" role="tablist">
            {FILTERS.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={filter === id}
                className="mc-chip mc-chip-button"
                data-active={filter === id}
                onClick={() => setFilter(id)}
              >
                {filterLabel(id, t(`list.${id}`))}
              </button>
            ))}
          </div>
        </div>

        <div className="mc-list" role="group" aria-label="记录列表" ref={listRef}>
          {loading && sessions.length === 0 ? (
            <div className="mc-list-placeholder">{t('list.loading')}</div>
          ) : null}

          {!loading && error && sessions.length === 0 ? (
            <div className="mc-list-placeholder" role="alert">
              <strong>记录列表加载失败</strong>
              <span>{error}</span>
              <button type="button" className="mc-button mc-button-small" onClick={() => refreshRecords({ quiet: false })}>重试</button>
            </div>
          ) : null}
          {!loading && !error && filtered.length === 0 && listRows.length === 0 ? (
            <div className="mc-list-placeholder">
              <strong>{sessions.length === 0 ? t('list.empty') : t('list.noMatch')}</strong>
              <span>{sessions.length === 0 ? t('list.emptyHint') : ''}</span>
            </div>
          ) : null}

          {displayGroups.map((group) => {
            const groupRows = group.items
              .map((session) => ({ session, row: rowByKey.get(session.id) }))
              .filter((entry) => entry.row)
            if (!groupRows.length) return null
            const groupLeaving = groupRows.every((entry) => entry.row.leaving)
            return (
              <div key={group.id} className="mc-group" data-mc-leaving={groupLeaving ? 'true' : undefined}>
                {groupLeaving ? null : <div className="mc-group-label">{t(`list.${group.id}`)}</div>}
                {groupRows.map(({ session, row }) => {
                  const leaving = Boolean(row.leaving)
                  const multi = !leaving && selectedIds.has(session.id)
                  const active = !leaving && session.id === selectedId
                  return (
                    <SessionRow
                      key={session.id}
                      session={session}
                      leaving={leaving}
                      leavingStyle={row.style}
                      active={active}
                      multi={multi}
                      renaming={renamingId === session.id}
                      renameDraft={renameDraft}
                      t={t}
                      onSelect={(event) => selectRow(session, event)}
                      viewActive={active}
                      onContextMenu={(event) => {
                        if (!selectedIds.has(session.id)) {
                          setSelectedIds(new Set([session.id]))
                          setSelectedId(session.id)
                          setAnchorId(session.id)
                        }
                        openMenu(event, menuFor(session))
                      }}
                      onRenameChange={setRenameDraft}
                      onRenameCommit={() => commitRename(session)}
                      onRenameCancel={() => setRenamingId('')}
                      onPrefetch={() => prefetchSessionDetail(session.id)}
                    />
                  )
                })}
              </div>
            )
          })}
        </div>

        <div className="mc-side-foot">
          <div className={`mc-multi-bar${selectedIds.size > 1 ? ' is-on' : ''}`}
            aria-hidden={selectedIds.size > 1 ? undefined : 'true'}>
            <div className="mc-multi-bar-inner">
              <div className="mc-foot-meta">已选 {selectedIds.size} 项</div>
            </div>
          </div>
          {health.depsReady === false ? (
            <div className="mc-side-card" data-tone="warn">
              <strong>缺少采集组件</strong>
              <span>直播采集暂不可用；请在首页「配置进度」中安装采集组件。</span>
            </div>
          ) : null}
          {health.asrReady === false ? (
            <div className="mc-side-card" data-tone="warn">
              <strong>云端语音未配置</strong>
              <span>采集照常保存，暂不生成转写；请到会摘面板右上角「设置 → 模型」填写 API Key。</span>
            </div>
          ) : null}
          {error ? (
            <div className="mc-foot-error" role="alert">
              <span>{t('list.error')}</span>
              <button type="button" className="mc-button mc-button-small" onClick={() => refreshRecords({ quiet: false })}>{t('common.retry')}</button>
            </div>
          ) : null}
          {!envReady ? (
            <div className="mc-foot-note">{t('engine.notReady')}</div>
          ) : null}
          {backendStopped ? (
            <button type="button" className="mc-button mc-button-small" onClick={startEngine} disabled={starting}>
              {starting ? t('status.loading') : t('list.startEngine')}
            </button>
          ) : null}
          <div className="mc-foot-meta">{t('list.footer').replace('{count}', String(sessions.length))}</div>
        </div>
      </aside>

      <section className="mc-content" data-switching={selectedId && selectedId !== viewId ? 'true' : undefined}
        aria-busy={selectedId && selectedId !== viewId ? 'true' : undefined}>
        {viewSession ? (
          <SessionDetail
            key={viewId}
            sessionId={viewId}
            summary={viewSession}
            t={t}
            active={active}
            backendStopped={backendStopped}
            onBackendRefresh={onStatusRefresh}
            focus={detailFocus}
            onChanged={() => refreshRecords()}
            onDeleted={() => { pinnedRef.current = ''; setSelectedId(''); setSelectedIds(new Set()); refreshRecords({ quiet: false }) }}
            onCreated={(id) => { pinnedRef.current = id; setSelectedId(id); setSelectedIds(new Set([id])); refreshRecords() }}
          />
        ) : (
          <Welcome t={t} />
        )}
      </section>

      <ContextMenu menu={menu} onClose={closeMenu} />

      <Presence open={Boolean(confirm)}>
      {confirm ? (
        <ConfirmDialog
          open
          onOpenChange={(next) => { if (!next) setConfirm(null) }}
          title={confirm.title}
          description={confirm.body}
          confirmLabel={confirm.label}
          cancelLabel={t('new.cancel')}
          danger={Boolean(confirm.danger)}
          onConfirm={() => {
            const run = confirm.run
            run?.()
          }}
        />
      ) : null}
      </Presence>

    </div>
  )
}

function SessionRow({
  session, active, viewActive = true, multi, renaming, renameDraft, t, leaving = false, leavingStyle = null,
  onSelect, onContextMenu, onRenameChange, onRenameCommit, onRenameCancel, onPrefetch
}) {
  const info = kindInfo(session.kind)
  const queued = session.queue_position
  const recording = session.status === 'recording'
  const partial = session.status === 'error'
    && (session.asr_status === 'partial' || Number(session.missing_chunks) > 0)
  const tone = partial ? 'warn' : statusTone(session.status)
  const dotState = tone === 'ok' ? 'ok' : tone === 'error' ? 'error' : (tone === 'busy' || tone === 'warn') ? 'warn' : 'idle'
  const [tick, setTick] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!recording || !viewActive) return undefined
    const timer = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [recording, viewActive])
  const counts = []
  if (session.transcripts) counts.push(`${session.transcripts} 段`)
  if ((session.kind || 'live') !== 'meeting' && session.screenshots) counts.push(`${session.screenshots} 张截图`)
  if (session.marks) counts.push(`${session.marks} 个标记`)
  let meta
  if (recording && session.started_at) meta = `已录 ${clock(tick / 1000 - session.started_at)}`
  else if (queued) meta = `排队第 ${queued} 位`
  else if (session.status === 'processing') meta = '正在处理'
  else meta = [
    dateTime(session.started_at || session.created_at),
    session.duration ? duration(session.duration) : '',
    partial && session.missing_chunks ? `缺 ${session.missing_chunks} 段` : ''
  ].filter(Boolean).join(' · ')
  if (renaming) {
    return (
      <div className={`mc-item${leaving ? ' is-leaving' : ''}`} data-active={active} data-multi={multi} role="listitem"
        data-exit-id={session.id} data-mc-leaving={leaving ? 'true' : undefined}
        aria-hidden={leaving ? 'true' : undefined} style={leaving ? leavingStyle : undefined}>
        <span className={`mc-kind-dot mc-kind-${info.tone}`} aria-hidden="true" />
        <span className="mc-item-main">
          <input
            className="mc-input mc-title-input"
            autoFocus
            value={renameDraft}
            onChange={(event) => onRenameChange(event.target.value)}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); onRenameCommit() }
              if (event.key === 'Escape') { event.preventDefault(); onRenameCancel() }
            }}
            onBlur={onRenameCommit}
            aria-label="标题"
          />
          <span className="mc-item-meta"><span>回车保存 · Esc 取消</span></span>
        </span>
      </div>
    )
  }
  return (
    <button
      type="button"
      className={`mc-item${leaving ? ' is-leaving' : ''}`}
      data-active={active}
      data-multi={multi}
      data-exit-id={session.id}
      data-mc-leaving={leaving ? 'true' : undefined}
      aria-hidden={leaving ? 'true' : undefined}
      tabIndex={leaving ? -1 : undefined}
      style={leaving ? leavingStyle : undefined}
      aria-pressed={multi}
      aria-current={active ? 'true' : undefined}
      onClick={onSelect}
      onContextMenu={onContextMenu}
      onMouseEnter={onPrefetch}
      onFocus={onPrefetch}
      title={session.title}
    >
      <span className={`mc-kind-dot mc-kind-${info.tone}`} aria-hidden="true" />
      <span className="mc-item-main">
        <span className="mc-item-title">{session.title || session.id}</span>
        <span className="mc-item-meta">
          <span>{t(`kind.${session.kind || 'live'}`)}</span>
          <span title={counts.join(' · ')}>{meta}</span>
        </span>
      </span>
      <span className="mc-status" data-tone={tone}>
        <span className="mc-dot" data-state={dotState} />
        {partial ? t('status.partial') : t(`status.${session.status || 'pending'}`)}
      </span>
    </button>
  )
}

function Welcome({ t }) {
  const cards = [
    { id: 'live', title: t('welcome.live'), tone: 'live' },
    { id: 'video', title: t('welcome.video'), tone: 'video' },
    { id: 'meeting', title: t('welcome.meeting'), tone: 'meeting' }
  ]
  return (
    <div className="mc-welcome">
      <div className="mc-welcome-head">
        <h2>{t('welcome.title')}</h2>
        <p>{t('welcome.desc')}</p>
      </div>
      <div className="mc-entry-cards">
        {cards.map((card) => (
          <button key={card.id} type="button" className="mc-entry-card" disabled>
            <span className={`mc-kind-dot mc-kind-${card.tone}`} aria-hidden="true" />
            <span>{card.title}</span>
            <span className="mc-entry-next">{t('welcome.next')}</span>
          </button>
        ))}
      </div>
      <p className="mc-welcome-note">{t('list.readOnlyPhase')}</p>
    </div>
  )
}
