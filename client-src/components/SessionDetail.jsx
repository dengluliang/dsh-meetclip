import {
  addQuote,
  cancelLink, cancelSession,
  appSettings, deleteQuote, deleteSession, duplicateSession, exportFormatUrl, exportMarkdown, exportZipUrl, fileUrl,
  getSession, getLiveMedia, keepGoing,
  saveAppSettings,
  renameSession, retranscribeSession, retryLink,
  reconnectSession, resumeSession,
  revealRecord, saveRecordNotes, searchRecord, startSession, stopSession
} from '../lib/api.js'
import { motionOf, liveMediaOf, shouldReloadForEvent, withLiveMedia } from '../lib/liveEvents.js'
import { liveLag, livePlaybackState, shouldRebuildPlayer, PLAYER_STALL_MS, PLAYER_REBUILD_LIMIT, PLAYER_REBUILD_WINDOW_MS } from '../lib/liveStatus.js'
import { createReloadGate } from '../lib/reload-gate.js'
import { patchTranscriptOverlay, preserveTranscriptIdentity, reconcileTranscriptOverlay } from '../lib/format.js'
import { mergeQuoteSpans, normalizeQuoteText, quoteFromRow, resolveQuoteHits } from '../lib/quotes.js'
import { ScreenCaptureDialog } from './ScreenCaptureDialog.jsx'
import { LoginRequiredNotice } from './login/LoginRequiredNotice.jsx'
import { RetranscribeDialog } from './RetranscribeDialog.jsx'
import { MinutesNotesPanel } from './MinutesNotesPanel.jsx'
import { SpeakersPanel } from './SpeakersPanel.jsx'
import { ContextMenuOverlay as ContextMenu, Menu, useContextMenu } from '../interaction/menu.jsx'
import { ConfirmDialog, Dialog } from '../interaction/dialog.jsx'
import { Presence, PresenceContext } from '../interaction/presence.jsx'
import { useShortcut } from '../interaction/shortcuts.js'
import { withViewTransition } from '../interaction/motion.js'
import { useInertWhileExiting } from '../interaction/flip.js'
import { getCachedSessionDetail, rememberSessionDetail } from '../lib/session-detail-cache.js'
import { notify } from '../interaction/runtime.js'
import { copyImageFromUrl } from '../lib/clipboard-image.js'
import {
  clock, dateTime, duration, kindInfo, mergeTranscripts, speakerName, statusTone,
  transcriptLine, transcriptText
} from '../lib/format.js'

const HLS_MODULE_URL = '/meetclip/app/client-hls.js'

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

// J7 / D2：浮条、查找条、缺段清单退出时由 Presence 保留一小会儿，
// 期间整体 inert，键盘不能再触发「收藏/复制」或重复提交。
function FindBar({ t, query, onQueryChange, finding, matches, index, onStep, onClose }) {
  const exiting = React.useContext(PresenceContext)
  const rootRef = React.useRef(null)
  const inputRef = React.useRef(null)
  useInertWhileExiting(rootRef, exiting)
  React.useEffect(() => {
    if (exiting) return
    const node = inputRef.current
    if (!node) return
    try { node.focus({ preventScroll: true }) } catch { node.focus?.() }
  }, [exiting])
  return (
    <div ref={rootRef} className="mc-findbar" data-state={exiting ? 'closed' : 'open'}>
      <input ref={inputRef} className="mc-input" autoFocus value={query} placeholder={t('detail.findPlaceholder')}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            if (event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229) return
            event.preventDefault(); onStep(event.shiftKey ? -1 : 1)
          }
          if (event.key === 'Escape') { event.preventDefault(); onClose() }
        }} />
      <span className="mc-find-count">{finding ? '…' : matches.length ? `${index + 1}/${matches.length}` : '0'}</span>
      <button type="button" className="mc-button mc-button-small" onClick={() => onStep(-1)} disabled={!matches.length}>↑</button>
      <button type="button" className="mc-button mc-button-small" onClick={() => onStep(1)} disabled={!matches.length}>↓</button>
      <button type="button" className="mc-icon-button" onClick={onClose} aria-label="关闭">×</button>
    </div>
  )
}

function GapList({ t, ranges, onSeek }) {
  const exiting = React.useContext(PresenceContext)
  const rootRef = React.useRef(null)
  useInertWhileExiting(rootRef, exiting)
  return (
    <div ref={rootRef} className="mc-gap-list" data-state={exiting ? 'closed' : 'open'}>
      {ranges.map((gap, index) => (
        <button key={`${gap.start}-${index}`} type="button" className="mc-gap"
          title={t('detail.gapJump').replace('{start}', clock(gap.start)).replace('{end}', clock(gap.end))}
          onClick={() => onSeek(gap.start)}>
          <span className="mc-mono">{clock(gap.start)}–{clock(gap.end)}</span>
        </button>
      ))}
    </div>
  )
}

function QuoteSelectBar({ selection, position, busy, onQuote, onCopy }) {
  const exiting = React.useContext(PresenceContext)
  const rootRef = React.useRef(null)
  useInertWhileExiting(rootRef, exiting)
  return (
    <div ref={rootRef} className="mc-quote-selectbar" role="toolbar" aria-label="选区操作"
      data-state={exiting ? 'closed' : 'open'}
      style={{ left: position.left, top: position.top }}>
      <button type="button" className="mc-quote-select-main"
        onMouseDown={(event) => event.preventDefault()}
        disabled={busy || selection.text.length > 500}
        title={selection.text.length > 500 ? '一次最多收藏 500 字' : '把选中的文字收藏为金句'}
        onClick={onQuote}>
        <BookmarkGlyph size={12} /> 收藏所选
      </button>
      <span className="mc-quote-select-sep" />
      <button type="button" onMouseDown={(event) => event.preventDefault()}
        onClick={onCopy}>复制</button>
    </div>
  )
}

function DetailSkeleton() {
  const exiting = React.useContext(PresenceContext)
  return (
    <div className="mc-detail-loading" data-state={exiting ? 'closed' : 'open'}
      aria-hidden={exiting ? 'true' : undefined}>
      <div className="mc-skeleton" style={{ width: '52%' }} />
      <div className="mc-skeleton" style={{ width: '76%' }} />
      <div className="mc-skeleton" style={{ width: '64%' }} />
    </div>
  )
}

function FoldBlock({ children, grow = false }) {
  const exiting = React.useContext(PresenceContext)
  const rootRef = React.useRef(null)
  useInertWhileExiting(rootRef, exiting)
  return (
    <div ref={rootRef} className={`mc-fold${grow ? ' mc-fold-grow' : ''}`}
      data-state={exiting ? 'closed' : 'open'}>
      <div className="mc-fold-inner">{children}</div>
    </div>
  )
}

// 采集中的记录每 0.5 秒推一条 motion 分数（画面是否在动）。它只是侧栏那根指示条，
// 不该连带重拉整份详情：那曾是「点不动」的直接原因。详情刷新另外留一个最小间隔，
// 让 SSE、轮询和播放进度几个触发源不会叠成并发请求。
const DETAIL_MIN_GAP = 900

// 一次最多挂多少张截图缩略图。截图是 1920×1080 的原图，一条长直播能攒上千张，
// 全量挂上去会让渲染进程内存和主线程一起失控。
const SHOT_PAGE_SIZE = 120

function mergeMissingRanges(rows) {
  const ranges = []
  for (const row of rows) {
    const start = Number(row?.start)
    const end = Number(row?.end)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue
    const last = ranges[ranges.length - 1]
    if (last && start <= last.end + 0.05) last.end = Math.max(last.end, end)
    else ranges.push({ start, end })
  }
  return ranges
}

export function SessionDetail({ sessionId, summary, t, active = true, backendStopped, onBackendRefresh, focus, onChanged, onDeleted, onCreated }) {
  const [detail, setDetail] = React.useState(() => getCachedSessionDetail(sessionId))
  const [error, setError] = React.useState('')
  const [loading, setLoading] = React.useState(() => !getCachedSessionDetail(sessionId))
  const [tab, setTab] = React.useState('content')
  // 打点入口已移除，检查器默认落在「信息」；历史标记仍在「标记」页只读展示。
  const [inspector, setInspector] = React.useState('info')
  const [eventsConnected, setEventsConnected] = React.useState(false)
  const [exportData, setExportData] = React.useState(null)
  const [exporting, setExporting] = React.useState(false)
  const [actionBusy, setActionBusy] = React.useState('')
  const [confirm, setConfirm] = React.useState(null)
  const [lightbox, setLightbox] = React.useState(null)
  const [pendingSeek, setPendingSeek] = React.useState(null)
  const [editingTitle, setEditingTitle] = React.useState(false)
  const [titleDraft, setTitleDraft] = React.useState('')
  const [showGaps, setShowGaps] = React.useState(false)
  const [findOpen, setFindOpen] = React.useState(false)
  const [findQuery, setFindQuery] = React.useState('')
  const [findMatches, setFindMatches] = React.useState([])
  const [findIndex, setFindIndex] = React.useState(0)
  const [finding, setFinding] = React.useState(false)
  const [captureOpen, setCaptureOpen] = React.useState(false)
  const [optionsOpen, setOptionsOpen] = React.useState(false)
  const [showInspector, setShowInspector] = React.useState(() => !(typeof window !== 'undefined' && window.innerWidth <= 1120))
  // 窄屏首次打开前不挂检查器（长直播的截图列表很重）；打开过一次后保留挂载，
  // 关闭时才能播抽屉退场，而不是直接卸载。
  const [inspectorMounted, setInspectorMounted] = React.useState(() => showInspector)
  React.useEffect(() => {
    if (showInspector) setInspectorMounted(true)
  }, [showInspector])
  const [selectedMarkId, setSelectedMarkId] = React.useState(null)
  const [selectedShots, setSelectedShots] = React.useState(() => new Set())
  const [shotLimit, setShotLimit] = React.useState(SHOT_PAGE_SIZE)
  const [motion, setMotion] = React.useState(null)
  const [transcriptOverlay, setTranscriptOverlay] = React.useState({ rows: new Map(), partials: new Map() })
  const { menu, open: openMenu, close: closeMenu } = useContextMenu()
  const mediaRef = React.useRef(null)
  // 视图是否可见的最新值：给不能因切换视图而重启的全局监听/effect 做同步守卫。
  const viewActiveRef = React.useRef(active)
  viewActiveRef.current = active
  const transcriptOverlayRef = React.useRef(transcriptOverlay)
  const transcriptOverlayFrameRef = React.useRef(0)
  const detailSnapshotRef = React.useRef(null)
  const minutesPendingRef = React.useRef(false)
  const notesVersionRef = React.useRef(0)
  const [currentTime, setCurrentTime] = React.useState(0)
  const [following, setFollowing] = React.useState(true)
  const [transcriptSelected, setTranscriptSelected] = React.useState(false)
  const [quoteSelection, setQuoteSelection] = React.useState(null)
  const [quoteBarPos, setQuoteBarPos] = React.useState(null)
  const [quoteBusy, setQuoteBusy] = React.useState(false)
  const transcriptRef = React.useRef(null)
  // 转写每行都包在 memo 里：播放进度（每秒数次）、motion 分数（每 0.5 秒）和后台轮询
  // 都会重渲染这个组件，逐行 diff 上千个节点会把主线程吃光。行内回调走 ref，
  // 这样行组件的 props 保持稳定，只有它自己「正在播」的状态变了才重绘。
  const seekRef = React.useRef(null)
  const transcriptMenuRef = React.useRef(null)
  const readSelectionRef = React.useRef(null)
  const quoteActionRef = React.useRef(null)
  const transcriptsRef = React.useRef([])
  const rowActions = React.useMemo(() => ({
    seek: (seconds) => seekRef.current?.(seconds),
    menu: (event, row, index) => transcriptMenuRef.current?.(event, row, index),
    toggleQuote: (row, index) => quoteActionRef.current?.(row, index)
  }), [])
  // 全屏分屏：左右/上下两种排法共用同一个比例；拖动分隔条即可改比例。
  const [stageLayout, setStageLayout] = React.useState(() => {
    try {
      const saved = localStorage.getItem('meetclip.stageLayout')
      if (saved === 'side' || saved === 'stack') return saved
    } catch {}
    if (typeof window !== 'undefined' && window.innerWidth / Math.max(1, window.innerHeight) < 1) return 'stack'
    return 'side'
  })
  const [stageRatio, setStageRatio] = React.useState(() => {
    try {
      const saved = Number(localStorage.getItem('meetclip.stageRatio'))
      if (Number.isFinite(saved) && saved >= 0.3 && saved <= 0.8) return saved
    } catch {}
    return 0.66
  })
  const [stageResizing, setStageResizing] = React.useState(false)
  const stageFullscreen = useStageFullscreen(mediaRef)

  React.useEffect(() => {
    try { localStorage.setItem('meetclip.stageLayout', stageLayout) } catch {}
  }, [stageLayout])

  React.useEffect(() => {
    const timer = setTimeout(() => {
      try { localStorage.setItem('meetclip.stageRatio', String(Math.round(stageRatio * 1000) / 1000)) } catch {}
    }, 300)
    return () => clearTimeout(timer)
  }, [stageRatio])

  React.useEffect(() => () => {
    document.body?.classList?.remove('mc-stage-resizing-side', 'mc-stage-resizing-stack')
  }, [])

  // 纪要页共用播放器但不显示视频；全屏分屏只属于内容页，切过去时退出全屏避免只剩一条黑边。
  React.useEffect(() => {
    if (tab === 'content' || !stageFullscreen) return
    try { document.exitFullscreen?.()?.catch?.(() => {}) } catch {}
  }, [tab, stageFullscreen])

  // 拖到一半被 Esc 退出全屏时，分隔条会卸载；清掉残留的拖拽光标状态。
  React.useEffect(() => {
    if (stageFullscreen) return
    document.body?.classList?.remove('mc-stage-resizing-side', 'mc-stage-resizing-stack')
    setStageResizing(false)
  }, [stageFullscreen])

  // 详情是一整份快照（转写、截图、标记、笔记…）。采集中的记录会被 SSE、定时轮询和
  // 播放进度各自触发重拉，放任并发的话主线程里会同时排着好几份几百 KB 的响应，
  // 整个 DSH 窗口都会点不动。闸门把刷新收成一路：单并发、最小间隔、漏掉的合并补拉。
  const loadGateRef = React.useRef({ gate: null, sessionId: '' })
  React.useEffect(() => () => { loadGateRef.current.gate?.stop() }, [])
  React.useEffect(() => () => {
    if (transcriptOverlayFrameRef.current) cancelAnimationFrame(transcriptOverlayFrameRef.current)
  }, [])

  const load = React.useCallback((quiet = true) => {
    const holder = loadGateRef.current
    if (!holder.gate || holder.sessionId !== sessionId) {
      holder.gate?.stop()
      holder.sessionId = sessionId
      holder.gate = createReloadGate({
        gap: DETAIL_MIN_GAP,
        task: async (priority) => {
          if (!priority) setLoading(true)
          try {
            const next = preserveTranscriptIdentity(detailSnapshotRef.current, await getSession(sessionId))
            rememberSessionDetail(sessionId, next)
            detailSnapshotRef.current = next
            const reconciled = reconcileTranscriptOverlay(transcriptOverlayRef.current, next)
            transcriptOverlayRef.current = reconciled
            setTranscriptOverlay(reconciled)
            setDetail(next)
            setError('')
          } catch (failure) {
            setError(failure?.message || String(failure))
          } finally {
            setLoading(false)
          }
        }
      })
    }
    holder.gate.request(!quiet)
    return Promise.resolve()
  }, [sessionId])

  React.useEffect(() => {
    setDetail(getCachedSessionDetail(sessionId))
    detailSnapshotRef.current = getCachedSessionDetail(sessionId)
    setError('')
    setTab('content')
    setSelectedMarkId(null)
    setSelectedShots(new Set())
    setShotLimit(SHOT_PAGE_SIZE)
    setMotion(null)
    const emptyOverlay = { rows: new Map(), partials: new Map() }
    transcriptOverlayRef.current = emptyOverlay
    setTranscriptOverlay(emptyOverlay)
    setEventsConnected(false)
    setFollowing(true)
    setShowGaps(false)
    setTranscriptSelected(false)
    setQuoteSelection(null)
    setQuoteBarPos(null)
    setQuoteBusy(false)
    minutesPendingRef.current = false
    notesVersionRef.current = 0
    load(false)
  }, [sessionId, load])

  // 隐藏期间轮询/SSE 已停；切回时补拉一次详情。媒体保持暂停（见 MediaPane），
  // 这里只刷新数据，不触发播放。
  const viewWasActiveRef = React.useRef(active)
  React.useEffect(() => {
    if (active && !viewWasActiveRef.current) load(true)
    viewWasActiveRef.current = active
  }, [active, load])

  // 本组件同时需要两种 active：视图是否可见（prop `active`），以及记录是否仍在采集/处理。
  const recordActive = Boolean(detail?.recording || detail?.processing || detail?.queued ||
    ['recording', 'processing', 'queued'].includes(detail?.status))
  const minutesPending = Boolean(detail?.minutes && (detail.minutes.state === 'updating' || detail.minutes.queued))

  React.useEffect(() => {
    if (!active || !recordActive) return undefined
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load(true)
    }, eventsConnected ? 25_000 : 3000)
    return () => clearInterval(timer)
  }, [active, recordActive, eventsConnected, load])

  // 首个分片的轻量兜底：SSE 的 live_media 事件丢了、或后端还没升级（404）时，
  // 别退化成干等 25 秒的整份快照。只探「两个文件在不在」，请求几百字节。
  React.useEffect(() => {
    if (!active || !recordActive || !detail?.recording || detail?.live_hls_path) return undefined
    let cancelled = false
    let inFlight = false
    const probe = async () => {
      if (cancelled || inFlight) return
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      inFlight = true
      try {
        const media = await getLiveMedia(sessionId)
        if (!cancelled) setDetail((prev) => withLiveMedia(prev, media))
      } catch (failure) {
        // 老后端没有这个路由：停掉探活，退回 25 秒整份快照（且不刷错误提示）。
        if (failure?.status === 404) cancelled = true
      } finally {
        inFlight = false
      }
    }
    probe()
    const timer = setInterval(probe, 1200)
    return () => { cancelled = true; clearInterval(timer) }
  }, [active, recordActive, sessionId, detail?.recording, detail?.live_hls_path])

  // 纪要终稿可能在记录已经结束后才写完；等它时继续轮询详情，完成后再谈一次笔记更新。
  React.useEffect(() => {
    if (!active || !minutesPending) return undefined
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load(true)
    }, 10_000)
    return () => clearInterval(timer)
  }, [active, minutesPending, load])

  React.useEffect(() => {
    if (minutesPendingRef.current && !minutesPending &&
        (detail?.notes_version || 0) > notesVersionRef.current) {
      showToast(t('minutes.synced') || 'AI 纪要已写入笔记', {
        label: t('minutes.view') || '查看',
        run: () => setTab('minutes')
      })
    }
    minutesPendingRef.current = minutesPending
    notesVersionRef.current = detail?.notes_version || 0
  }, [minutesPending, detail?.notes_version])

  React.useEffect(() => {
    if (!active || !recordActive) return undefined
    let pending = null
    let closed = false
    const cursor = Math.max(0, Number(detailSnapshotRef.current?.event_id) || 0)
    const source = new EventSource(`/meetclip/api/sessions/${encodeURIComponent(sessionId)}/events?after=${cursor}`)
    const schedule = () => {
      if (pending) return
      pending = setTimeout(() => {
        pending = null
        if (!closed) load(true)
      }, 350)
    }
    const flushTranscriptOverlay = () => {
      if (transcriptOverlayFrameRef.current) return
      transcriptOverlayFrameRef.current = requestAnimationFrame(() => {
        transcriptOverlayFrameRef.current = 0
        setTranscriptOverlay(transcriptOverlayRef.current)
      })
    }
    source.onmessage = (event) => {
      let payload = null
      try { payload = JSON.parse(event.data) } catch { return }
      if (payload?.kind === 'noop' || payload?.kind === 'closed') {
        setEventsConnected(false)
        load(true)
        return
      }
      if (payload?.kind === 'motion') {
        // 只喂那根指示条。这里以前会顺带 schedule() 重拉详情，采集时相当于每 0.5 秒
        // 解析并重绘一次整份记录，主线程被占满后整个 DSH 窗口都收不到点击。
        const score = motionOf(payload)
        if (score) setMotion({ ...score, at: Date.now() })
        return
      }
      if (['transcript_partial', 'transcript_chunk_done', 'transcript'].includes(payload?.kind)) {
        transcriptOverlayRef.current = patchTranscriptOverlay(transcriptOverlayRef.current, payload)
        flushTranscriptOverlay()
        return
      }
      if (payload?.kind === 'transcript_reset') {
        const emptyOverlay = patchTranscriptOverlay(transcriptOverlayRef.current, payload)
        transcriptOverlayRef.current = emptyOverlay
        setTranscriptOverlay(emptyOverlay)
        setDetail((prev) => prev ? { ...prev, transcript_previews: [] } : prev)
        load(true)
        return
      }
      if (payload?.kind === 'progress') {
        setDetail((prev) => prev ? {
          ...prev,
          live: {
            ...prev.live,
            live_media_time: payload.media_time,
            health: {
              ...(prev.live?.health || {}),
              ...(Number.isFinite(Number(payload.stalled_seconds))
                ? { stalled_seconds: Number(payload.stalled_seconds) } : {})
            }
          }
        } : prev)
        return
      }
      const liveMedia = liveMediaOf(payload)
      if (liveMedia) {
        // 首个分片/预览图已落盘：只补路径，播放器立刻能挂上；重拉整份快照既慢又贵，
        // 25 秒一次的兜底刷新继续留给真正的内容变化。
        setDetail((prev) => withLiveMedia(prev, liveMedia))
        return
      }
      if (payload?.kind === 'phase') {
        setDetail((prev) => prev ? {
          ...prev,
          live: {
            ...prev.live,
            phase: payload.phase,
            phase_text: payload.text,
            phase_progress: payload.progress
          }
        } : prev)
        return
      }
      if (payload?.kind === 'status') {
        setDetail((prev) => prev ? { ...prev, event_status: payload.text || '' } : prev)
        return
      }
      if (payload?.kind === 'screenshot') {
        setDetail((prev) => {
          if (!prev) return prev
          const screenshots = Array.isArray(prev.screenshots) ? prev.screenshots : []
          if (screenshots.some((shot) => shot.id === payload.id)) return prev
          return {
            ...prev,
            screenshots: [...screenshots, { id: payload.id, ts: payload.ts, path: payload.path }].slice(-SHOT_PAGE_SIZE),
            live: prev.live ? { ...prev.live, shot_count: (Number(prev.live.shot_count) || screenshots.length) + 1 } : prev.live
          }
        })
        return
      }
      if (payload?.kind === 'end_prompt') {
        showToast(payload.text || '一段时间没人说话，是否结束采集？', {
          label: '继续记录',
          run: () => { keepGoing(sessionId).then(() => load(true)).catch(() => {}) }
        })
      }
      if (shouldReloadForEvent(payload)) schedule()
      if (['done', 'error', 'cancelled'].includes(payload?.kind)) {
        closed = true
        if (pending) { clearTimeout(pending); pending = null }
        if (payload.kind === 'done') {
          const emptyOverlay = { rows: new Map(), partials: new Map() }
          transcriptOverlayRef.current = emptyOverlay
          setTranscriptOverlay(emptyOverlay)
        }
        load(true)
        source.close()
      }
    }
    source.onopen = () => {
      setEventsConnected(true)
      load(true)
    }
    source.onerror = () => {
      setEventsConnected(false)
      load(true)
    }
    return () => {
      closed = true
      if (pending) clearTimeout(pending)
      source.close()
      if (transcriptOverlayFrameRef.current) {
        cancelAnimationFrame(transcriptOverlayFrameRef.current)
        transcriptOverlayFrameRef.current = 0
      }
    }
  }, [active, recordActive, sessionId, load])

  React.useEffect(() => {
    if (!focus?.nonce) return
    setTab('content')
    if (typeof focus.time === 'number') setPendingSeek(focus.time)
  }, [focus?.nonce])

  // 隐藏视图时记下：补跳只恢复位置，不替用户自动播放；切回后用户的下一次跳转仍照旧播放。
  const pendingSeekAutoplayRef = React.useRef(true)
  React.useEffect(() => {
    if (!active) {
      pendingSeekAutoplayRef.current = false
      return undefined
    }
    if (pendingSeek === null) {
      pendingSeekAutoplayRef.current = true
      return undefined
    }
    let done = false
    let timer = null
    const attempt = () => {
      if (done) return true
      const media = mediaRef.current
      if (!media) return false
      // HLS 直播的 duration 可能是 Infinity：只看元数据是否就绪，不能要求有限时长。
      if (media.readyState < 1) return false
      done = true
      applyMediaSeek(media, pendingSeek, { autoplay: pendingSeekAutoplayRef.current })
      pendingSeekAutoplayRef.current = true
      setPendingSeek(null)
      return true
    }
    if (attempt()) return undefined
    // 播放器可能在下一次详情刷新、首个 HLS 分片就绪或回放文件生成后才挂上：短轮询补跳。
    timer = setInterval(() => {
      if (!attempt()) return
      clearInterval(timer)
      timer = null
    }, 300)
    // 最多等 20 秒就停下，避免播放器一直不出现时空转；下次详情刷新还会重试。
    const stop = setTimeout(() => {
      if (timer) { clearInterval(timer); timer = null }
    }, 20000)
    return () => {
      if (timer) clearInterval(timer)
      clearTimeout(stop)
    }
  }, [pendingSeek, detail, active])

  // 跟读只滚转写列表自己，不能动外层列：以前用 scrollIntoView 会把整列连同播放器一起
  // 滚走，播放器一离开视口，时间轴就点不到了。
  React.useEffect(() => {
    if (!following || tab !== 'content') return
    const list = transcriptRef.current
    const row = list?.querySelector?.('.mc-tr[data-playing="true"]')
    if (!list || !row) return
    const listBox = list.getBoundingClientRect()
    const rowBox = row.getBoundingClientRect()
    const pad = 12
    if (rowBox.top < listBox.top + pad) list.scrollTop += rowBox.top - listBox.top - pad
    else if (rowBox.bottom > listBox.bottom - pad) list.scrollTop += rowBox.bottom - listBox.bottom + pad
  }, [currentTime, following, tab])

  // Keep the copy action in sync with what the reader has selected, so the
  // toolbar can offer「复制所选」instead of copying everything.
  React.useEffect(() => {
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined
    const sync = () => {
      if (!viewActiveRef.current) return
      const next = Boolean(readTranscriptSelection())
      setTranscriptSelected((current) => (current === next ? current : next))
      if (!next) {
        setQuoteSelection(null)
        setQuoteBarPos(null)
      } else {
        // Follow a drag in progress instead of freezing the bar at mouseup.
        setQuoteBarPos(measureQuoteBarPos())
      }
    }
    document.addEventListener('selectionchange', sync)
    return () => document.removeEventListener('selectionchange', sync)
  }, [])

  React.useEffect(() => {
    if (!quoteSelection || typeof window === 'undefined') return undefined
    const update = () => { if (viewActiveRef.current) setQuoteBarPos(measureQuoteBarPos()) }
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [quoteSelection])

  React.useEffect(() => {
    if (tab !== 'content') {
      setTranscriptSelected(false)
      setQuoteSelection(null)
      setQuoteBarPos(null)
    }
  }, [tab])

  React.useEffect(() => {
    if (!active) {
      setFinding(false)
      return undefined
    }
    if (!findOpen) {
      setFindMatches([])
      setFindIndex(0)
      setFinding(false)
      return undefined
    }
    const query = findQuery.trim()
    if (!query) {
      setFindMatches([])
      setFindIndex(0)
      setFinding(false)
      return undefined
    }
    let cancelled = false
    setFinding(true)
    const timer = setTimeout(async () => {
      setFinding(true)
      try {
        const rows = await searchRecord(sessionId, query)
        if (!cancelled) {
          setFindMatches(Array.isArray(rows) ? rows : [])
          setFindIndex(0)
        }
      } catch (failure) {
        if (!cancelled) showToast(failure?.message || String(failure))
      } finally {
        if (!cancelled) setFinding(false)
      }
    }, 260)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [active, findOpen, findQuery, sessionId])

  // 隐藏期间不执行查找跳转（避免异步搜索回来后在后台 seek/play）；切回也不重放。
  React.useEffect(() => {
    if (!viewActiveRef.current) return
    const match = findMatches[findIndex]
    if (match && typeof match.ts === 'number') seek(match.ts)
  }, [findMatches, findIndex])

  useShortcut((event) => {
      const target = event.target
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' || target.isContentEditable)
      const root = document.querySelector('.mc-root')
      const inside = root && target && root.contains(target)
      if (event.key === 'Escape') {
        if (lightbox || findOpen) {
          event.preventDefault()
          if (lightbox) setLightbox(null)
          else withViewTransition(() => setFindOpen(false))
          return true
        }
      }
      // 灯箱里 ⌘C 直接复制当前这张截图：发布会现场大多是「空格放大 → ⌘C → 粘进文档」，
      // 不用再退回右键菜单。这里放在 inside 判定之前，因为灯箱打开时 keydown 可能落在 body 上。
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !typing && event.key.toLowerCase() === 'c' && lightbox?.list?.length) {
        event.preventDefault()
        copyShots([lightbox.list[lightbox.index] || lightbox.list[0]])
        return true
      }
      // The lightbox portals to document.body, so its arrows must not depend
      // on the keydown target being inside .mc-root.
      if (lightbox?.list?.length > 1 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        event.preventDefault()
        const delta = event.key === 'ArrowRight' ? 1 : -1
        setLightbox((current) => current ? {
          ...current,
          index: (current.index + delta + current.list.length) % current.list.length
        } : current)
        return true
      }
      const modifier = event.metaKey || event.ctrlKey
      // ⌘G/⇧⌘G while the find input is focused still steps through matches.
      if (modifier && !event.altKey && event.key.toLowerCase() === 'g' && findOpen && tab === 'content') {
        event.preventDefault()
        stepFind(event.shiftKey ? -1 : 1)
        return true
      }
      if (!inside || typing) return false
      if (modifier && event.altKey && event.key.toLowerCase() === 'i') {
        event.preventDefault()
        withViewTransition(() => setShowInspector((value) => !value))
        return true
      } else if (event.key === ' ' && target.closest('.mc-shots') && selectedShots.size > 0) {
        const first = shots.find((shot) => selectedShots.has(shot.id))
        if (first) {
          event.preventDefault()
          setLightbox({ list: shots.filter((item) => selectedShots.has(item.id)), index: 0 })
          return true
        }
      } else if (event.key === ' ' && !target.closest('button,select,a')) {
        if (!mediaRef.current) return false
        event.preventDefault()
        if (mediaRef.current.paused) {
          mediaRef.current.play?.().catch(() => {})
          showToast('已继续播放')
        } else {
          mediaRef.current.pause?.()
          showToast('已暂停画面')
        }
        return true
      } else if (modifier && event.key.toLowerCase() === 'f') {
        if (tab !== 'content') return false
        event.preventDefault()
        openFind()
        return true
      } else if (modifier && event.key.toLowerCase() === 'g') {
        if (tab !== 'content') return false
        event.preventDefault()
        stepFind(event.shiftKey ? -1 : 1)
        return true
      }
    return false
  }, { order: 30, enabled: active })

  const view = detail || summary || {}
  const kind = view.kind || 'live'
  const speakerTab = (kind === 'meeting' || kind === 'link_video') && Object.keys(detail?.speakers || {}).length > 0
  const info = kindInfo(kind)
  const transcripts = React.useMemo(() => mergeTranscripts(detail, {
    rows: [...transcriptOverlay.rows.values()],
    partials: [...transcriptOverlay.partials.values()]
  }), [detail, transcriptOverlay])
  transcriptsRef.current = transcripts
  const marks = Array.isArray(detail?.marks) ? detail.marks : []
  const quotes = Array.isArray(detail?.quotes) ? detail.quotes : []
  const quotesSignature = quotes.map((quote) => [quote.id, quote.ts, quote.ts_end, quote.scope, quote.text].join(':')).join('|')
  const quoteResolution = React.useMemo(
    () => resolveQuoteHits(quotes, transcripts), [quotesSignature, transcripts])
  const sentenceQuoteByRow = React.useMemo(() => {
    const found = new Map()
    for (const quote of quotes) {
      if (quote.scope !== 'sentence') continue
      const anchor = quoteResolution.anchors.get(quote.id)
      if (anchor && !anchor.missing && anchor.rowIndex !== null && anchor.rowIndex !== undefined) {
        found.set(anchor.rowIndex, quote)
      }
    }
    return found
  }, [quotesSignature, quoteResolution])
  const timelineMarks = React.useMemo(() => [
    ...marks,
    ...quotes.map((quote) => ({
      id: `quote-${quote.id}`, ts: quote.ts, note: quote.text, quote: true
    }))
  ], [marks, quotesSignature])
  const shots = Array.isArray(detail?.screenshots) ? detail.screenshots : []
  // 截图缩略图只挂最近的一批：原图是 1920×1080 的 JPEG，一条长直播能攒上千张。
  const visibleShots = shots.length > shotLimit ? shots.slice(shots.length - shotLimit) : shots
  const hiddenShots = shots.length - visibleShots.length
  const linkJob = detail?.link_job || view.link_job
  const running = detail?.recording || detail?.status === 'recording'
  const queued = detail?.queued || detail?.status === 'queued'
  const canStart = kind === 'live' && !running && !queued && Boolean(detail?.source_url) && !detail?.media_path
  const canResumeLive = kind === 'live' && !running && !queued && Boolean(detail?.source_url)
    && Boolean(detail?.media_path) && detail?.status !== 'processing'
  const reconnects = Array.isArray(detail?.live?.reconnects) ? detail.live.reconnects : []
  // 采集进度与播放位置是两件事：顶部/列表用前者，播放条用后者算落后。
  const captureSeconds = Math.max(0, Number(detail?.live?.live_media_time) || Number(detail?.live?.recording_seconds) || 0)
  const captureStalled = Math.max(0, Number(detail?.live?.health?.stalled_seconds) || 0)
  const canReconnectCapture = running && kind === 'live' && captureStalled >= 30
  const canRetryLink = kind === 'link_video' && linkJob?.job_state === 'error'
  const canCancelLink = kind === 'link_video' && Boolean(linkJob) && linkJob?.job_state !== 'error' && linkJob?.job_state !== 'done'

  const failures = Array.isArray(detail?.asr_failures) ? detail.asr_failures : []
  const missingCount = failures.length
  const doneCount = Array.isArray(detail?.transcripts) ? detail.transcripts.length : 0
  const missingSeconds = React.useMemo(
    () => failures.reduce((total, row) => {
      const start = Number(row?.start)
      const end = Number(row?.end)
      return Number.isFinite(start) && Number.isFinite(end) && end > start ? total + (end - start) : total
    }, 0),
    [failures]
  )
  const missingRanges = React.useMemo(() => mergeMissingRanges(failures), [failures])
  const failureReason = missingCount === 0 ? ''
    : failures.every((row) => /429/.test(String(row?.error || ''))) ? t('detail.partialReason429')
      : failures.some((row) => /网络|连接|VPN|network/i.test(String(row?.error || ''))) ? t('detail.partialReasonNetwork')
        : t('detail.partialReasonGeneric')
  // A record with failed chunks is usable but incomplete: keep the entry at hand
  // instead of hiding it behind the inspector or a generic "error" notice.
  const partial = Boolean(!recordActive && detail?.media_path && missingCount > 0)
  const untranscribed = Boolean(!recordActive && detail?.media_path && missingCount === 0 && doneCount === 0
    && ['pending', 'error', 'cancelled'].includes(detail?.status))

  const notices = []
  if (queued) {
    notices.push({ tone: 'warn', text: `排队第 ${detail?.queue_position || view.queue_position || 1} 位 · 轮到后自动处理` })
  }
  if (running && kind === 'live' && captureStalled >= 15) {
    notices.push({
      tone: 'warn',
      text: `采集已 ${Math.round(captureStalled)} 秒没有收到新画面${captureStalled >= 30 ? '，可点右上角「重连采集」' : '，超过 30 秒可手动重连；录制与已保存内容不受影响'}`
    })
  }
  if (linkJob && !['done'].includes(linkJob.job_state)) {
    const stateLabels = {
      queued: '等待处理', waiting_for_slot: '等待处理', preparing: '正在准备下载',
      downloading: '正在下载视频', transcribing: '正在转写', finalizing: '正在整理',
      fallback_recording: '正在内录', cancelled: '已取消', error: '处理失败'
    }
    const label = stateLabels[linkJob.job_state] || linkJob.job_state
    const detailText = linkJob.job_state === 'downloading' && linkJob.downloaded_bytes
      ? ` · ${Math.round((linkJob.download_progress || 0) * 100)}%`
      : linkJob.job_state === 'error' && linkJob.error_message
        ? ` · ${linkJob.error_message}`
      : ''
    notices.push({ tone: linkJob.job_state === 'error' ? 'error' : 'info', text: `${label}${detailText}` })
  }
  if (detail?.diarize_error && detail?.status === 'done' && !recordActive) {
    notices.push({ tone: 'warn', text: `未区分说话人：${detail.diarize_error}` })
  }
  if (detail?.error && detail?.status === 'error' && !partial && !detail?.link_error && linkJob?.error_code !== 'login_required') {
    notices.push({ tone: 'error', text: detail.error })
  }
  if (detail?.status === 'cancelled' && !partial) {
    notices.push({ tone: 'muted', text: '处理已取消，已保留已有内容' })
  }
  if (untranscribed) {
    notices.push({
      tone: 'info',
      text: t('detail.noTranscriptText'),
      action: { label: t('detail.startTranscribe'), run: confirmStart }
    })
  }
  const loginFailure = (() => {
    const stored = detail?.link_error
    if (stored && stored.status === 'login_required') {
      return { ...stored, message: stored.message || detail?.error || '需要登录后才能继续' }
    }
    if (linkJob?.error_code === 'login_required') {
      return {
        status: 'login_required',
        platform: detail?.platform || '',
        message: detail?.error || '需要登录后才能继续',
        action: null
      }
    }
    return null
  })()

  function applyMediaSeek(media, seconds, { quiet = false, autoplay = true } = {}) {
    if (!media) return false
    let target = Math.max(0, Number(seconds) || 0)
    let clamped = ''
    const durationKnown = Number.isFinite(media.duration) && media.duration > 0
    // 点播（本地 MP4/音频）的 seekable 会随缓冲进度变化，不能拿它当整段时长：
    // 否则刚打开视频、只缓冲了几秒时，点时间轴中后段会被当成“超出可播放范围”
    // 钳回开头，看起来就像重头播放。点播只按时长钳；直播回放才按 seekable 窗口钳。
    const liveWindow = Boolean(detail?.recording) || !durationKnown
    try {
      if (liveWindow) {
        const ranges = media.seekable
        if (ranges && ranges.length) {
          const start = Number(ranges.start(0))
          const end = Number(ranges.end(ranges.length - 1))
          if (Number.isFinite(start) && target < start - 0.3) {
            target = start
            clamped = '直播回放只保留了最近一段，已跳到最早可回放的位置'
          } else if (Number.isFinite(end) && target > end - 0.2) {
            target = Math.max(start, end - 0.3)
            clamped = '这个时间点还没有可播放的内容，已跳到可播放的末尾'
          }
        }
      } else if (target > media.duration - 0.2) {
        target = Math.max(0, media.duration - 0.3)
        clamped = '这个时间点超出媒体长度，已跳到末尾'
      }
      media.currentTime = target
    } catch {
      if (!quiet) showToast('当前播放器无法跳到这个时间点，可以先暂停再试，或导出媒体后本地播放')
      return false
    }
    if (autoplay) media.play?.().catch(() => {})
    if (clamped && !quiet) showToast(clamped)
    return true
  }

  function seek(seconds) {
    const target = Math.max(0, Number(seconds) || 0)
    const media = mediaRef.current
    if (!media) {
      // 直播刚开始时播放器还没挂上（首个分片要等关键帧），采集中的记录仍会补跳。
      const waitingForPlayer = Boolean(detail?.recording || detail?.processing || detail?.queued
        || ['recording', 'processing', 'queued'].includes(detail?.status))
      const hasMedia = Boolean(detail?.media_path || detail?.live_hls_path)
      if (!hasMedia && !waitingForPlayer) {
        showToast('这条记录没有可播放的媒体文件，无法跳到对应时间点')
        return
      }
      // 详情还没加载完或播放器正在准备：先记住目标，播放器一就绪就补跳。
      setPendingSeek(target)
      showToast(hasMedia ? '播放器正在准备，稍后会自动跳到这个时间点'
        : '直播流还没连上，连上后会自动跳到这个时间点')
      return
    }
    if (media.readyState < 1) {
      setPendingSeek(target)
      showToast('播放器正在准备，稍后会自动跳到这个时间点')
      return
    }
    applyMediaSeek(media, target)
  }

  function clampStageRatio(value) {
    if (!Number.isFinite(value)) return 0.66
    return Math.min(0.8, Math.max(0.3, value))
  }

  function startStageResize(event) {
    if (!stageFullscreen) return
    const splitter = event.currentTarget
    const stage = splitter?.closest?.('.mc-main-col')
    if (!stage) return
    event.preventDefault()
    try { splitter.focus?.({ preventScroll: true }) } catch {}
    const side = stageLayout === 'side'
    const rect = stage.getBoundingClientRect()
    const total = side ? rect.width : rect.height
    if (!total) return
    const apply = (pointerEvent) => {
      const offset = side
        ? pointerEvent.clientX - rect.left
        : pointerEvent.clientY - rect.top
      setStageRatio(clampStageRatio(offset / total))
    }
    apply(event)
    setStageResizing(true)
    try { splitter.setPointerCapture(event.pointerId) } catch {}
    document.body?.classList?.add(side ? 'mc-stage-resizing-side' : 'mc-stage-resizing-stack')
    const stop = () => {
      splitter.removeEventListener('pointermove', apply)
      splitter.removeEventListener('pointerup', stop)
      splitter.removeEventListener('pointercancel', stop)
      document.body?.classList?.remove('mc-stage-resizing-side', 'mc-stage-resizing-stack')
      setStageResizing(false)
      try { splitter.releasePointerCapture(event.pointerId) } catch {}
    }
    splitter.addEventListener('pointermove', apply)
    splitter.addEventListener('pointerup', stop)
    splitter.addEventListener('pointercancel', stop)
  }

  function nudgeStageRatio(delta) {
    setStageRatio((value) => clampStageRatio(value + delta))
  }

  function toggleStageFullscreen() {
    const media = mediaRef.current
    // 全屏分屏：把播放器所在的整列（含视频、时间轴和转写）一起放进全屏，
    // 由 CSS 排成左侧视频、右侧转写；只放大视频会让整屏只剩下黑边。
    const target = media?.closest?.('.mc-main-col') || media?.closest?.('.mc-media') || media
    if (!target) return
    if (document.fullscreenElement === target) {
      document.exitFullscreen?.().catch?.(() => {})
      return
    }
    target.requestFullscreen?.().catch?.(() => {})
  }

  function showToast(text, action = null) {
    notify.info(String(text || ''), {
      duration: 6000,
      action: action ? { label: action.label, onClick: action.run } : undefined
    })
  }

  // The transcript is a reading surface first: dragging across rows must select
  // real text, so selection helpers run against the list element and never
  // depend on the surrounding app.
  function readTranscriptSelection() {
    const list = transcriptRef.current
    if (!list || typeof window === 'undefined' || typeof window.getSelection !== 'function') return ''
    let selection = null
    try { selection = window.getSelection() } catch { return '' }
    if (!selection || selection.isCollapsed || !selection.rangeCount) return ''
    let container = null
    try { container = selection.getRangeAt(0).commonAncestorContainer } catch { return '' }
    if (!container || !list.contains(container)) return ''
    return String(selection.toString() || '').replace(/\u00a0/g, ' ').trim()
  }

  // 金句选区：只取 .mc-tr-text 里的正文文本节点，排除时间码、发言人标签和行尾按钮。
  // 跨行时按行分段，最后合成一条 quote（ts=首行 start，ts_end=末行 end，scope=fragment）。
  function readQuoteSelectionDraft() {
    const list = transcriptRef.current
    if (!list || typeof window === 'undefined' || typeof window.getSelection !== 'function') return null
    let selection = null
    try { selection = window.getSelection() } catch { return null }
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null
    let range = null
    try { range = selection.getRangeAt(0) } catch { return null }
    let container = range.commonAncestorContainer
    if (container && container.nodeType !== 1) container = container.parentElement
    if (!container || !list.contains(container)) return null
    const rowEls = Array.from(list.querySelectorAll('.mc-tr'))
    const touched = rowEls.filter((el) => {
      try { return range.intersectsNode(el) } catch { return false }
    })
    if (!touched.length) return null
    const parts = []
    for (const el of touched) {
      const box = el.querySelector('.mc-tr-text')
      if (!box) continue
      const walker = document.createTreeWalker(box, 4) // NodeFilter.SHOW_TEXT
      const chunks = []
      let node = walker.nextNode()
      while (node) {
        const speaker = node.parentElement?.closest?.('.mc-tr-speaker')
        let intersects = false
        try { intersects = range.intersectsNode(node) } catch {}
        if (!speaker && intersects) {
          let start = 0
          let end = node.nodeValue.length
          if (node === range.startContainer) start = range.startOffset
          if (node === range.endContainer) end = range.endOffset
          if (end > start) chunks.push(node.nodeValue.slice(start, end))
        }
        node = walker.nextNode()
      }
      const text = normalizeQuoteText(chunks.join(''))
      if (!text) continue
      const index = Number(el.dataset.index)
      const row = transcriptsRef.current[index] || null
      if (row) parts.push({ text, row })
    }
    if (!parts.length) return null
    const first = parts[0]
    const last = parts[parts.length - 1]
    const text = normalizeQuoteText(parts.map((part) => part.text).join(' '))
    if (!text) return null
    const firstText = normalizeQuoteText(first.row.text)
    const lastText = normalizeQuoteText(last.row.text)
    const scope = parts.length === 1 && text === firstText ? 'sentence' : 'fragment'
    const at = firstText.indexOf(first.text)
    const before = at > 0 ? firstText.slice(Math.max(0, at - 48), at) : ''
    const lastAt = lastText.lastIndexOf(last.text)
    const after = lastAt >= 0 ? lastText.slice(lastAt + last.text.length, lastAt + last.text.length + 48) : ''
    return {
      ts: Number(first.row.start) || 0,
      ts_end: Number(last.row.end) || Number(last.row.start) || 0,
      text, before, after, scope
    }
  }

  function measureQuoteBarPos() {
    try {
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed || !selection.rangeCount) return null
      const range = selection.getRangeAt(0)
      const rect = range.getBoundingClientRect()
      if (!rect || (!rect.width && !rect.height)) return null
      const height = window.innerHeight || 800
      if (rect.bottom < 0 || rect.top > height) return null
      const viewport = window.innerWidth || 1200
      // 优先放在选区右侧（不盖住上一行）；右边放不下才回到选区上方。
      let left = rect.right + 8
      try {
        // 选区若止于句中，再量一下同一行剩下的文字，浮条放到整行末尾。
        const endNode = range.endContainer
        const endEl = endNode.nodeType === 1 ? endNode : endNode.parentElement
        const textEl = endEl?.closest?.('.mc-tr')?.querySelector('.mc-tr-text')
        if (textEl) {
          const rest = document.createRange()
          rest.setStart(range.endContainer, range.endOffset)
          rest.setEnd(textEl, textEl.childNodes.length)
          const restRect = rest.getBoundingClientRect()
          if (restRect.width > 0 && Math.abs(restRect.top - rect.top) < 4) left = restRect.right + 8
        }
      } catch {}
      if (left + 140 <= viewport - 8) {
        return { left: Math.round(left), top: Math.max(8, Math.round(rect.top - 2)) }
      }
      return {
        left: Math.max(8, Math.min(viewport - 250, Math.round(rect.left))),
        top: Math.max(8, Math.round(rect.top - 40))
      }
    } catch {
      return null
    }
  }

  function captureQuoteSelection() {
    const draft = readQuoteSelectionDraft()
    if (!draft) {
      setQuoteSelection(null)
      setQuoteBarPos(null)
      return
    }
    setQuoteSelection(draft)
    setQuoteBarPos(measureQuoteBarPos())
  }

  function sortQuotes(list) {
    return [...list].sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0))
  }

  function putQuote(quote, { duplicate = false, fromSelection = false } = {}) {
    if (!quote || quote.id === undefined) return
    setDetail((prev) => {
      if (!prev) return prev
      const current = Array.isArray(prev.quotes) ? prev.quotes : []
      if (current.some((item) => item.id === quote.id)) return prev
      return { ...prev, quotes: sortQuotes([...current, quote]) }
    })
    if (duplicate) {
      showToast('这句已经收藏过')
    } else {
      showToast(`${fromSelection ? '已收藏所选' : '已收藏金句'} · ${clock(quote.ts)}`, {
        label: '查看',
        run: () => withViewTransition(() => { setShowInspector(true); setInspector('quotes') })
      })
    }
    try { window.getSelection?.()?.removeAllRanges?.() } catch {}
    setQuoteSelection(null)
    setQuoteBarPos(null)
    setTranscriptSelected(false)
  }

  async function addQuoteDraft(draft, options = {}) {
    if (!draft || quoteBusy) return
    const text = normalizeQuoteText(draft.text)
    if (!text) return
    if (text.length > 500) {
      showToast('一次最多收藏 500 字')
      return
    }
    setQuoteBusy(true)
    try {
      const result = await addQuote(sessionId, {
        ts: Number(draft.ts) || 0,
        ts_end: Math.max(Number(draft.ts) || 0, Number(draft.ts_end) || 0),
        text,
        before: draft.before || '',
        after: draft.after || '',
        scope: draft.scope === 'sentence' ? 'sentence' : 'fragment'
      })
      const quote = result?.quote || result
      putQuote(quote, { duplicate: Boolean(result?.duplicate), fromSelection: draft.scope !== 'sentence' })
      onChanged?.()
      load(true)
    } catch (failure) {
      showToast(failure?.message || '收藏失败')
    } finally {
      setQuoteBusy(false)
    }
  }

  async function restoreQuote(quote) {
    if (!quote || quoteBusy) return
    setQuoteBusy(true)
    try {
      const result = await addQuote(sessionId, {
        ts: quote.ts, ts_end: quote.ts_end, text: quote.text,
        before: quote.before || '', after: quote.after || '', scope: quote.scope || 'sentence'
      })
      putQuote(result?.quote || result, { duplicate: Boolean(result?.duplicate) })
      onChanged?.()
      load(true)
    } catch (failure) {
      showToast(failure?.message || '恢复收藏失败')
    } finally {
      setQuoteBusy(false)
    }
  }

  async function removeQuote(quote) {
    if (!quote || quoteBusy) return
    setQuoteBusy(true)
    setDetail((prev) => prev ? { ...prev, quotes: (prev.quotes || []).filter((item) => item.id !== quote.id) } : prev)
    try {
      await deleteQuote(quote.id)
      onChanged?.()
      showToast(`已取消收藏 · ${clock(quote.ts)}`, { label: '撤销', run: () => restoreQuote(quote) })
      load(true)
    } catch (failure) {
      setDetail((prev) => prev ? { ...prev, quotes: sortQuotes([...(prev.quotes || []), quote]) } : prev)
      showToast(failure?.message || '取消收藏失败')
    } finally {
      setQuoteBusy(false)
    }
  }

  function toggleSentenceQuote(row, index) {
    const existing = sentenceQuoteByRow.get(index)
    if (existing) return removeQuote(existing)
    return addQuoteDraft(quoteFromRow(row))
  }

  function quoteSelected() {
    const draft = readQuoteSelectionDraft() || quoteSelection
    return addQuoteDraft(draft, { fromSelection: true })
  }

  function jumpToQuote(quote) {
    seek(quote.ts)
    setFollowing(false)
    const anchor = quoteResolution.anchors.get(quote.id)
    const index = anchor?.rowIndex
    const list = transcriptRef.current
    if (!list || index === null || index === undefined) return
    const row = list.querySelectorAll('.mc-tr')[index]
    if (!row) return
    const listBox = list.getBoundingClientRect()
    const rowBox = row.getBoundingClientRect()
    list.scrollTop += (rowBox.top + rowBox.height / 2) - (listBox.top + listBox.height / 2)
    row.classList.add('mc-quote-flash')
    setTimeout(() => { try { row.classList.remove('mc-quote-flash') } catch {} }, 900)
  }

  function selectTranscriptAll() {
    const list = transcriptRef.current
    if (!list || typeof window === 'undefined' || typeof window.getSelection !== 'function'
      || typeof document === 'undefined' || typeof document.createRange !== 'function') return
    try {
      const selection = window.getSelection()
      const range = document.createRange()
      range.selectNodeContents(list)
      selection.removeAllRanges()
      selection.addRange(range)
      setFollowing(false)
      setTranscriptSelected(true)
    } catch {}
  }

  async function copyTranscriptText(text, message) {
    if (!text) return
    try {
      await copyText(text)
      showToast(message)
    } catch (failure) {
      showToast(failure?.message || '复制失败')
    }
  }

  async function copyTranscript(scope = 'auto') {
    const selected = scope === 'all' ? '' : readTranscriptSelection()
    const text = selected || transcriptText(transcripts, detail)
    const message = selected ? '已复制所选转写' : `已复制全部转写（${transcripts.length} 条）`
    return copyTranscriptText(text, message)
  }

  function copyTranscriptRow(row) {
    return copyTranscriptText(transcriptLine(row, detail), '已复制这段转写')
  }

  function copyTranscriptTime(row) {
    return copyTranscriptText(`[${clock(row.start)}]`, '已复制时间码')
  }

  function transcriptMenu(row, index = -1) {
    // Read the selection while the menu opens: clicking a menu item collapses
    // the document selection before its click handler runs.
    const selected = readTranscriptSelection()
    const selectedDraft = selected ? readQuoteSelectionDraft() : null
    const sentenceQuote = index >= 0 ? sentenceQuoteByRow.get(index) : null
    return [
      ...(selectedDraft
        ? [{ id: 'quote-selection', label: '收藏所选', onSelect: () => addQuoteDraft(selectedDraft) }]
        : []),
      ...(selected
        ? [
          { id: 'copy-selection', label: '复制所选', hint: '⌘C', onSelect: () => copyTranscriptText(selected, '已复制所选转写') }
        ]
        : []),
      { id: 'quote-row', label: sentenceQuote ? '取消收藏这句' : '收藏这句',
        onSelect: () => toggleSentenceQuote(row, index) },
      { id: 'copy-row', label: '复制这段', onSelect: () => copyTranscriptRow(row) },
      { id: 'copy-time', label: '复制时间码', onSelect: () => copyTranscriptTime(row) },
      { separator: true },
      { id: 'copy-all', label: '复制全部转写', onSelect: () => copyTranscript('all') },
      { id: 'select-all', label: '全选转写', hint: '⌘A', onSelect: selectTranscriptAll },
      { separator: true },
      { id: 'jump', label: `跳转到 ${clock(row.start)}`, onSelect: () => seek(row.start) }
    ]
  }

  // 转写行是 memo 组件，拿到的回调必须恒定；这里每次渲染把最新的实现塞进 ref。
  seekRef.current = seek
  transcriptMenuRef.current = (event, row, index) => openMenu(event, transcriptMenu(row, index))
  readSelectionRef.current = readTranscriptSelection
  quoteActionRef.current = toggleSentenceQuote

  async function saveTitle() {
    const title = titleDraft.trim()
    if (!title || title === view.title) { setEditingTitle(false); return }
    try {
      await renameSession(sessionId, title)
      setEditingTitle(false)
      await load(true)
      onChanged?.()
    } catch (failure) {
      showToast(failure?.message || String(failure))
    }
  }

  async function makeDuplicate() {
    try {
      const created = await duplicateSession(sessionId)
      onCreated?.(created.id)
      showToast(`已创建副本：${created.title}`)
    } catch (failure) {
      showToast(failure?.message || String(failure))
    }
  }

  function removeRecord() {
    askConfirm({
      title: t('detail.delete'),
      body: t('detail.deleteBody'),
      label: t('detail.delete'),
      run: async () => {
        try {
          await deleteSession(sessionId)
          showToast(t('detail.deleted'))
          onDeleted?.()
        } catch (failure) {
          showToast(failure?.message || String(failure))
        }
      }
    })
  }

  function stepFind(step) {
    if (findMatches.length === 0) return
    const next = (findIndex + step + findMatches.length) % findMatches.length
    setFindIndex(next)
  }

  function openFind() {
    withViewTransition(() => {
      setTab('content')
      setFindOpen(true)
    })
  }

  async function act(label, operation, message) {
    setActionBusy(label)
    try {
      await operation()
      await load(true)
      if (message) showToast(message)
    } catch (failure) {
      showToast(failure?.message || String(failure))
    } finally {
      setActionBusy('')
    }
  }

  function askConfirm(options) {
    setConfirm(options)
  }

  function confirmStart() {
    askConfirm({
      title: t('detail.startTranscribeTitle'),
      body: t('detail.startTranscribeBody').replace('{time}', view.duration ? duration(view.duration) : '整条'),
      label: t('detail.startTranscribe'),
      run: () => act('start-transcribe', () => retranscribeSession(sessionId, { resume: false }),
        t('detail.startTranscribeStarted'))
    })
  }

  function confirmResume() {
    if (!missingCount) return
    const body = doneCount > 0
      ? t('detail.fillMissingBody')
        .replace('{count}', String(missingCount))
        .replace('{time}', duration(missingSeconds))
        .replace('{done}', String(doneCount))
      : t('detail.fillMissingBodyAll')
        .replace('{count}', String(missingCount))
        .replace('{time}', duration(missingSeconds))
    askConfirm({
      title: t('detail.fillMissingTitle'),
      body,
      label: t('detail.fillMissingStart'),
      run: () => act('retranscribe', () => retranscribeSession(sessionId), t('detail.fillMissingStarted'))
    })
  }

  function confirmRestart() {
    askConfirm({
      title: t('detail.restart'),
      body: t('detail.restartBody').replace('{time}', view.duration ? duration(view.duration) : '整条'),
      label: t('detail.restart'),
      run: () => act('restart-transcribe', () => retranscribeSession(sessionId, { resume: false }),
        t('detail.restartStarted'))
    })
  }

  async function openExport() {
    if (exporting) return
    setExporting(true)
    const toastId = notify.loading('正在准备导出…')
    try {
      const result = await exportMarkdown(sessionId)
      notify.dismiss(toastId)
      setExportData(result)
    } catch (failure) {
      notify.dismiss(toastId)
      showToast(failure?.message || String(failure))
    } finally {
      setExporting(false)
    }
  }

  function downloadMarkdown() {
    const text = exportData?.markdown || ''
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${(view.title || 'meetclip').replace(/[\\/:*?"<>|]/g, '_')}.md`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function copyLiveLink() {
    if (!view.source_url) return
    try {
      await copyText(view.source_url)
      showToast('已复制直播链接')
    } catch (failure) {
      showToast(failure?.message || '复制失败')
    }
  }

  async function revealRecordDir() {
    try {
      await revealRecord(sessionId)
      showToast('已在 Finder 中显示记录目录')
    } catch (failure) {
      showToast(failure?.message || '无法在 Finder 中显示')
    }
  }

  function selectShot(shot, event) {
    const next = new Set(selectedShots)
    if (event.metaKey || event.ctrlKey) {
      if (next.has(shot.id)) next.delete(shot.id)
      else next.add(shot.id)
    } else {
      next.clear()
      next.add(shot.id)
    }
    setSelectedShots(next)
  }

  function shotList(shot) {
    return selectedShots.has(shot.id) && selectedShots.size > 0
      ? shots.filter((item) => selectedShots.has(item.id))
      : [shot]
  }

  async function copyShots(list) {
    if (!list.length) return
    try {
      if (list.length === 1) {
        // 截图按 JPEG 落盘，而剪贴板只收 PNG：copyImageFromUrl 负责转码后再写。
        await copyImageFromUrl(fileUrl(sessionId, list[0].path))
        showToast('已复制截图')
      } else {
        await copyText(list.map((shot) => fileUrl(sessionId, shot.path)).join('\n'))
        showToast(`已复制 ${list.length} 张截图的链接`)
      }
    } catch (failure) {
      showToast(failure?.message || '复制截图失败')
    }
  }

  async function copyShotTimes(list) {
    try {
      await copyText(list.map((shot) => `[${clock(shot.ts)}]`).join('\n'))
      showToast('已复制时间码')
    } catch (failure) {
      showToast(failure?.message || '复制失败')
    }
  }

  function downloadShots(list) {
    list.forEach((shot, index) => {
      setTimeout(() => {
        const link = document.createElement('a')
        link.href = fileUrl(sessionId, shot.path)
        link.download = `shot-${shot.ts}.jpg`
        document.body.appendChild(link)
        link.click()
        link.remove()
      }, index * 120)
    })
  }

  function shotMenu(shot) {
    const list = shotList(shot)
    return [
      {
        id: 'preview',
        label: list.length > 1 ? `预览 ${list.length} 张（空格）` : '预览（空格）',
        onSelect: () => setLightbox({ list, index: 0 })
      },
      { separator: true },
      {
        id: 'copy',
        label: list.length > 1 ? `复制 ${list.length} 张截图的链接` : '复制图片',
        onSelect: () => copyShots(list)
      },
      { id: 'copyTime', label: '复制时间码', onSelect: () => copyShotTimes(list) },
      { id: 'jump', label: `跳转到 ${clock(list[0].ts)}`, onSelect: () => seek(list[0].ts) },
      { id: 'download', label: list.length > 1 ? `下载 ${list.length} 张` : '下载图片', onSelect: () => downloadShots(list) },
      { separator: true },
      { id: 'reveal', label: '在 Finder 中显示记录目录', onSelect: revealRecordDir }
    ]
  }

  function speakerMenu(speaker, speakers, actions) {
    return [
      { id: 'rename', label: '重命名…', onSelect: actions.rename },
      {
        id: 'merge',
        label: '合并到',
        submenu: speakers.filter((item) => item.key !== speaker.key).map((item) => ({
          id: item.key,
          label: item.name,
          onSelect: () => actions.merge(item.key)
        }))
      }
    ]
  }

  const moreMenuItems = [
    ...(!recordActive && partial ? [
      { id: 'fill-missing', type: 'item', label: t('detail.fillMissingMenu').replace('{count}', String(missingCount)), onSelect: confirmResume },
      { id: 'sep-missing', type: 'separator' }
    ] : []),
    { id: 'export', type: 'item', label: exporting ? t('status.loading') : '导出 Markdown / 字幕 / Word…', disabled: exporting, onSelect: openExport },
    { id: 'find', type: 'item', label: t('detail.find'), onSelect: openFind },
    { id: 'refresh', type: 'item', label: t('common.refresh'), onSelect: () => load(false) },
    { id: 'sep-top', type: 'separator' },
    { id: 'rename', type: 'item', label: t('detail.rename'), onSelect: () => { setTitleDraft(view.title || ''); setEditingTitle(true) } },
    { id: 'duplicate', type: 'item', label: t('detail.duplicate'), disabled: kind === 'link_video' || recordActive, onSelect: makeDuplicate },
    ...(canResumeLive ? [{
      id: 'resume', type: 'item', label: '继续录制…', disabled: Boolean(actionBusy),
      onSelect: () => askConfirm({
        title: '继续录制',
        body: '新录的内容会接在这条记录已有媒体后面，结束时自动拼接，不新建记录；断档时间会写进笔记。',
        label: '继续录制',
        run: () => act('resume', () => resumeSession(sessionId), '已开始继续录制')
      })
    }] : []),
    ...(view.source_url ? [{ id: 'copy-live', type: 'item', label: '复制直播链接', onSelect: copyLiveLink }] : []),
    { id: 'reveal', type: 'item', label: '在 Finder 中显示', onSelect: revealRecordDir },
    ...(!recordActive && detail?.media_path ? [
      { id: 'sep-restart', type: 'separator' },
      { id: 'restart', type: 'item', label: `${t('detail.restart')}…`, onSelect: confirmRestart }
    ] : []),
    { id: 'sep-bottom', type: 'separator' },
    { id: 'delete', type: 'item', label: t('detail.delete'), danger: true, onSelect: removeRecord }
  ]

  const hardError = Boolean(error) && !detail && !loading

  return (
    <div className="mc-detail" tabIndex={0}>
      <header className="mc-detail-head">
        <div className="mc-detail-title-wrap">
          <div className="mc-detail-title-row">
            <span className={`mc-kind-badge mc-kind-${info.tone}`}>{t(`kind.${kind}`)}</span>
            {editingTitle ? (
              <input className="mc-input mc-title-input" autoFocus value={titleDraft}
                onChange={(event) => setTitleDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') { event.preventDefault(); saveTitle() }
                  if (event.key === 'Escape') setEditingTitle(false)
                }}
                onBlur={saveTitle} />
            ) : (
              <h2 className="mc-detail-title" title={view.title}
                onDoubleClick={() => { setTitleDraft(view.title || ''); setEditingTitle(true) }}>
                {view.title || view.id}
              </h2>
            )}
          </div>
          <div className="mc-detail-meta">
            <span data-partial={partial ? 'true' : undefined}>
              {partial ? t('status.partial') : t(`status.${view.status || 'pending'}`)}
            </span>
            {view.duration ? <span>{duration(view.duration)}</span> : null}
            <span>{dateTime(view.started_at || view.created_at)}</span>
            {view.queue_position ? <span>{t('list.queue').replace('{n}', String(view.queue_position))}</span> : null}
            {view.source_url ? <a href={view.source_url} target="_blank" rel="noreferrer noopener">{t('detail.source')}</a> : null}
            {running ? (
              <span className="mc-live-capsule" title="已录时长（来自后端采集进度；播放位置见播放条）">
                <span className="mc-live-dot" /> 已录 {clock(captureSeconds)}
                {shots.length ? ` · ${shots.length} 张截图` : ''}
                {detail?.stream_quality ? ` · ${detail.stream_quality}` : ''}
              </span>
            ) : null}
            {running && reconnects.length ? (
              <span className="mc-live-capsule" title="直播流中断后已自动连回来，仍是同一条记录">
                已自动续录 {reconnects.length} 次
              </span>
            ) : null}
          </div>
        </div>
        <div className="mc-detail-actions">
          {canReconnectCapture ? (
            <button type="button" className="mc-button mc-button-small" disabled={Boolean(actionBusy)}
              title="采集连续 30 秒没有新画面时才出现：立刻换一条流接着录（仍是同一条记录）；只修录制，不影响播放器"
              onClick={() => act('reconnect', () => reconnectSession(sessionId), '已请求重连采集，几秒后会继续录制')}>
              {actionBusy === 'reconnect' ? '重连中…' : '重连采集'}
            </button>
          ) : null}
          {running ? (
            <button type="button" className="mc-button mc-button-small" data-variant="stop" disabled={Boolean(actionBusy)}
              onClick={() => askConfirm({
                title: t('detail.stop'),
                body: t('detail.stopConfirm'),
                label: t('detail.stop'),
                danger: true,
                run: () => act('stop', () => stopSession(sessionId))
              })}>{t('detail.stop')}</button>
          ) : null}
          {queued ? (
            <button type="button" className="mc-button mc-button-small" data-variant="primary" disabled={Boolean(actionBusy)}
              onClick={() => askConfirm({
                title: t('detail.cancelQueue'),
                body: t('detail.cancelConfirm'),
                label: t('detail.cancelQueue'),
                run: () => act('cancel', () => cancelSession(sessionId))
              })}>{t('detail.cancelQueue')}</button>
          ) : null}
          {canStart ? (
            <button type="button" className="mc-button mc-button-small" data-variant="primary" disabled={Boolean(actionBusy)}
              onClick={() => act('start', () => startSession(sessionId), t('status.recording'))}>{t('detail.start')}</button>
          ) : null}
          {canRetryLink ? (
            <>
              <button type="button" className="mc-button mc-button-small" data-variant="primary" disabled={Boolean(actionBusy)}
                onClick={() => act('retry', () => retryLink(sessionId))}>{t('detail.retry')}</button>
              <button type="button" className="mc-button mc-button-small" onClick={() => setCaptureOpen(true)}>内录</button>
            </>
          ) : null}
          {canCancelLink ? (
            <button type="button" className="mc-button mc-button-small" disabled={Boolean(actionBusy)}
              onClick={() => act('cancel', () => cancelLink(sessionId))}>{t('new.cancel')}</button>
          ) : null}
          {untranscribed ? (
            <button type="button" className="mc-button mc-button-small" data-variant="primary" disabled={Boolean(actionBusy)}
              onClick={confirmStart}>
              {actionBusy === 'start-transcribe' ? t('status.processing') : t('detail.startTranscribe')}
            </button>
          ) : null}
          <div className="mc-more">
            <Menu
              label={t('detail.more')}
              align="end"
              trigger={<button type="button" className="mc-button mc-button-small" disabled={exporting}>{t('detail.more')}</button>}
              items={moreMenuItems}
            />
          </div>
          <button type="button" className="mc-icon-button" onClick={() => withViewTransition(() => setShowInspector((value) => !value))}
            aria-label={showInspector ? '隐藏检查器' : '显示检查器'} title={showInspector ? '隐藏检查器（⌥⌘I）' : '显示检查器（⌥⌘I）'}>▤</button>
        </div>
      </header>

      <Presence open={Boolean(error && detail)} duration={240}>
        {error && detail ? (
          <FoldBlock>
            <div className="mc-detail-error" role="alert">
              <strong>{t('detail.error')}</strong>
              <span>{error}</span>
              {backendStopped ? <button type="button" className="mc-button mc-button-small" onClick={onBackendRefresh}>{t('list.startEngine')}</button> : null}
            </div>
          </FoldBlock>
        ) : null}
      </Presence>

      {partial ? (
        <section className="mc-partial" aria-label={t('detail.partialTitle').replace('{count}', String(missingCount))}>
          <div className="mc-partial-copy">
            <strong>{t('detail.partialTitle').replace('{count}', String(missingCount))}</strong>
            <span>
              {t('detail.partialBody')
                .replace('{time}', duration(missingSeconds))
                .replace('{done}', String(doneCount))
                .replace('{reason}', failureReason)}
            </span>
          </div>
          <div className="mc-partial-actions">
            <button type="button" className="mc-button mc-button-small" data-variant="primary"
              disabled={Boolean(actionBusy)} onClick={confirmResume}>
              {actionBusy === 'retranscribe' ? t('status.processing') : t('detail.fillMissing')}
            </button>
            <button type="button" className="mc-button mc-button-small"
              aria-expanded={showGaps} onClick={() => withViewTransition(() => setShowGaps((value) => !value))}>
              {showGaps
                ? t('detail.gapsHide')
                : t('detail.gapsShow').replace('{count}', String(missingRanges.length))}
            </button>
          </div>
          <Presence open={showGaps} duration={170}>
            {showGaps ? <GapList t={t} ranges={missingRanges} onSeek={seek} /> : null}
          </Presence>
        </section>
      ) : null}

      {notices.length ? (
        <div className="mc-notices">
          {notices.map((notice, index) => (
            <div key={index} className="mc-notice" data-tone={notice.tone}>
              <span>{notice.text}</span>
              {notice.action ? (
                <button type="button" className="mc-button mc-button-small" disabled={Boolean(actionBusy)}
                  onClick={notice.action.run}>{notice.action.label}</button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {loginFailure ? (
        <LoginRequiredNotice
          failure={loginFailure}
          platform={loginFailure.platform || detail?.platform || ''}
          onRetry={() => act('retry', () => retryLink(sessionId))}
        />
      ) : null}

      {detail?.live?.phase_text ? (
        <div className="mc-phase">
          <span>{detail.live.phase_text}</span>
          {typeof detail.live.phase_progress === 'number' ? (
            <span className="mc-progress"><span style={{ width: `${Math.max(0, Math.min(100, detail.live.phase_progress * 100))}%` }} /></span>
          ) : null}
          <span className="mc-phase-steps">
            {(kind === 'live'
              ? [['stopping', '结束直播流'], ['remux', '生成回放文件'], ['transcribe', '完成转写'], ['done', '已保存']]
              : [['extract', '提取音频'], ['transcribe', '转写'], ['segments', '整理段落'], ['done', '完成']]
            ).map(([id, label]) => (
              <span key={id} className="mc-phase-step" data-active={detail.live.phase === id}>{label}</span>
            ))}
          </span>
        </div>
      ) : null}

      <div className="mc-detail-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'content'} data-active={tab === 'content'}
          className="mc-tab" onClick={() => withViewTransition(() => setTab('content'))}>{t('detail.content')}</button>
        <button type="button" role="tab" aria-selected={tab === 'minutes'} data-active={tab === 'minutes'}
          className="mc-tab" onClick={() => withViewTransition(() => setTab('minutes'))}>{t('detail.minutes') || '纪要'}</button>
        {tab === 'minutes' ? <span className="mc-tab-hint">点击预览进入编辑</span> : null}
      </div>

      <Presence open={findOpen} duration={170}>
        {findOpen ? (
          <FindBar t={t} query={findQuery} onQueryChange={setFindQuery} finding={finding}
            matches={findMatches} index={findIndex} onStep={stepFind}
            onClose={() => withViewTransition(() => setFindOpen(false))} />
        ) : null}
      </Presence>

      <Presence open={hardError} duration={240}>
        {hardError ? (
          <FoldBlock grow>
            <div className="mc-detail-failed" role="alert">
              <strong>{t('detail.error')}</strong>
              <span>{error}</span>
              <button type="button" className="mc-button mc-button-small" onClick={() => { setError(''); load(false) }}>{t('common.retry')}</button>
            </div>
          </FoldBlock>
        ) : null}
      </Presence>

      <Presence open={loading && !detail} duration={180}>
        {loading && !detail ? <DetailSkeleton /> : null}
      </Presence>

      <div className="mc-detail-body" data-inspector={tab === 'content' && showInspector ? 'true' : 'false'}
        data-tab={tab} style={hardError ? { display: 'none' } : undefined}>
        <div className="mc-main-col" data-stage-layout={stageLayout} data-tab={tab}
          style={tab === 'content' && stageFullscreen ? (stageLayout === 'side'
              ? { gridTemplateColumns: `${(stageRatio * 100).toFixed(3)}% 8px minmax(0, 1fr)`, gridTemplateRows: 'minmax(0, 1fr)' }
              : { gridTemplateRows: `${(stageRatio * 100).toFixed(3)}% 8px minmax(0, 1fr)`, gridTemplateColumns: 'minmax(0, 1fr)' }) : undefined}>
            <div className="mc-stage-visual" data-compact={tab === 'minutes' ? 'true' : 'false'}>
              <MediaPane detail={detail} summary={summary} sessionId={sessionId} t={t} mediaRef={mediaRef}
                active={active}
                captureTime={captureSeconds}
                marks={timelineMarks} shots={shots} hits={findMatches.map((row) => ({ ts: row.ts }))}
                onSeek={(value) => seek(value)}
                stageFullscreen={stageFullscreen} stageLayout={stageLayout}
                onStageLayout={setStageLayout} onToggleFullscreen={toggleStageFullscreen}
                compact={tab === 'minutes'} onExpand={() => setTab('content')}
                onTime={(value) => setCurrentTime(value)} />
            </div>
            {tab === 'content' && stageFullscreen ? (
              <div className="mc-stage-splitter" role="separator" tabIndex={0}
                title="拖动调整比例，双击恢复 66%"
                aria-label={stageLayout === 'side' ? '调整视频与转写的左右宽度' : '调整视频与转写的上下高度'}
                aria-orientation={stageLayout === 'side' ? 'vertical' : 'horizontal'}
                aria-valuemin={30} aria-valuemax={80} aria-valuenow={Math.round(stageRatio * 100)}
                data-dragging={stageResizing ? 'true' : 'false'}
                onPointerDown={startStageResize}
                onDoubleClick={() => setStageRatio(0.66)}
                onKeyDown={(event) => {
                  const horizontal = stageLayout === 'side'
                  const back = horizontal ? 'ArrowLeft' : 'ArrowUp'
                  const forward = horizontal ? 'ArrowRight' : 'ArrowDown'
                  if (event.key === back) { event.preventDefault(); nudgeStageRatio(-0.02) }
                  else if (event.key === forward) { event.preventDefault(); nudgeStageRatio(0.02) }
                  else if (event.key === 'Home') { event.preventDefault(); setStageRatio(0.3) }
                  else if (event.key === 'End') { event.preventDefault(); setStageRatio(0.8) }
                }} />
            ) : null}
            {tab === 'content' ? (
              <section className="mc-transcript">
              <div className="mc-section-head mc-transcript-head">
                <h3>{t('detail.transcript')}</h3>
                <span className="mc-section-tools">
                  {!following ? (
                    <button type="button" className="mc-button mc-button-small" onClick={() => setFollowing(true)}>回到当前位置</button>
                  ) : null}
                  {transcripts.length ? (
                    <>
                      <button type="button" className="mc-button mc-button-small"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={selectTranscriptAll}
                        title="选中全部转写文字，再按 ⌘C 复制">全选</button>
                      {transcriptSelected ? (
                        <button type="button" className="mc-button mc-button-small mc-quote-action"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={quoteSelected} disabled={quoteBusy}
                          title="把当前选中的文字收藏为金句">
                          <BookmarkGlyph size={12} /> 收藏所选
                        </button>
                      ) : null}
                      <button type="button" className="mc-button mc-button-small"
                        data-variant={transcriptSelected ? 'primary' : undefined}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => copyTranscript('auto')}
                        title={transcriptSelected ? '复制当前选中的文字' : '复制全部转写，含时间码与发言人'}>
                        {transcriptSelected ? '复制所选' : '复制转写'}
                      </button>
                    </>
                  ) : null}
                  <span className="mc-section-count">{transcripts.length}</span>
                </span>
              </div>
              {transcripts.length === 0 ? (
                <div className="mc-inline-empty">
                  <strong>{t('detail.noTranscript')}</strong>
                  <span>{t('detail.noTranscriptHint')}</span>
                </div>
              ) : (
                <div className="mc-transcript-list" ref={transcriptRef}
                  onWheel={() => { setFollowing(false); setQuoteBarPos(null) }}
                  onMouseUp={() => { if (readTranscriptSelection()) setFollowing(false); captureQuoteSelection() }}
                  onKeyUp={() => captureQuoteSelection()}
                  onKeyDown={(event) => {
                    if ((event.metaKey || event.ctrlKey) && !event.altKey
                      && String(event.key).toLowerCase() === 'a') {
                      event.preventDefault()
                      selectTranscriptAll()
                    }
                  }}>
                  {transcripts.map((row, index) => {
                    const previous = transcripts[index - 1]
                    const speaker = speakerName(detail, row.speaker)
                    const hits = quoteResolution.byRow.get(index) || null
                    const quoteKey = hits ? hits.map((hit) => `${hit.quoteId}:${hit.start}-${hit.end}`).join(',') : ''
                    return (
                      <TranscriptRow key={row.id}
                        row={row}
                        index={index}
                        playing={currentTime >= row.start && currentTime < row.end}
                        speaker={speaker}
                        heading={Boolean(speaker && (!previous || previous.speaker !== row.speaker || row.start - previous.end >= 8))}
                        query={findOpen && findQuery.trim() ? findQuery : ''}
                        actions={rowActions}
                        quoteHits={hits} quoteKey={quoteKey}
                        quoteBusy={quoteBusy}
                        sentenceQuoted={sentenceQuoteByRow.has(index)} />
                    )
                  })}
                </div>
              )}
            </section>
          ) : (
            <div className="mc-minutes-pane">
              <MinutesNotesPanel
                key={sessionId}
                sessionId={sessionId}
                detail={detail}
                notes={detail?.notes || ''}
                version={detail?.notes_version || 0}
                minutes={detail?.minutes || null}
                minutesNotesVersion={detail?.minutes_notes_version || 0}
                favoriteQuotes={quotes}
                t={t}
                resolveAsset={(path) => fileUrl(sessionId, path)}
                saveNotes={(value, expected) => saveRecordNotes(sessionId, value, expected)}
                reloadServer={async () => getSession(sessionId)}
                onVersion={(next) => setDetail((current) => current ? { ...current, notes_version: next } : current)}
                onSeek={(value) => seek(value)}
                onToast={(text, action) => showToast(text, action)}
                onRefreshDetail={() => load(true)}
              />
            </div>
          )}
        </div>

        {/* 窄屏下检查器是覆盖式抽屉：保留挂载，让 CSS 用 visibility/opacity
            播进出场，而不是 display:none 硬切。桌面端隐藏时仍由样式整块隐藏。 */}
        {tab === 'content' && (showInspector || inspectorMounted) ? <aside className="mc-inspector" aria-label={t('detail.info')}
          aria-hidden={showInspector ? undefined : 'true'}>
            <div className="mc-inspector-tabs" role="tablist">
              {[...(speakerTab ? [['speakers', t('detail.speakers') || '发言人', 0]] : []),
                ['quotes', t('detail.quotes') || '金句', quotes.length],
                ...(kind === 'live' ? [['shots', t('detail.shots'), shots.length]] : []),
                ['info', t('detail.info'), 0]].map(([id, label, count]) => (
                <button key={id} type="button" role="tab" className="mc-inspector-tab"
                  aria-selected={inspector === id} data-active={inspector === id} onClick={() => setInspector(id)}>
                  {label}{count ? ` ${count}` : ''}
                </button>
              ))}
            </div>

            {kind === 'live' && recordActive && detail?.has_video !== false ? (
              <div className="mc-inspector-live">
                <ShotTriggerBar count={shots.length} max={detail?.max_shots}
                  motion={motion?.score ?? detail?.live?.motion}
                  threshold={motion?.threshold ?? detail?.live?.motion_threshold}
                  lastShot={shots.length ? shots[shots.length - 1].ts : null} onToast={showToast} />
              </div>
            ) : null}

            {inspector === 'speakers' ? (
              <div className="mc-inspector-body">
                <SpeakersPanel detail={detail} sessionId={sessionId} onReload={() => load(false)} t={t} />
              </div>
            ) : null}

            {inspector === 'quotes' ? (
              <div className="mc-inspector-body">
                {quotes.length ? (
                  <div className="mc-quote-pane">
                    <div className="mc-quote-pane-head"><span>按时间顺序</span><span>点击跳到原句</span></div>
                    <ul className="mc-quote-list">
                      {quotes.map((quote) => {
                        const anchor = quoteResolution.anchors.get(quote.id)
                        const stale = anchor && !anchor.exact
                        return (
                          <li key={quote.id} className="mc-quote-card">
                            <button type="button" className="mc-quote-jump" title="跳到这一句"
                              onClick={() => jumpToQuote(quote)}>
                              <span className="mc-quote-meta">
                                <span className="mc-mono">{clock(quote.ts)}</span>
                                <span>·</span>
                                <span>{quote.scope === 'sentence' ? '整句' : '片段'}</span>
                                {stale ? <span className="mc-quote-tag">原文已更新</span> : null}
                              </span>
                              <span className="mc-quote-text">{quote.text}</span>
                            </button>
                            <button type="button" className="mc-quote-remove" aria-label="取消收藏"
                              title="取消收藏" disabled={quoteBusy}
                              onClick={() => removeQuote(quote)}>×</button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ) : (
                  <div className="mc-quote-empty">
                    <div className="mc-inline-empty">
                      <BookmarkGlyph size={22} />
                      <strong>还没有金句</strong>
                      <span>把直播里值得记住的句子收在这里，<br />之后可以一键跳回原句。</span>
                    </div>
                    <ul className="mc-quote-empty-hints">
                      <li><i /><span><b>整句</b>：鼠标停在转写句子上，点行尾的「收藏」。</span></li>
                      <li><i /><span><b>片段</b>：拖选文字，点浮出的「收藏所选」。</span></li>
                    </ul>
                  </div>
                )}
                {marks.length ? (
                  <div className="mc-quote-legacy">
                    <div className="mc-quote-legacy-head">
                      <strong>历史时间标记</strong><span>旧「标记」· 只读</span>
                    </div>
                    {marks.map((mark) => (
                      <div key={mark.id} className="mc-mark-item" data-selected={selectedMarkId === mark.id}>
                        <button type="button" className="mc-mark"
                          onClick={() => { setSelectedMarkId(mark.id); seek(mark.ts) }}>
                          <span className="mc-mono">{clock(mark.ts)}</span>
                          <span>{mark.note || '—'}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {inspector === 'shots' && kind === 'live' ? (
              <div className="mc-inspector-body">
                <LivePreview sessionId={sessionId} path={detail?.live_preview_path} count={shots.length}
                  max={detail?.max_shots} latest={shots.length ? shots[shots.length - 1].ts : null} active={active} />
                <div className="mc-shots-head">
                  <span>{shots.length} 张</span>
                  <button type="button" className="mc-button mc-button-small" disabled={selectedShots.size === 0}
                    onClick={() => downloadShots(shots.filter((shot) => selectedShots.has(shot.id)))}>下载所选</button>
                </div>
                <div className="mc-shots">
                  {hiddenShots > 0 ? (
                    <button type="button" className="mc-button mc-button-small mc-shots-more"
                      onClick={() => setShotLimit((value) => value + SHOT_PAGE_SIZE)}>
                      再显示更早的 {Math.min(SHOT_PAGE_SIZE, hiddenShots)} 张（还有 {hiddenShots} 张）
                    </button>
                  ) : null}
                  {shots.length === 0 ? <div className="mc-inline-empty"><strong>{t('detail.noShots')}</strong></div> : (
                    visibleShots.map((shot) => (
                      <button key={shot.id} type="button" className="mc-shot"
                        data-selected={selectedShots.has(shot.id)}
                        draggable
                        onDragStart={(event) => {
                          const url = new URL(fileUrl(sessionId, shot.path), window.location.origin).href
                          event.dataTransfer.setData('text/uri-list', url)
                          event.dataTransfer.setData('text/plain', url)
                          try { event.dataTransfer.setData('DownloadURL', `image/jpeg:shot-${shot.ts}.jpg:${url}`) } catch {}
                          event.dataTransfer.effectAllowed = 'copy'
                        }}
                        onClick={(event) => selectShot(shot, event)}
                        onDoubleClick={() => setLightbox({ list: [shot], index: 0 })}
                        onContextMenu={(event) => openMenu(event, shotMenu(shot))}
                        title={`${clock(shot.ts)} · 单击选中，双击预览`}>
                        <img src={fileUrl(sessionId, shot.path)} alt={clock(shot.ts)} loading="lazy"
                          decoding="async" draggable={false} />
                        <span className="mc-shot-time mc-mono">{clock(shot.ts)}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            ) : null}

            {inspector === 'info' ? (
              <div className="mc-inspector-body">
                <InfoRow label={t('detail.kind')} value={t(`kind.${kind}`)} />
                <InfoRow label={t('detail.status')} value={partial ? t('status.partial') : t(`status.${view.status || 'pending'}`)} />
                <InfoRow label={t('detail.duration')} value={view.duration ? duration(view.duration) : '-'} />
                <InfoRow label={t('detail.transcriptCount')} value={String(transcripts.length)} />
                {partial ? (
                  <InfoRow label={t('detail.missingChunks')}
                    value={t('detail.missingValue').replace('{count}', String(missingCount)).replace('{time}', duration(missingSeconds))} />
                ) : null}
                <InfoRow label={t('detail.shotCount')} value={String(shots.length)} />
                <InfoRow label={t('detail.quoteCount') || '金句'} value={String(quotes.length)} />
                <InfoRow label={t('detail.markCount')} value={String(marks.length)} />
                <InfoRow label={t('detail.source')} value={view.source_url || '-'} mono />
                {detail?.stream_quality ? <InfoRow label="画质" value={detail.stream_quality} /> : null}
                {detail?.language ? <InfoRow label="语种" value={detail.language} /> : null}
                {detail?.transcription_source ? <InfoRow label="转写来源" value={detail.transcription_source === 'subtitle' ? '平台字幕' : detail.asr_engine?.provider === 'mimo' ? '云端 ASR' : '本地 ASR'} /> : null}
                <InfoRow label="时间戳" value={detail?.aligned ? '精确到词' : detail?.timing_precision === 'chunk' ? '片段级' : '按句'} />
                {detail?.hotwords ? <InfoRow label="热词" value={detail.hotwords} /> : null}
                <InfoRow label="创建" value={dateTime(view.created_at)} />
                {view.error && !partial ? <InfoRow label="错误" value={view.error} /> : null}
                {(kind === 'meeting' || kind === 'link_video') ? (
                  <div className="mc-actions">
                    <button type="button" className="mc-button mc-button-small" onClick={() => setOptionsOpen(true)}>
                      {t('detail.transcribeOptions')}
                    </button>
                  </div>
                ) : null}
                {detail?.media_path ? (
                  <div className="mc-actions mc-actions-column">
                    <button type="button" className="mc-button mc-button-small" disabled={Boolean(actionBusy)}
                      onClick={confirmRestart}>
                      {t('detail.restart')}…
                    </button>
                    <span className="mc-action-hint">
                      {partial ? t('detail.resumeHint') : t('detail.fullRestartHint')}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </aside> : null}
        </div>

      <Presence open={optionsOpen}>
      {optionsOpen ? (
        <RetranscribeDialog
          t={t}
          sessionId={sessionId}
          detail={detail}
          onClose={() => setOptionsOpen(false)}
          onDone={() => load(true)}
        />
      ) : null}
      </Presence>

      <Presence open={captureOpen}>
      {captureOpen ? (
        <ScreenCaptureDialog
          t={t}
          sessionId={sessionId}
          onClose={() => setCaptureOpen(false)}
          onDone={() => load(true)}
        />
      ) : null}
      </Presence>

      <Presence open={Boolean(exportData)}>
      {exportData ? (
        <Dialog open onOpenChange={(next) => { if (!next) setExportData(null) }} label="导出"
          className="mc-modal" closeOnOutside={false}>
          <div className="mc-modal-head">
            <h3>导出</h3>
            <button type="button" className="mc-icon-button" onClick={() => setExportData(null)} aria-label="关闭">×</button>
          </div>
          <pre className="mc-export-text">{exportData.markdown || ''}</pre>
          <div className="mc-modal-actions">
              <button type="button" className="mc-button" onClick={() => copyTranscriptText(exportData.markdown || '', '已复制全文')}>复制全文</button>
              <button type="button" className="mc-button" onClick={downloadMarkdown}>下载 Markdown</button>
              <a className="mc-button" href={exportZipUrl(sessionId)}>下载 ZIP</a>
              <a className="mc-button" href={exportFormatUrl(sessionId, 'srt')}>下载 SRT</a>
              <a className="mc-button" href={exportFormatUrl(sessionId, 'vtt')}>下载 VTT</a>
              <a className="mc-button" href={exportFormatUrl(sessionId, 'docx')}>下载 Word</a>
              <button type="button" className="mc-button" onClick={() => setExportData(null)}>关闭</button>
          </div>
        </Dialog>
      ) : null}
      </Presence>

      <Presence open={Boolean(lightbox?.list?.length)}>
      {lightbox?.list?.length ? (() => {
        const shot = lightbox.list[lightbox.index] || lightbox.list[0]
        return (
          <Dialog open onOpenChange={(next) => { if (!next) setLightbox(null) }} label="截图预览"
            className="mc-lightbox">
            <img src={fileUrl(sessionId, shot.path)} alt={clock(shot.ts)} />
            <div className="mc-lightbox-foot">
                {lightbox.list.length > 1 ? (
                  <button type="button" className="mc-button mc-button-small" onClick={() => setLightbox((current) => ({ ...current, index: (current.index - 1 + current.list.length) % current.list.length }))}>←</button>
                ) : null}
                <span className="mc-mono">{clock(shot.ts)}</span>
                <span className="mc-foot-meta">{lightbox.index + 1} / {lightbox.list.length}</span>
                {lightbox.list.length > 1 ? (
                  <button type="button" className="mc-button mc-button-small" onClick={() => setLightbox((current) => ({ ...current, index: (current.index + 1) % current.list.length }))}>→</button>
                ) : null}
                <button type="button" className="mc-button mc-button-small" title="⌘C" onClick={() => copyShots([shot])}>复制图片</button>
                <a className="mc-button mc-button-small" href={fileUrl(sessionId, shot.path)} download={`shot-${shot.ts}.jpg`}>下载</a>
                <button type="button" className="mc-button mc-button-small" onClick={() => { seek(shot.ts); setLightbox(null) }}>跳转到此处</button>
                <button type="button" className="mc-button mc-button-small" onClick={() => setLightbox(null)}>关闭</button>
            </div>
          </Dialog>
        )
      })() : null}
      </Presence>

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

      <Presence open={Boolean(quoteSelection && quoteBarPos)} duration={170}>
        {quoteSelection && quoteBarPos ? (
          <QuoteSelectBar selection={quoteSelection} position={quoteBarPos} busy={quoteBusy}
            onQuote={quoteSelected} onCopy={() => copyTranscript('auto')} />
        ) : null}
      </Presence>

      <ContextMenu menu={menu} onClose={closeMenu} />

    </div>
  )
}

function BookmarkGlyph({ filled = false, size = 14 }) {
  const d = 'M4 2.75A1.25 1.25 0 0 1 5.25 1.5h5.5A1.25 1.25 0 0 1 12 2.75v11.2a.55.55 0 0 1-.86.46L8 12.17l-3.14 2.24a.55.55 0 0 1-.86-.46V2.75Z'
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path d={d} fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  )
}

// 金句下划线 + 搜索命中 mark：先切 quote，再在每一段里切 query；
// 黄底 <mark>（搜索）与金线下划线（金句）不抢同一个视觉通道。
function transcriptTextNodes(text, query, quoteHits) {
  const value = String(text || '')
  const spans = mergeQuoteSpans(quoteHits, value.length)
  if (!spans.length) return query ? highlightText(value, query) : value
  const nodes = []
  let cursor = 0
  spans.forEach((span, index) => {
    if (span.start > cursor) {
      nodes.push(<React.Fragment key={`quote-gap-${index}`}>
        {query ? highlightText(value.slice(cursor, span.start), query) : value.slice(cursor, span.start)}
      </React.Fragment>)
    }
    nodes.push(
      <span key={`quote-span-${index}`} className="mc-quote-hl">
        {query ? highlightText(value.slice(span.start, span.end), query) : value.slice(span.start, span.end)}
      </span>
    )
    cursor = span.end
  })
  if (cursor < value.length) {
    nodes.push(<React.Fragment key="quote-tail">
      {query ? highlightText(value.slice(cursor), query) : value.slice(cursor)}
    </React.Fragment>)
  }
  return nodes
}

// 一行转写。播放进度每秒更新数次、motion 分数每 0.5 秒一条、后台轮询还一直在换 detail
// 对象：不把行单独 memo 住，一次重渲染就要逐行 diff 整个列表，长记录会直接把渲染进程拖死。
const TranscriptRow = React.memo(function TranscriptRow({
  row, index, playing, speaker, heading, query, actions, quoteHits, quoteKey, sentenceQuoted, quoteBusy = false
}) {
  const pressRef = React.useRef(null)
  const hasQuote = Boolean(sentenceQuoted || (quoteHits && quoteHits.length))
  return (
    <>
      {heading ? <div className="mc-tr-speaker-head">{speaker}</div> : null}
      <div className="mc-tr" role="button" tabIndex={0} data-playing={playing}
        data-preview={row.preview ? 'true' : 'false'}
        data-index={index} data-start={row.start} data-end={row.end}
        data-quoted={hasQuote ? 'true' : undefined}
        title="单击跳转到这一句；拖选文字可复制或收藏"
        onPointerDown={(event) => { pressRef.current = { x: event.clientX, y: event.clientY } }}
        onClick={(event) => {
          // 只把“这一下拖选出来的选区”当成复制操作；页面里残留的旧选区不能挡住跳转。
          const press = pressRef.current
          const moved = press && (Math.abs(event.clientX - press.x) > 4 || Math.abs(event.clientY - press.y) > 4)
          if (event.detail > 1 || moved) return
          try { window.getSelection?.()?.removeAllRanges?.() } catch {}
          actions.seek(row.start)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            event.stopPropagation()
            actions.seek(row.start)
          }
        }}
        onContextMenu={(event) => actions.menu(event, row, index)}>
        <span className="mc-tr-time mc-mono">{clock(row.start)}</span>
        <span className="mc-tr-text">
          {!heading && speaker ? <span className="mc-tr-speaker">{speaker}</span> : null}
          {transcriptTextNodes(row.text, query, quoteHits)}
        </span>
        <button type="button" className="mc-quote-btn" aria-pressed={sentenceQuoted ? 'true' : 'false'}
          disabled={quoteBusy}
          aria-label={sentenceQuoted ? '取消收藏这句' : '收藏这句'}
          title={sentenceQuoted ? '已收藏 · 点击取消' : hasQuote ? '本句已有片段金句 · 点击收藏整句' : '收藏这句'}
          onClick={(event) => { event.stopPropagation(); actions.toggleQuote(row, index) }}
          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}>
          <BookmarkGlyph filled={Boolean(sentenceQuoted)} />
          <span className="mc-quote-btn-label">收藏</span>
        </button>
      </div>
    </>
  )
}, (prev, next) => (
  prev.row === next.row && prev.playing === next.playing && prev.heading === next.heading
  && prev.speaker === next.speaker && prev.query === next.query && prev.actions === next.actions
  && prev.index === next.index && prev.quoteKey === next.quoteKey
  && prev.sentenceQuoted === next.sentenceQuoted && prev.quoteBusy === next.quoteBusy
))

function LivePreview({ sessionId, path, count, max, latest, active = true }) {
  const [tick, setTick] = React.useState(0)
  React.useEffect(() => {
    if (!path || !active) return undefined
    // 预览图每 3 秒换一次就够看；窗口在后台或视图隐藏时不刷新，省掉一次图片解码。
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') setTick((value) => value + 1)
    }, 3000)
    return () => clearInterval(timer)
  }, [path, active])
  if (!path) return null
  return (
    <div className="mc-live-detect">
      <img src={`${fileUrl(sessionId, path)}?v=${tick}`} alt="实时画面" decoding="async" draggable={false} />
      <div className="mc-live-detect-meta">
        <strong>实时画面检测</strong>
        <span>{count} / {max || 5000} 张截图{latest ? ` · 上次 ${clock(latest)}` : ' · 尚未截图'}</span>
      </div>
    </div>
  )
}

function ShotTriggerBar({ motion = null, threshold = null, lastShot = null, count = 0, max = 5000, onToast }) {
  const [x, setX] = React.useState(0.4)
  const [dragging, setDragging] = React.useState(false)
  const [flash, setFlash] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const saveTimer = React.useRef(null)
  const lastShotRef = React.useRef(lastShot)
  const xRef = React.useRef(x)

  React.useEffect(() => { xRef.current = x }, [x])

  React.useEffect(() => {
    let cancelled = false
    appSettings().then((settings) => {
      if (cancelled || dragging) return
      const value = Number(settings?.shot_sensitivity)
      if (Number.isFinite(value)) setX(Math.min(1, Math.max(0, 1 - value)))
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  React.useEffect(() => {
    if (!dragging && Number.isFinite(Number(threshold)) && Number(threshold) > 1) {
      setX(Math.min(1, Math.max(0, Math.log(Number(threshold)) / Math.log(30))))
    }
  }, [threshold, dragging])

  React.useEffect(() => {
    if (lastShot == null || lastShotRef.current === lastShot) return undefined
    lastShotRef.current = lastShot
    setFlash(true)
    const timer = setTimeout(() => setFlash(false), 700)
    return () => clearTimeout(timer)
  }, [lastShot])

  React.useEffect(() => () => { if (saveTimer.current) clearTimeout(saveTimer.current) }, [])

  const score = Number(motion)
  const fill = Number.isFinite(score) && score > 1 ? Math.min(1, Math.log(score) / Math.log(30)) : 0
  const over = fill > 0 && fill >= x
  const near = fill > 0 && !over && fill >= x * 0.7
  const status = flash ? '已截图' : over ? '等待稳定' : near ? '接近阈值' : fill > 0 ? '画面平稳' : '等待画面'
  const tone = flash || over ? '#e88a2d' : near ? '#d8a72f' : 'var(--dsw-alias-label-tertiary)'

  function persist(value) {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = null
    setSaving(true)
    saveAppSettings({ shot_sensitivity: Math.min(1, Math.max(0, 1 - value)) })
      .catch((failure) => onToast?.(failure?.message || '截图灵敏度保存失败'))
      .finally(() => setSaving(false))
  }

  function change(value) {
    setX(value)
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => persist(value), 250)
  }

  return (
    <section className="mc-shot-trigger" aria-label="自动截图阈值" title="拖动滑块设置截图阈值：画面变化超过滑块位置且稳定后自动截图。越靠左越灵敏，越靠右只在整页切换时截。">
      <div className="mc-shot-trigger-head">
        <span className="mc-shot-trigger-title">自动截图</span>
        <span className="mc-shot-trigger-count">{count} / {max || 5000} 张</span>
      </div>
      <div className="mc-shot-trigger-row">
        <span className="mc-shot-trigger-end">细微</span>
        <div className="mc-shot-axis" data-over={over} data-flash={flash}>
          <div className="mc-shot-axis-track" />
          <div className="mc-shot-axis-trigger" style={{ left: `${x * 100}%` }} />
          <div className="mc-shot-axis-fill" style={{ width: `${fill * 100}%`, background: over ? '#e88a2d' : near ? '#d8a72f' : 'var(--dsw-alias-label-tertiary)' }} />
          <div className="mc-shot-axis-knob" style={{ left: `${x * 100}%` }} />
          <input className="mc-shot-axis-input" type="range" min="0" max="1" step="0.01" value={x}
            onChange={(event) => change(Number(event.target.value))}
            onPointerDown={() => setDragging(true)}
            onPointerUp={() => { setDragging(false); persist(xRef.current) }}
            onKeyUp={() => persist(xRef.current)}
            aria-label="截图阈值：越靠左越灵敏" />
        </div>
        <span className="mc-shot-trigger-end">整页</span>
        <span className="mc-shot-trigger-status" style={{ color: tone }}>{saving ? '保存中' : status}</span>
      </div>
    </section>
  )
}

function useStageFullscreen(mediaRef) {
  const [active, setActive] = React.useState(false)
  React.useEffect(() => {
    const sync = () => {
      const stage = mediaRef.current?.closest?.('.mc-main-col')
      setActive(Boolean(stage && document.fullscreenElement === stage))
    }
    sync()
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [mediaRef])
  return active
}

function PlayGlyph({ paused }) {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
      {paused ? (
        <path d="M5.2 3.1a.8.8 0 0 1 1.2-.7l6.3 4.9a.9.9 0 0 1 0 1.4l-6.3 4.9a.8.8 0 0 1-1.2-.7Z" fill="currentColor" />
      ) : (
        <>
          <rect x="4.4" y="3.2" width="2.7" height="9.6" rx="1" fill="currentColor" />
          <rect x="8.9" y="3.2" width="2.7" height="9.6" rx="1" fill="currentColor" />
        </>
      )}
    </svg>
  )
}

function VolumeGlyph({ muted = false }) {
  return (
    <svg viewBox="0 0 18 18" width="15" height="15" aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.2 7h2.5L9 4.1v9.8L5.7 11H3.2Z" fill="currentColor" stroke="none" />
      {muted ? (
        <path d="m12 7.2 3.8 3.8M15.8 7.2 12 11" />
      ) : (
        <>
          <path d="M11.4 6.4a3.7 3.7 0 0 1 0 5.2" />
          <path d="M13.5 4.3a6.6 6.6 0 0 1 0 9.4" />
        </>
      )}
    </svg>
  )
}

function FullscreenGlyph({ active = false }) {
  return (
    <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {active ? (
        <>
          <path d="M7.5 3v2.7c0 1-.8 1.8-1.8 1.8H3" />
          <path d="M12.5 3v2.7c0 1 .8 1.8 1.8 1.8H17" />
          <path d="M7.5 17v-2.7c0-1-.8-1.8-1.8-1.8H3" />
          <path d="M12.5 17v-2.7c0-1 .8-1.8 1.8-1.8H17" />
        </>
      ) : (
        <>
          <path d="M3 7.5V4.8C3 3.8 3.8 3 4.8 3h2.7" />
          <path d="M17 7.5V4.8c0-1-.8-1.8-1.8-1.8h-2.7" />
          <path d="M3 12.5v2.7c0 1 .8 1.8 1.8 1.8h2.7" />
          <path d="M17 12.5v2.7c0 1-.8 1.8-1.8 1.8h-2.7" />
        </>
      )}
    </svg>
  )
}

function PlayerScrubber({
  time, start, span, live, marks = [], shots = [], hits = [], onSeek
}) {
  const railRef = React.useRef(null)
  const [hover, setHover] = React.useState(null)
  const [draft, setDraft] = React.useState(null)
  const [dragging, setDragging] = React.useState(false)
  const total = Math.max(0, Number(span) || 0)
  const startAt = Math.max(0, Number(start) || 0)
  const enabled = total > 0.5 && typeof onSeek === 'function'
  const clamp = (value) => Math.max(0, Math.min(1, Number(value) || 0))
  const ratioAt = (clientX) => {
    const rect = railRef.current?.getBoundingClientRect()
    if (!rect || !rect.width) return 0
    return clamp((clientX - rect.left) / rect.width)
  }
  const timeAt = (ratio) => startAt + clamp(ratio) * total
  const current = clamp(((Number(time) || 0) - startAt) / (total || 1))
  const position = draft === null ? current : draft
  const preview = draft === null ? hover : draft
  const previewTime = preview === null ? 0 : timeAt(preview)
  const markAt = (seconds) => {
    if (!(total > 0)) return 0
    return clamp(((Number(seconds) || 0) - startAt) / total)
  }
  const relative = Math.max(0, Math.min(total, (Number(time) || 0) - startAt))
  const inputValue = draft === null ? relative : draft * total
  function onRange(event) {
    const value = Number(event.target.value)
    if (!enabled || !Number.isFinite(value)) return
    const ratio = clamp(value / total)
    setDraft(ratio)
    setHover(ratio)
    // 交给原生 range 处理点击/拖动的坐标：浏览器自己知道点在了哪里，
    // 不再依赖 pointerdown / pointerup 的 clientX（Electron 里曾出现点位丢失）。
    onSeek(startAt + value)
  }
  function finishDrag(event) {
    setDragging(false)
    // Keep the bubble/slider where the pointer was released instead of
    // falling back to the hover position from before the drag started.
    if (event && Number.isFinite(event.clientX) && event.pointerType !== 'touch') setHover(ratioAt(event.clientX))
    else if (event?.type === 'blur') setHover(null)
    setDraft(null)
  }
  return (
    <div className="mc-player-scrub" ref={railRef}
      data-disabled={enabled ? 'false' : 'true'}
      data-dragging={dragging ? 'true' : 'false'}
      onPointerMove={(event) => {
        // 原生 range 负责单击/键盘；按住拖动时再按指针位置补一次，
        // 避免某些 Chromium/Electron 组合里原生滑杆拖动不跟手。
        if (enabled && dragging && (event.buttons & 1)) {
          const ratio = ratioAt(event.clientX)
          setDragging(true)
          setDraft(ratio)
          setHover(ratio)
          onSeek(timeAt(ratio))
          return
        }
        if (draft === null && event.pointerType !== 'touch') setHover(ratioAt(event.clientX))
      }}
      onPointerEnter={(event) => { if (enabled && event.pointerType !== 'touch') setHover(ratioAt(event.clientX)) }}
      onPointerLeave={() => { if (!dragging) setHover(null) }}>
      <div className="mc-player-scrub-track" aria-hidden="true">
        <span className="mc-player-scrub-played" style={{ width: `${position * 100}%` }} />
        {shots.map((shot) => (
          <span key={`shot-${shot.id}`} className="mc-player-scrub-shot" title={`截图 ${clock(shot.ts)}`}
            style={{ left: `${markAt(shot.ts) * 100}%` }} />
        ))}
        {hits.map((hit, index) => (
          <span key={`hit-${index}`} className="mc-player-scrub-hit" title={`命中 ${clock(hit.ts)}`}
            style={{ left: `${markAt(hit.ts) * 100}%` }} />
        ))}
        {marks.map((mark) => (
          <span key={`mark-${mark.id}`}
            className={mark.quote ? 'mc-player-scrub-mark mc-player-scrub-quote' : 'mc-player-scrub-mark'}
            title={`${mark.quote ? '金句 ' : ''}${clock(mark.ts)} ${mark.note || ''}`}
            style={{ left: `${markAt(mark.ts) * 100}%` }} />
        ))}
        <span className="mc-player-scrub-thumb" style={{ left: `${position * 100}%` }} />
      </div>
      <input className="mc-player-scrub-input" type="range"
        min={0} max={total} step={1}
        value={inputValue}
        disabled={!enabled}
        aria-label={live ? '直播进度' : '播放进度'}
        aria-valuetext={preview === null ? clock(time) : clock(previewTime)}
        onChange={onRange}
        onPointerDown={() => setDragging(true)}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onBlur={finishDrag} />
      {preview === null ? null : (
        <span className="mc-player-scrub-bubble" aria-hidden="true"
          style={{ left: `clamp(28px, ${preview * 100}%, calc(100% - 28px))` }}>
          {clock(previewTime)}
        </span>
      )}
    </div>
  )
}

function PlayerBar({
  mediaRef, live, isVideo = false, t, marks = [], shots = [], hits = [], onSeek = null,
  captureTime = 0, connecting = false, hlsError = '', stalled = false, onGoLive = null,
  stageFullscreen = false, stageLayout = 'side', onStageLayout = () => {}, onToggleFullscreen = () => {},
  compact = false, onExpand = null, onToggle = null
}) {
  const [state, setState] = React.useState({
    time: 0, duration: 0, paused: true, volume: 1, muted: false, rate: 1, seekStart: 0, seekEnd: 0
  })
  // 静音时不动元素音量，只翻转 muted；恢复时原样还回去。
  const lastVolumeRef = React.useRef(1)
  React.useEffect(() => {
    const media = mediaRef.current
    if (!media) return undefined
    const sync = () => {
      let seekStart = 0
      let seekEnd = 0
      try {
        const ranges = media.seekable
        if (ranges && ranges.length) {
          seekStart = Number(ranges.start(0)) || 0
          seekEnd = Number(ranges.end(ranges.length - 1)) || 0
        }
      } catch {}
      if (!(seekEnd > seekStart) && Number.isFinite(media.duration) && media.duration > 0) {
        seekStart = 0
        seekEnd = media.duration
      }
      const volume = Number(media.volume ?? 1)
      const muted = Boolean(media.muted)
      // 记住最近一次“真的有声音”的音量：静音只翻转 muted，恢复时不用猜该回到多少。
      if (!muted && volume > 0.001) lastVolumeRef.current = volume
      setState({
        time: Number(media.currentTime) || 0,
        duration: Number.isFinite(media.duration) && media.duration > 0 ? media.duration : 0,
        paused: Boolean(media.paused),
        volume,
        muted,
        rate: Number(media.playbackRate) || 1,
        seekStart,
        seekEnd
      })
    }
    sync()
    const events = ['timeupdate', 'durationchange', 'loadedmetadata', 'play', 'pause', 'volumechange',
      'ratechange', 'seeking', 'seeked', 'progress']
    events.forEach((name) => media.addEventListener(name, sync))
    return () => events.forEach((name) => media.removeEventListener(name, sync))
  }, [mediaRef, mediaRef.current])
  // 直播 HLS 的 duration 是 Infinity：可拖动范围用 seekable（分片窗口），不是时长。
  // 点播则始终用完整时长，避免刚缓冲出一小段时时间轴缩水、点中后段却落回开头。
  const seekWindow = Math.max(0, state.seekEnd - state.seekStart)
  const span = live ? seekWindow : (state.duration > 0 ? state.duration : seekWindow)
  const spanStart = live ? state.seekStart : 0
  const timed = state.duration > 0
  // 直播落后量用「后端已录进度 - 播放位置」，比 seekable 末尾更接近真实直播边缘。
  const lag = live ? liveLag(captureTime, state.time) : 0
  const status = livePlaybackState({
    recording: live, paused: state.paused, connecting, stalled, error: hlsError, lag
  })
  const volume = Math.max(0, Math.min(1, Number(state.volume) || 0))
  const muted = state.muted || volume <= 0.001
  // 静音时滑杆归零（和喇叭图标一致）；拖动滑杆本身也会解除静音。
  const sliderVolume = muted ? 0 : volume
  function toggleMute() {
    const media = mediaRef.current
    if (!media) return
    const current = Math.max(0, Math.min(1, Number(media.volume) || 0))
    if (media.muted || current <= 0.001) {
      media.muted = false
      if (current <= 0.001) {
        const restore = lastVolumeRef.current > 0.001 ? lastVolumeRef.current : 1
        media.volume = restore
      }
    } else {
      media.muted = true
    }
  }
  function setVolume(next) {
    const media = mediaRef.current
    if (!media) return
    const value = Math.max(0, Math.min(1, Number(next) || 0))
    media.muted = false
    media.volume = value
    if (value > 0.001) lastVolumeRef.current = value
  }
  function toggle() {
    const media = mediaRef.current
    if (!media) return
    if (typeof onToggle === 'function') { onToggle(); return }
    if (media.paused) media.play?.().catch(() => {})
    else media.pause?.()
  }
  function seekLive() {
    if (typeof onGoLive === 'function') { onGoLive(); return }
    const media = mediaRef.current
    if (!media) return
    const seekable = media.seekable
    const edge = seekable && seekable.length ? seekable.end(seekable.length - 1) : NaN
    if (Number.isFinite(edge)) media.currentTime = Math.max(0, edge - 1.5)
    else if (Number.isFinite(media.duration)) media.currentTime = Math.max(0, media.duration - 4)
    media.play?.().catch(() => {})
  }
  function seekFromBar(seconds) {
    const target = Math.max(0, Number(seconds) || 0)
    if (typeof onSeek === 'function') {
      onSeek(target)
      return
    }
    const media = mediaRef.current
    if (!media) return
    const limit = Number.isFinite(media.duration) && media.duration > 0 ? media.duration : target
    media.currentTime = Math.min(target, limit)
  }
  return (
    <div className={compact ? 'mc-player-bar is-compact' : 'mc-player-bar'}>
      <PlayerScrubber
        time={state.time}
        start={spanStart}
        span={span}
        live={live}
        marks={marks}
        shots={shots}
        hits={hits}
        onSeek={seekFromBar} />
      <div className="mc-player-row">
        <button type="button" className="mc-player-play" onClick={toggle}
          aria-label={state.paused ? '播放' : '暂停'} title={state.paused ? '播放' : '暂停'}>
          <PlayGlyph paused={state.paused} />
        </button>
        <span className="mc-player-time mc-mono">
          {live ? (
            <>{clock(state.time)} <span className="mc-player-live-tag" data-tone={status.tone}>{status.label}</span></>
          ) : !timed ? (
            <>{clock(state.time)}</>
          ) : (
            <>
              <span className="mc-player-time-current">{clock(state.time)}</span>
              <span className="mc-player-time-sep"> / </span>
              <span className="mc-player-time-total">{clock(state.duration)}</span>
            </>
          )}
        </span>
        <span className="mc-player-row-space" />
        {live ? (
          <button type="button" className="mc-player-latest" onClick={seekLive}
            title="跳到直播最新画面并继续播放（不重启采集）">
            <span aria-hidden="true" />{status.atLiveEdge ? '最新' : '回到直播'}
          </button>
        ) : (
          <span className="mc-player-rate" title="播放速度">
            <select value={state.rate}
              onChange={(event) => { if (mediaRef.current) mediaRef.current.playbackRate = Number(event.target.value) }}
              aria-label="播放速度">
              {[0.75, 1, 1.25, 1.5, 2].map((rate) => <option key={rate} value={rate}>{rate}x</option>)}
            </select>
          </span>
        )}
        <div className="mc-player-volume">
          <button type="button" className="mc-player-mute" onClick={toggleMute}
            aria-label="静音" aria-pressed={muted}
            title={muted ? '开启声音' : '静音'}>
            <VolumeGlyph muted={muted} />
          </button>
          <input type="range" min="0" max="1" step="0.05" value={sliderVolume}
            style={{ '--mc-volume-fill': `${sliderVolume * 100}%` }}
            onChange={(event) => setVolume(event.target.value)}
            aria-label="音量" title={`音量 ${Math.round(sliderVolume * 100)}%`} />
        </div>
        {compact ? (
          <button type="button" className="mc-button mc-button-small mc-player-expand" onClick={onExpand}
            title="回到内容页查看视频和转写">内容页</button>
        ) : null}
        {!compact && stageFullscreen ? (
          <span className="mc-player-layout" role="group" aria-label="分屏方向">
            <button type="button" data-active={stageLayout === 'side' ? 'true' : 'false'}
              aria-pressed={stageLayout === 'side'} onClick={() => onStageLayout('side')}
              title="左右分屏：左侧视频，右侧转写">左右</button>
            <button type="button" data-active={stageLayout === 'stack' ? 'true' : 'false'}
              aria-pressed={stageLayout === 'stack'} onClick={() => onStageLayout('stack')}
              title="上下分屏：上方视频，下方转写">上下</button>
          </span>
        ) : null}
        {isVideo && !compact ? (
          <button type="button" className="mc-player-full" data-active={stageFullscreen ? 'true' : 'false'}
            onClick={onToggleFullscreen}
            aria-label={stageFullscreen ? '退出全屏' : '全屏'}
            title={stageFullscreen ? '退出全屏（Esc）' : `全屏：${stageLayout === 'side' ? '左侧视频，右侧转写' : '上方视频，下方转写'}`}>
            <FullscreenGlyph active={stageFullscreen} />
          </button>
        ) : null}
      </div>
    </div>
  )
}

function MediaPane({
  detail, summary, sessionId, t, mediaRef, onTime, marks = [], shots = [], hits = [], onSeek = null,
  captureTime = 0, active = true,
  stageFullscreen = false, stageLayout = 'side', onStageLayout = () => {}, onToggleFullscreen = () => {},
  compact = false, onExpand = () => {}
}) {
  const [Hls, setHls] = React.useState(null)
  const [nativeHls] = React.useState(() => {
    try { return Boolean(document.createElement('video').canPlayType('application/vnd.apple.mpegurl')) } catch { return false }
  })
  // Chromium 对 HLS MIME 也返回 "maybe"（实际只能放 MP4 分片），不能只凭 canPlayType
  // 就跳过 hls.js：有 MediaSource 时一律走 hls.js，只有没有 MSE 的 Safari/AVPlayer 才用原生 HLS。
  // 所以 canPlayType 只作为「最后能不能退回原生」的许可，真正的开关先看 MSE。
  const [hlsModule, setHlsModule] = React.useState('idle')   // idle | loading | ready | failed
  const canUseMse = typeof MediaSource !== 'undefined'
  const mse = (() => { try { return Boolean(Hls?.isSupported()) } catch { return false } })()
  const nativeMode = nativeHls && !mse && (!canUseMse || hlsModule === 'failed' || hlsModule === 'ready')
  const [hlsError, setHlsError] = React.useState('')
  const [hlsGeneration, setHlsGeneration] = React.useState(0)
  const [connecting, setConnecting] = React.useState(false)
  const [playback, setPlayback] = React.useState('idle')   // idle | playing | muted | blocked
  const [paused, setPaused] = React.useState(true)
  const [buffering, setBuffering] = React.useState(false)
  const [stalled, setStalled] = React.useState(false)
  const [vodBuffering, setVodBuffering] = React.useState(false)
  const [vodError, setVodError] = React.useState('')
  const [watchdogRebuilds, setWatchdogRebuilds] = React.useState(0)
  const userPausedRef = React.useRef(false)
  const lastMediaTimeRef = React.useRef(-1)
  // 看门狗：记录最后一次真的前进了的时间；重建次数按窗口限流，避免卡住时疯狂重载。
  const progressRef = React.useRef({ at: Date.now(), time: -1 })
  const rebuildRef = React.useRef({ at: 0, count: 0 })
  const view = detail || summary || {}
  const live = Boolean(detail?.recording)
  const hls = detail?.live_hls_path
  const mediaPath = detail?.media_path
  const previewPath = detail?.live_preview_path
  const isAudio = detail?.has_video === false
  const supported = mse || nativeMode || canUseMse
  // 出错时也保留 video 元素：时间戳跳转仍可用，重试时不用重新挂载（错误层盖在画面上）。
  const videoLive = live && Boolean(hls) && (mse || nativeMode)

  // 视图隐藏（切到首页/其它视图）时暂停当前 video/audio（点播与直播 HLS 共用 mediaRef），
  // 并把这次暂停记成用户意图：切回后保持暂停，只有用户点播放才恢复。隐藏期间 HLS 实例、
  // 重连定时器、看门狗和自动播放 effect 都会因 active=false 清理/跳过。
  const viewHiddenRef = React.useRef(false)
  React.useEffect(() => {
    const node = mediaRef.current
    progressRef.current = { at: Date.now(), time: Number(node?.currentTime) || 0 }
    if (active) {
      if (viewHiddenRef.current) {
        userPausedRef.current = true
        try { if (node && !node.paused) node.pause() } catch {}
      }
      viewHiddenRef.current = false
      return undefined
    }
    viewHiddenRef.current = true
    userPausedRef.current = true
    try { if (node && !node.paused) node.pause() } catch {}
    setConnecting(false)
    setStalled(false)
    setBuffering(false)
    setVodBuffering(false)
    return undefined
  }, [active, mediaRef])

  React.useEffect(() => {
    if (!live || !hls || !canUseMse || Hls) return undefined
    let cancelled = false
    setHlsModule('loading')
    import(HLS_MODULE_URL).then((module) => {
      if (cancelled) return
      setHlsModule('ready')
      setHls(() => module.default)
    }).catch(() => {
      if (cancelled) return
      setHlsModule('failed')
      // 没有 MSE 的 Safari/AVPlayer 本来就该走原生 HLS；有 MSE 却加载不到模块才算失败。
      if (!nativeHls) setHlsError('failed')
    })
    return () => { cancelled = true }
  }, [live, hls, nativeHls, canUseMse, Hls])

  // 直播边播边缓冲：分片/播放列表偶发失败很常见，不要一错就退回静态图；
  // 按次数重连，连不上才给错误提示与一次手动重试。
  React.useEffect(() => {
    // 已进入错误态时不在切回视图时自动重试（保留错误层，等用户点重试或 watchdog 重建）。
    if (!active || hlsError || !live || !hls || !mse || !Hls) return undefined
    const video = mediaRef.current
    if (!video) return undefined
    let instance = null
    let destroyed = false
    let retryTimer = null
    let attempts = 0
    const start = () => {
      if (destroyed) return
      setConnecting(true)
      instance = new Hls({ enableWorker: true, lowLatencyMode: false, startPosition: -1 })
      instance.on(Hls.Events.MANIFEST_PARSED, () => {
        if (destroyed) return
        attempts = 0
        setConnecting(false)
        setHlsError('')
        progressRef.current = { at: Date.now(), time: Number(video.currentTime) || 0 }
        // 看门狗重建后 video 可能停在暂停：用户没主动暂停才继续播；被浏览器拦截就交给静音兜底。
        if (!userPausedRef.current) video.play?.().catch(() => {})
      })
      instance.on(Hls.Events.ERROR, (_event, data) => {
        if (destroyed || !data?.fatal) return
        attempts += 1
        // 播放列表 404：这场直播还没有可播的分片（或者刚被清理），重连一百次也还是 404，
        // 只会把代理和后端刷成请求洪水。立刻停下，让静态预览图顶上。
        const status = Number(data?.response?.code || data?.networkDetails?.status || 0)
        if (status === 404) {
          setConnecting(false)
          setStalled(false)
          setHlsError('offline')
          try { instance.destroy() } catch {}
          instance = null
          return
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && attempts <= 2) {
          try { instance.recoverMediaError() } catch {}
          return
        }
        // 只重连 5 次并指数退避（1s/2s/4s/8s/8s），连不上就让用户手动重试。
        if (attempts <= 5) {
          setConnecting(true)
          try { instance.destroy() } catch {}
          instance = null
          retryTimer = setTimeout(start, Math.min(8000, 1000 * 2 ** (attempts - 1)))
          return
        }
        setConnecting(false)
        setStalled(false)
        setHlsError(data?.details === 'levelLoadError' ? 'offline' : 'failed')
      })
      instance.loadSource(fileUrl(sessionId, hls))
      instance.attachMedia(video)
    }
    start()
    return () => {
      destroyed = true
      if (retryTimer) clearTimeout(retryTimer)
      try { instance?.destroy() } catch {}
    }
  }, [active, hlsError, live, hls, mse, Hls, sessionId, hlsGeneration, mediaRef])

  // 播放器看门狗：采集正常 + 用户没暂停 + 在前台，但画面时间连续 8 秒不动，
  // 就重建 hls.js 并跳到直播最新。只修播放器，绝不碰后端的 ffmpeg / 已录内容。
  React.useEffect(() => {
    if (!live) {
      setStalled(false)
      return undefined
    }
    if (!active) return undefined
    const tick = () => {
      const video = mediaRef.current
      if (!video || hlsError) {
        setStalled(false)
        return
      }
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        // 切后台时 timeupdate 本来就会停，不能把它当卡死；回来后重新计时。
        progressRef.current.at = Date.now()
        return
      }
      if (video.paused) {
        progressRef.current.at = Date.now()
        if (stalled) setStalled(false)
        return
      }
      const now = Date.now()
      const frozenMs = now - progressRef.current.at
      if (frozenMs < PLAYER_STALL_MS) {
        if (stalled) setStalled(false)
        return
      }
      setStalled(true)
      const rebuild = rebuildRef.current
      if (rebuild.count && now - rebuild.at > PLAYER_REBUILD_WINDOW_MS) rebuild.count = 0
      if (!shouldRebuildPlayer({
        now, lastRebuildAt: rebuild.at, rebuilds: rebuild.count, frozenMs,
        paused: false, hidden: false, error: Boolean(hlsError)
      })) {
        // 两次重建仍救不回来：交给错误层，至少让用户能看到并手动重试。
        if (rebuild.count >= PLAYER_REBUILD_LIMIT) setHlsError('failed')
        return
      }
      rebuildRef.current = { at: now, count: rebuild.count + 1 }
      setWatchdogRebuilds((value) => value + 1)
      progressRef.current.at = now
      if (nativeMode) {
        // Safari/AVPlayer 没有 hls.js 实例可重建，重新加载同一个地址即可。
        try { video.load(); if (!userPausedRef.current) video.play?.().catch(() => {}) } catch {}
        return
      }
      setConnecting(true)
      setHlsGeneration((value) => value + 1)
    }
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [active, live, hlsError, nativeMode, mediaRef])

  // 开始采集后自动播放：先按有声播；被浏览器拦下就静音先出画面，
  // 再把“开启声音”交给一次点击，避免整块画面停在黑屏。
  React.useEffect(() => {
    if (!active || !videoLive || hlsError) return undefined
    const video = mediaRef.current
    if (!video) return undefined
    let cancelled = false
    let timer = null
    let tries = 0
    const fail = (error) => {
      if (cancelled) return
      if (error?.name === 'NotAllowedError' && !video.muted) {
        video.muted = true
        setPlayback('muted')
        start(true)
        return
      }
      if (error?.name === 'NotAllowedError') {
        setPlayback('blocked')
        return
      }
      if (tries < 8 && !userPausedRef.current) {
        tries += 1
        timer = setTimeout(attempt, Math.min(8000, 700 * tries))
      }
    }
    const start = (muted) => {
      try {
        const promise = video.play()
        if (promise && typeof promise.then === 'function') {
          promise.then(() => { if (!cancelled) setPlayback(muted ? 'muted' : 'playing') }).catch(fail)
        } else if (!cancelled) {
          setPlayback(muted ? 'muted' : 'playing')
        }
      } catch (error) {
        fail(error)
      }
    }
    const attempt = () => {
      if (cancelled || userPausedRef.current || !video.paused) return
      start(false)
    }
    attempt()
    const wake = () => {
      if (userPausedRef.current) return
      tries = 0
      attempt()
    }
    video.addEventListener('canplay', wake)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      video.removeEventListener('canplay', wake)
    }
  }, [active, videoLive, hlsError, hls, sessionId, mediaRef])

  const unmute = React.useCallback(() => {
    const video = mediaRef.current
    if (!video) return
    video.muted = false
    if (!(video.volume > 0)) video.volume = 1
    video.play?.().catch(() => {})
    setPlayback('playing')
  }, [mediaRef])

  // 「回到直播」是播放器动作，不重启采集：跳到可播末尾并继续播。
  const goLive = React.useCallback(() => {
    const video = mediaRef.current
    if (!video) return
    userPausedRef.current = false
    let edge = NaN
    try {
      const ranges = video.seekable
      if (ranges && ranges.length) edge = Number(ranges.end(ranges.length - 1))
    } catch {}
    if (!Number.isFinite(edge) || edge <= 1) edge = Math.max(0, Number(captureTime) || 0)
    video.currentTime = Math.max(0, edge - 1.5)
    progressRef.current = { at: Date.now(), time: video.currentTime }
    video.play?.().catch(() => {})
  }, [captureTime, mediaRef])

  function toggleSurface() {
    const video = mediaRef.current
    if (!video || hlsError) return
    if (video.paused) {
      userPausedRef.current = false
      progressRef.current.at = Date.now()
      video.play?.().catch(() => {})
    } else {
      userPausedRef.current = true
      video.pause?.()
    }
  }

  // 转圈只该出现在「真没有数据」的时候。直播分片边界容易只来一个 waiting/stalled
  // 而没有配对的 playing，光靠事件置假会让圈一直压在正在播的画面上。时间戳在
  // 前进就证明有帧（timeupdate 约 4Hz），直接清掉。
  function onMediaTime(event) {
    const video = event.currentTarget
    const seconds = Number(video.currentTime) || 0
    if (seconds !== lastMediaTimeRef.current) {
      lastMediaTimeRef.current = seconds
      if (buffering) setBuffering(false)
      // 画面都出来了，说明清单早就连上了（MANIFEST_PARSED 偶尔会漏配对）。
      if (connecting) setConnecting(false)
    }
    if (seconds !== progressRef.current.time) {
      progressRef.current = { at: Date.now(), time: seconds }
      if (stalled) setStalled(false)
      if (rebuildRef.current.count && Date.now() - rebuildRef.current.at > PLAYER_REBUILD_WINDOW_MS) {
        rebuildRef.current.count = 0
      }
    }
    onTime(seconds)
  }

  if (videoLive) {
    const busy = !hlsError && (connecting || (buffering && !paused))
    return (
      <div className={compact ? 'mc-media is-compact' : 'mc-media'}>
        <div className="mc-media-stage" data-paused={paused ? 'true' : 'false'}
          data-player={nativeMode ? 'native' : 'hls'}
          data-stalled={stalled ? 'true' : 'false'} data-watchdog={watchdogRebuilds}
          onClick={(event) => {
            if (event.target.closest?.('.mc-media-overlay')) return
            if (event.target.closest?.('.mc-media-unmute')) return
            toggleSurface()
          }}>
          <video ref={mediaRef} className="mc-player" playsInline
            src={nativeMode ? fileUrl(sessionId, hls) : undefined}
            onTimeUpdate={onMediaTime}
            onPlay={(event) => {
              // 只要媒体真的开始播放（用户点播放、跳转或“回到直播”），就解除隐藏视图
              // 留下的暂停意图，后续 HLS 重连/重建才会按用户意愿续播。
              userPausedRef.current = false
              setPaused(false)
              setBuffering(false)
              // 以元素真实的静音状态为准：静音兜底播放时不能把“开启声音”入口藏掉。
              setPlayback(event.currentTarget.muted ? 'muted' : 'playing')
            }}
            // 播放条上的喇叭把声音打开后，静音兜底提示要立刻让位。
            onVolumeChange={(event) => {
              if (!event.currentTarget.muted) setPlayback((current) => (current === 'muted' ? 'playing' : current))
            }}
            onPause={() => setPaused(true)}
            onPlaying={() => {
              setPaused(false); setBuffering(false)
              // 不能在这里重置 progressRef：分片边界会反复触发 playing，
              // 那样“画面不动”的计时永远归零，看门狗就永远不会触发。
              if (stalled) setStalled(false)
            }}
            onWaiting={() => setBuffering(true)}
            onStalled={() => setBuffering(true)}
            onSeeking={() => setBuffering(true)}
            onSeeked={() => setBuffering(false)}
            onCanPlay={() => setBuffering(false)}
            onError={() => { if (nativeMode) setHlsError('failed') }} />
          {!hlsError && !busy ? (
            <span className="mc-media-play-hint" aria-hidden="true">▶</span>
          ) : null}
          {busy ? <span className="mc-media-spinner" aria-hidden="true" /> : null}
          {connecting && !hlsError ? <span className="mc-media-status">{t('detail.hlsReconnecting')}</span> : null}
          {stalled && !connecting && !hlsError ? <span className="mc-media-status">画面卡住，正在自动恢复…</span> : null}
          {playback === 'muted' && !hlsError ? (
            <button type="button" className="mc-media-unmute"
              onClick={(event) => { event.stopPropagation(); unmute() }}
              title={t('detail.unmute')}>🔇 {t('detail.mutedPlayback')} · {t('detail.unmute')}</button>
          ) : null}
          {hlsError ? (
            <div className="mc-media-overlay mc-media-fail" onClick={(event) => event.stopPropagation()}>
              <strong>{t('detail.hlsFailed')}</strong>
              <span>{hlsError === 'offline' ? t('detail.hlsOffline') : t('detail.hlsRetryHint')}</span>
              <button type="button" className="mc-button mc-button-small"
                onClick={() => {
                  setHlsError('')
                  setStalled(false)
                  rebuildRef.current = { at: 0, count: 0 }
                  progressRef.current = { at: Date.now(), time: Number(mediaRef.current?.currentTime) || 0 }
                  setHlsGeneration((value) => value + 1)
                  // 原生 HLS（Safari）没有 hls.js 实例可重建：让 video 重新加载同一地址。
                  if (nativeMode) mediaRef.current?.load?.()
                }}>{t('detail.retry')}</button>
            </div>
          ) : null}
        </div>
        <PlayerBar mediaRef={mediaRef} live isVideo t={t} onToggle={toggleSurface}
          captureTime={captureTime} connecting={connecting} hlsError={hlsError} stalled={stalled}
          onGoLive={goLive}
          marks={marks} shots={shots} hits={hits} onSeek={onSeek}
          stageFullscreen={stageFullscreen} stageLayout={stageLayout}
          onStageLayout={onStageLayout} onToggleFullscreen={onToggleFullscreen}
          compact={compact} onExpand={onExpand} />
      </div>
    )
  }

  if (live) {
    // 直播首个分片要等一个关键帧周期（B 站常见几秒）：先出上一次的预览画面 + 进度提示，
    // 不要把整块区域留成黑屏。
    const poster = previewPath
      ? `${fileUrl(sessionId, previewPath)}?v=${Math.floor((detail?.live?.live_media_time || 0) * 10)}`
      : ''
    return (
      <div className={compact ? 'mc-media is-compact' : 'mc-media'}>
        <div className="mc-media-waiting">
          {poster ? <img className="mc-media-poster" src={poster} alt="" draggable={false} /> : null}
          <div className="mc-media-waiting-body">
            {supported ? <span className="mc-media-spinner" aria-hidden="true" /> : null}
            <strong>{supported ? t('detail.connecting') : t('detail.livePreview')}</strong>
            <span>{supported ? t('detail.connectingHint') : t('detail.hlsUnsupported')}</span>
          </div>
        </div>
      </div>
    )
  }

  if (mediaPath) {
    const vodProps = {
      onPlay: () => { userPausedRef.current = false },
      onWaiting: () => setVodBuffering(true),
      onStalled: () => setVodBuffering(true),
      onSeeking: () => setVodBuffering(true),
      onPlaying: () => setVodBuffering(false),
      onCanPlay: () => setVodBuffering(false),
      onSeeked: () => setVodBuffering(false),
      onLoadStart: () => { setVodError(''); setVodBuffering(true) },
      onError: (event) => {
        setVodBuffering(false)
        setVodError(event.currentTarget?.error?.message || '')
      }
    }
    const retryVod = () => {
      const node = mediaRef.current
      setVodError('')
      setVodBuffering(true)
      try { node?.load?.() } catch {}
      node?.play?.().catch?.(() => {})
    }
    return (
      <div className={compact ? 'mc-media is-compact' : 'mc-media'} data-vod-state={vodError ? 'error' : vodBuffering ? 'loading' : 'ready'}>
        <div className="mc-vod-stage">
          {isAudio ? (
            <audio ref={mediaRef} className="mc-audio" preload="metadata"
              src={fileUrl(sessionId, mediaPath)} {...vodProps}
              onTimeUpdate={(event) => onTime(Number(event.currentTarget.currentTime) || 0)} />
          ) : (
            <video ref={mediaRef} className="mc-player" playsInline preload="metadata"
              src={fileUrl(sessionId, mediaPath)} {...vodProps}
              onTimeUpdate={(event) => onTime(Number(event.currentTarget.currentTime) || 0)} />
          )}
          {vodBuffering && !vodError ? <span className="mc-media-spinner" aria-hidden="true" /> : null}
          {vodBuffering && !vodError ? <span className="mc-media-status" role="status">正在缓冲…</span> : null}
          {vodError ? (
            <div className="mc-media-overlay mc-media-fail" role="alert">
              <strong>媒体加载失败</strong>
              <span>{vodError || '文件可能已被移动、损坏或格式不受支持。'}</span>
              <button type="button" className="mc-button mc-button-small" onClick={retryVod}>重试</button>
            </div>
          ) : null}
        </div>
        <PlayerBar mediaRef={mediaRef} live={false} isVideo={!isAudio} t={t}
          marks={marks} shots={shots} hits={hits} onSeek={onSeek}
          stageFullscreen={stageFullscreen} stageLayout={stageLayout}
          onStageLayout={onStageLayout} onToggleFullscreen={onToggleFullscreen}
          compact={compact} onExpand={onExpand} />
      </div>
    )
  }

  if (compact) return null
  const preparing = Boolean(detail?.processing) || view.status === 'processing'
  return (
    <div className="mc-media-empty">
      <span>{preparing ? t('detail.preparingReplay') : t('detail.noTranscriptHint')}</span>
    </div>
  )
}

function highlightText(text, query) {
  const value = String(text || '')
  const needle = String(query || '').trim()
  if (!needle) return value
  const lower = value.toLowerCase()
  const target = needle.toLowerCase()
  const nodes = []
  let from = 0
  let index = lower.indexOf(target)
  while (index >= 0) {
    if (index > from) nodes.push(value.slice(from, index))
    nodes.push(<mark key={`m${index}`}>{value.slice(index, index + needle.length)}</mark>)
    from = index + needle.length
    index = lower.indexOf(target, from)
  }
  if (from < value.length) nodes.push(value.slice(from))
  return nodes
}

function InfoRow({ label, value, mono = false }) {
  return (
    <div className="mc-row">
      <span className="mc-row-key">{label}</span>
      <span className={`mc-row-value${mono ? ' mc-mono' : ''}`}>{value}</span>
    </div>
  )
}
