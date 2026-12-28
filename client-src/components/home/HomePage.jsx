import { addPackMembers, boardImageUrl, boardImages, createPack, createStickyNote, deleteBoardImage, deletePack, deleteStickyNote, fileUrl, homeFeed, listCards, openExternal, pickFile, removePackMembers, renamePack, renameSession, reorderPackMembers, stickyNotes, syncCards, updateStickyNote, uploadBoardImage } from '../../lib/api.js'
import { clock, dateTime, kindInfo, statusText } from '../../lib/format.js'
import { FEED_PAGE_SIZE, feedPageExhausted, mergeFeedPage } from '../../lib/feed-paging.js'
import { NoteEditor } from './NoteEditor.jsx'
import { PinMark, ScatterCanvas } from './ScatterCanvas.jsx'
import { BatchCard } from './BatchCard.jsx'
import { BatchOverlay } from './BatchOverlay.jsx'
import { PackCard } from './PackCard.jsx'
import { PackOverlay } from './PackOverlay.jsx'
import { entryKey } from './scatter-layout.js'
import { applyPacks, entryMember, fanPositions, nextPackTitle, packById, packKey, packMatchesFilter, packMemberKey, PACK_TYPE } from './pack-model.js'
import { packDeletePlan, packDeleteSummary, runPackDelete } from './pack-delete-model.js'
import { CaptureInline } from '../capture/CaptureInline.jsx'
import { SetupProgressCards } from './SetupProgressCards.jsx'
import { MAX_MEETING_FILES, filesFromPaths, mergeMeetingFiles } from '../../lib/meetingFiles.js'
import { ContextMenuOverlay as ContextMenu, Menu, useContextMenu } from '../../interaction/menu.jsx'
import { ConfirmDialog } from '../../interaction/dialog.jsx'
import { Presence, PresenceContext } from '../../interaction/presence.jsx'
import { useExitRows, useFlip, useInertWhileExiting } from '../../interaction/flip.js'
import { useClipboardLink } from './useClipboardLink.js'
import { AnimatedNumber } from '../../interaction/AnimatedNumber.jsx'
import { prefersReducedMotion, withViewTransition } from '../../interaction/motion.js'
import { notify } from '../../interaction/runtime.js'
import { CARD_FILTERS, RECORD_FILTERS } from '../../lib/kinds.js'
import { cancelLink, cancelSession, deleteDocCard, deleteMark, deleteSession, deleteSessions, retryLink, revealRecord } from '../../lib/api.js'
import { openCardAgentDraft, sendPromptToAgent } from '../../lib/agent.js'
import { imageFilesFromClipboard, isBoardImage, looksLikeImageFile, stickyFromClipboard } from '../../lib/paste.js'


const PINS_KEY = 'meetclip.scatter.pins.v1'
const ACTIVE_STATUSES = ['recording', 'processing', 'queued']
const PLATFORM_LABELS = { douyin: '抖音' }

// Reads PresenceContext so the bar can paint its exit state while the
// parent's packUndo state is already null.
function PackUndoBar({ undo, onUndo }) {
  const exiting = React.useContext(PresenceContext)
  return (
    <div className="mc-pack-undo" role="status" data-state={exiting ? 'closed' : 'open'} inert={exiting}>
      <span>{undo.label}</span>
      <button type="button" onClick={onUndo}>撤销</button>
    </div>
  )
}

function HomeBoot() {
  const exiting = React.useContext(PresenceContext)
  return (
    <div className="mc-home-boot" data-state={exiting ? 'closed' : 'open'} aria-hidden="true">
      <div className="mc-home-skeleton mc-home-skeleton-hero" />
      <div className="mc-home-skeleton-grid">
        {[0, 1, 2, 3, 4, 5].map((index) => <div key={index} className="mc-home-skeleton" />)}
      </div>
    </div>
  )
}

// C5：错误条与空态在 Presence 里多留一拍，用 grid 行高收起，避免把下文硬顶开。
function HomeFold({ children }) {
  const exiting = React.useContext(PresenceContext)
  const rootRef = React.useRef(null)
  useInertWhileExiting(rootRef, exiting)
  return (
    <div ref={rootRef} className="mc-fold" data-state={exiting ? 'closed' : 'open'}>
      <div className="mc-fold-inner">{children}</div>
    </div>
  )
}

function HomeErrorBlock({ error, onRetry }) {
  return (
    <HomeFold>
      <div className="mc-home-error">
        <span>摘录墙加载失败：{error}</span>
        <button type="button" className="mc-home-ghost" onClick={onRetry}>重试</button>
      </div>
    </HomeFold>
  )
}

function HomeEmptyBlock({ filterEmpty, t, onNewCapture, onShowAll }) {
  return (
    <HomeFold>
      {filterEmpty ? (
        <div className="mc-home-empty mc-home-empty-filter">
          <h2>没有符合条件的摘录</h2>
          <p>换一个筛选，或者回到全部。</p>
          <button type="button" className="mc-home-ghost" onClick={onShowAll}>查看全部</button>
        </div>
      ) : <Empty t={t} onNewCapture={onNewCapture} />}
    </HomeFold>
  )
}

// 剪贴板建议条：状态清空后由 Presence 挂一小会儿，用 data-state=closed 播退场。
// 退场时 inert，避免同一条链接被连点两次（例如重复打开「转录」表单）。
function ClipSuggest({ clipboard }) {
  const exiting = React.useContext(PresenceContext)
  const rootRef = React.useRef(null)
  useInertWhileExiting(rootRef, exiting)
  if (clipboard.link) {
    const link = clipboard.link
    return (
      <div ref={rootRef} className="mc-clip-suggest" role="status" aria-live="polite"
        data-state={exiting ? 'closed' : 'open'}>
        <span className="mc-clip-suggest-icon" aria-hidden="true">⧉</span>
        <span className="mc-clip-suggest-text">
          <strong>{link.label}</strong>
          <span>{link.kind === 'doc' ? '链接已复制，存成链接卡片？' : '链接已复制，导入并转录？'}</span>
        </span>
        <button type="button" className="mc-clip-suggest-go" onClick={clipboard.accept}>
          {link.kind === 'doc' ? '存卡片' : '转录'}
        </button>
        <button type="button" className="mc-clip-suggest-skip" onClick={clipboard.dismiss}>忽略</button>
      </div>
    )
  }
  if (clipboard.batch) {
    const batch = clipboard.batch
    return (
      <div ref={rootRef} className="mc-clip-suggest" role="status" aria-live="polite"
        data-state={exiting ? 'closed' : 'open'}>
        <span className="mc-clip-suggest-icon" aria-hidden="true">⧉</span>
        <span className="mc-clip-suggest-text">
          <strong>识别到 {batch.urls.length} 条视频链接</strong>
          <span>
            {batch.labels.join(' · ')}
            {batch.live ? ` · 另有 ${batch.live} 个直播间需单独采集` : ''}
            {batch.truncated ? ` · 超出上限，只取前 ${batch.urls.length} 条` : ''}
          </span>
        </span>
        <button type="button" className="mc-clip-suggest-go" onClick={clipboard.acceptBatch}>批量导入</button>
        <button type="button" className="mc-clip-suggest-skip" onClick={clipboard.dismissBatch}>忽略</button>
      </div>
    )
  }
  return null
}

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'
const DIALOG_SELECTOR = '[role="dialog"], dialog'

// 正在输入或弹层里时，⌘V 该归输入框/弹层自己处理，不接管成画板卡片。
function pasteBusy(target) {
  if (typeof document === 'undefined') return true
  const selectors = `${EDITABLE_SELECTOR}, ${DIALOG_SELECTOR}`
  for (const node of [target, document.activeElement]) {
    if (!node || node.nodeType !== 1) continue
    if (node.isContentEditable) return true
    if (typeof node.closest === 'function' && node.closest(selectors)) return true
  }
  return Boolean(document.querySelector(`.mc-root ${DIALOG_SELECTOR}, .mc-ui-dialog, .mc-note-editor, .mc-ui-menu`))
}

// 粘贴落在当前视野中心：散落模式下取画布视口的中央，信息流模式不关心坐标。
function pasteAnchor(pointRef, seqRef) {
  let point = null
  try {
    point = pointRef?.current?.() || null
  } catch {
    point = null
  }
  const seq = Number(seqRef?.current) || 0
  if (seqRef) seqRef.current = seq + 1
  const offset = (seq % 4) * 26
  return {
    x: Math.round((Number(point?.x) || 0) + offset),
    y: Math.round((Number(point?.y) || 0) + offset * 0.8)
  }
}

function isActiveTask(item) {
  return Boolean(item) && ACTIVE_STATUSES.includes(item.status)
}

function activeTaskLabel(item) {
  if (item?.status === 'recording') return '录制中'
  if (item?.status === 'processing') return '处理中'
  if (item?.status === 'queued') return '排队中'
  return '进行中'
}

const ACTIVE_RANK = { recording: 0, processing: 1, queued: 2 }

// Hero 里的「N 条正在进行」要直接把人送到那条记录，挑一条最该看的：
// 在录的优先，其次转写中，再其次排队；同一状态里取最近开始的。
function activeTaskOrder(a, b) {
  const rank = (ACTIVE_RANK[a?.status] ?? 3) - (ACTIVE_RANK[b?.status] ?? 3)
  if (rank) return rank
  return (Number(b?.started_at || b?.created_at) || 0) - (Number(a?.started_at || a?.created_at) || 0)
}

function pickActiveTask(activeItems) {
  const rows = (activeItems || []).slice().sort(activeTaskOrder)
  return rows[0] || null
}

function readPins() {
  try {
    const value = JSON.parse(localStorage.getItem(PINS_KEY) || '{}')
    return value && typeof value === 'object' ? value : {}
  } catch { return {} }
}

function coverToUrl(item, cover) {
  if (!cover?.value) return null
  return cover.type === 'remote' ? cover.value : fileUrl(item.id, cover.value)
}

function coverSources(item) {
  const list = [coverToUrl(item, item?.cover), coverToUrl(item, item?.cover?.fallback)].filter(Boolean)
  return [...new Set(list)]
}

function Cover({ item, sources, onBroken }) {
  const [index, setIndex] = React.useState(0)
  const source = sources[index]
  if (!source) return null
  return (
    <div className="mc-home-cover" data-kind={kindInfo(item.kind).tone}>
      <img src={source} alt="" loading="lazy" decoding="async" draggable={false} referrerPolicy="no-referrer"
        onError={() => {
          if (index + 1 < sources.length) setIndex(index + 1)
          else onBroken()
        }} />
      <span className="mc-home-live" data-visible={item.status === 'recording' ? 'true' : 'false'}
        aria-hidden={item.status === 'recording' ? undefined : 'true'}><i />录制中</span>
      {item.duration ? <span className="mc-home-duration">{clock(item.duration)}</span> : null}
    </div>
  )
}

function SessionCard({ item, t, onOpen, onCopyLink, onDelete, onMenu,
  renaming = false, renameDraft = '', onRenameChange, onRenameCommit, onRenameCancel }) {
  const partialStatus = item.status === 'error'
    && (item.asr_status === 'partial' || Number(item.missing_chunks) > 0)
  const active = isActiveTask(item)
  const info = kindInfo(item.kind)
  const [imageFailed, setImageFailed] = React.useState(false)
  const sources = coverSources(item)
  const hasCover = sources.length > 0 && !imageFailed
  return (
    <article className={`mc-home-card${hasCover ? '' : ' is-text'}${active ? ' is-active' : ''}${renaming ? ' is-renaming' : ''}`}
      data-kind={info.tone} data-active={active ? 'true' : undefined}
      tabIndex={renaming ? -1 : 0} role={renaming ? undefined : 'button'}
      aria-label={`${active ? '进行中，' : ''}${info.label}：${item.title}`}
      onClick={() => { if (!renaming) onOpen(item) }}
      onContextMenu={(event) => onMenu?.(item, event)}
      onKeyDown={(event) => {
        if (renaming) return
        // Inner actions (delete / copy link / rename) own their Enter/Space.
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(item) }
      }}>
      {hasCover ? <Cover item={item} sources={sources} onBroken={() => setImageFailed(true)} /> : null}
      <div className="mc-home-card-body">
        <div className="mc-home-card-top">
          <span className={`mc-home-type-inline mc-home-tone-${info.tone}`}>{info.label}</span>
          <span className="mc-home-status-slot">
            <span className="mc-home-active-pill" data-status={item.status}
              data-visible={active ? 'true' : 'false'} aria-hidden={active ? undefined : 'true'}>
              <i />{activeTaskLabel(item)}
            </span>
            <span className="mc-home-status" data-status={partialStatus ? 'partial' : item.status}
              data-visible={active ? 'false' : 'true'} aria-hidden={active ? 'true' : undefined}>
              <i />{statusText(item.status, t, partialStatus)}
            </span>
          </span>
        </div>
        {renaming ? (
          <div className="mc-home-card-rename" onClick={(event) => event.stopPropagation()}>
            <input className="mc-home-card-rename-input" autoFocus
              aria-label="记录标题" title="回车保存 · Esc 取消"
              value={renameDraft}
              onFocus={(event) => { try { event.currentTarget.select() } catch {} }}
              onChange={(event) => onRenameChange?.(event.target.value)}
              onPointerDown={(event) => event.stopPropagation()}
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                event.stopPropagation()
                // 中文输入法回车是上屏，不能当成保存。
                if (event.key === 'Enter' && (event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229)) return
                if (event.key === 'Enter') { event.preventDefault(); onRenameCommit?.() }
                else if (event.key === 'Escape') { event.preventDefault(); onRenameCancel?.() }
              }}
              onBlur={() => onRenameCommit?.()} />
            <p className="mc-home-card-rename-hint">回车保存 · Esc 取消</p>
          </div>
        ) : (
          <>
            <h3 className="mc-home-card-title">{item.title}</h3>
            {item.snippet ? <p className="mc-home-card-snippet">{item.snippet}</p> : null}
          </>
        )}
        <div className="mc-home-card-foot">
          <span>{item.platform && item.platform !== 'bilibili' ? (PLATFORM_LABELS[item.platform] || item.platform) : info.label}</span>
          <span>{dateTime(item.started_at || item.created_at)}</span>
          <span className="mc-home-card-counts">
            {!hasCover && item.duration ? `${clock(item.duration)} · ` : ''}
            {item.quotes ? `${item.quotes} 金句` : ''}
            {item.marks ? `${item.quotes ? ' · ' : ''}${item.marks} 标记` : ''}
            {item.screenshots ? ` · ${item.screenshots} 截图` : ''}
          </span>
        </div>
      </div>
      <div className="mc-home-card-actions">
        {onDelete && !active ? (
          <button type="button" data-action="delete" title="删除记录"
            onClick={(event) => { event.stopPropagation(); onDelete(item) }}>删除</button>
        ) : null}
        {onCopyLink && item.source_url ? (
          <button type="button" onClick={(event) => { event.stopPropagation(); onCopyLink(item.source_url) }}>复制链接</button>
        ) : null}
      </div>
    </article>
  )
}

const DOC_TYPE_LABELS = {
  docx: '飞书文档',
  wiki: '飞书知识库',
  sheet: '飞书表格',
  base: '飞书多维表格',
  docs: '飞书文档',
  wechat: '公众号',
  web: '网页'
}

function DocWallCard({ doc, onOpen, onMenu, onDelete, t }) {
  const typeLabel = DOC_TYPE_LABELS[doc.doc_type] || t('home.docs.title')
  const label = doc.site ? `${typeLabel} · ${doc.site}` : typeLabel
  return (
    <article className="mc-doc-wall-card" role="button" tabIndex={0}
      aria-label={`${label}：${doc.title}`}
      onClick={() => onOpen(doc)}
      onContextMenu={(event) => onMenu?.(doc, event)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen(doc)
        }
      }}>
      <span className="mc-doc-wall-top">
        <span>{label}</span>
        <span>{dateTime(doc.updated_at)}</span>
      </span>
      <strong className="mc-doc-wall-title">{doc.title}</strong>
      {doc.excerpt ? <span className="mc-doc-wall-excerpt">{doc.excerpt}</span> : null}
      <span className="mc-doc-wall-foot">
        <span>{doc.has_content ? t('home.docs.hasContent') : t('home.docs.linkOnly')}</span>
        <span>{t('home.docs.open')} ↗</span>
      </span>
      {onDelete ? <CardActions label="删除链接卡片" onDelete={() => onDelete(doc)} /> : null}
    </article>
  )
}

function HighlightCard({ item, onOpen, onMenu }) {
  return (
    <article className="mc-home-card mc-home-quote" tabIndex={0} role="button"
      aria-label={`${item.origin === 'quote' ? '金句' : '标记'}：${item.note}`}
      onClick={() => onOpen({ id: item.session_id, title: item.session_title, kind: item.kind }, item.ts)}
      onContextMenu={(event) => onMenu?.(event)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen({ id: item.session_id, title: item.session_title, kind: item.kind }, item.ts)
        }
      }}>
      <div className="mc-home-quote-mark">“</div>
      <blockquote>{item.note}</blockquote>
      <div className="mc-home-card-foot">
        <span>{item.session_title}</span>
        <span>{clock(item.ts)}</span>
        <span>{dateTime(item.created_at)}</span>
      </div>
    </article>
  )
}

function Hero({ stats, items = [], t, onFilter, onOpenRecord, onCaptureCreated, onCaptureSubmitted, library = null, dataDir = '', active = true }) {
  const [text, setText] = React.useState('')
  const [hint, setHint] = React.useState('')
  const [capture, setCapture] = React.useState(null)
  const [pickingFile, setPickingFile] = React.useState(false)
  const [sending, setSending] = React.useState(false)
  const now = new Date()
  const weekdays = '日一二三四五六'
  const hours = stats?.duration ? (stats.duration / 3600).toFixed(1) : '0'
  const totalValue = Number(stats?.total) || 0
  const hoursValue = hours === '0' ? 0 : Number(hours)
  const weekValue = Number(stats?.week) || 0
  const activeItems = items.filter(isActiveTask)
  const activeCount = Number(stats?.active) || activeItems.length
  const activeTarget = pickActiveTask(activeItems)

  function choose(kind) {
    setHint('')
    if (kind === 'meeting') {
      chooseFile()
      return
    }
    if (kind === 'launch' || kind === 'video' || kind === 'doc') setCapture({ type: kind, url: '' })
  }

  async function chooseFile() {
    if (pickingFile) return
    setPickingFile(true)
    setHint('')
    try {
      const result = await pickFile('media', { multiple: true })
      const paths = Array.isArray(result?.paths) && result.paths.length
        ? result.paths
        : (result?.path ? [result.path] : [])
      if (paths.length) {
        const merged = mergeMeetingFiles([], filesFromPaths(paths))
        if (!merged.files.length) {
          setHint('只支持音频或视频文件（mp4/mov/mkv/flv/webm/m4v/ts 与常见音频格式）')
          return
        }
        const ignored = merged.rejected.length + merged.duplicates
        if (merged.overflow) setHint(`单次最多 ${MAX_MEETING_FILES} 个文件，已忽略 ${merged.overflow} 个`)
        else if (ignored) setHint(`已忽略 ${ignored} 个不支持的文件`)
        setCapture({ type: 'meeting', files: merged.files })
      } else if (result && !result.cancelled) {
        setHint(result.error || '无法打开文件选择器')
      }
    } catch (failure) {
      setHint(failure?.message || '无法打开文件选择器')
    } finally {
      setPickingFile(false)
    }
  }

  // G3：内联采集提交中会锁住自己的 Esc/×，Hero 输入框的 Esc 也必须看同
  // 一个 busy 标记，否则会直接卸载 panel 绕过锁。
  function captureSubmitting() {
    try {
      return typeof document !== 'undefined'
        && Boolean(document.querySelector('.mc-capture-inline[data-busy="true"]'))
    } catch {
      return false
    }
  }

  function closeCapture() {
    if (captureSubmitting()) return
    setCapture(null)
    setHint('')
  }

  function created(payload) {
    setCapture(null)
    setHint('')
    onCaptureCreated?.(payload)
  }

  async function submit(event) {
    event.preventDefault()
    if (capture || sending) return
    const value = text.trim()
    if (!value) return
    setSending(true)
    setHint('')
    try {
      await sendPromptToAgent(value, { path: dataDir })
      setText('')
    } catch (failure) {
      setHint(failure?.message || t('home.agent.failed'))
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="mc-home-hero">
      <p className="mc-home-date">
        {now.getFullYear()} · {now.getMonth() + 1} 月 {now.getDate()} 日 · 周{weekdays[now.getDay()]}
        {library?.name ? <span className="mc-home-library"> {library.name}</span> : null}
      </p>
      <h1 className="mc-home-headline">
        你留下了 <b className="mc-home-serif"><AnimatedNumber value={totalValue} format={{ useGrouping: false }} /></b> 段现场，共 <b className="mc-home-serif"><AnimatedNumber value={hoursValue} format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }} /></b> 小时。
        <br />
        本周新增 <b><AnimatedNumber value={weekValue} format={{ useGrouping: false }} /></b> 条
        {activeCount ? <>，<button type="button" className="mc-home-alert-link"
          title={activeTarget
            ? `打开${activeItems.length > 1 ? '最近一条' : '这条'}进行中的记录：${activeTarget.title || activeTarget.id}`
            : '只看正在进行的任务'}
          aria-label={activeTarget ? `打开进行中的记录：${activeTarget.title || activeTarget.id}` : '只看正在进行的任务'}
          onClick={() => (activeTarget ? onOpenRecord?.(activeTarget) : onFilter('active'))}>{activeCount} 条正在进行</button></> : null}
      </h1>
      <form className="mc-home-capture" data-capture={capture ? 'true' : 'false'} data-sending={sending ? 'true' : 'false'} onSubmit={submit}>
        <div className="mc-home-plus-wrap">
          <Menu
            label={t('home.entry.title')}
            className="mc-home-menu"
            items={CAPTURE_ENTRIES.map((entry) => ({
              id: entry.kind,
              label: t(entry.title),
              description: t(entry.hint),
              onSelect: () => choose(entry.kind)
            }))}
            trigger={
              <button type="button" className="mc-home-plus" data-testid="hero-new-capture"
                aria-label={t('home.entry.title')} title={t('home.entry.title')}
                disabled={pickingFile || Boolean(capture) || sending}
              >{pickingFile ? '…' : '＋'}</button>
            }
          />
        </div>
        <input value={text} readOnly={Boolean(capture) || sending} data-testid="hero-agent-input"
          onChange={(event) => { setText(event.target.value); if (hint) setHint('') }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              if (capture && !captureSubmitting()) closeCapture()
              return
            }
            if (event.key === 'Enter' && (event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229)) {
              event.preventDefault()
              return
            }
            // ⌘↩ / Ctrl+Enter：帮助里承诺的发送快捷键，和直接回车等价。
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit?.()
            }
          }}
          placeholder={capture ? t('home.agent.captureOpen') : sending ? t('home.agent.sending') : t('home.agent.placeholder')}
          aria-label={t('home.agent.aria')} aria-busy={sending ? 'true' : 'false'} spellCheck={false} />
        <Presence open={Boolean(capture)}>
        {capture ? (
          <CaptureInline
            key={`${capture.type}-${capture.url || (capture.files || []).map((file) => file.path).join('|') || capture.file?.path || ''}`}
            t={t}
            active={active}
            type={capture.type}
            url={capture.url || ''}
            file={capture.file || null}
            files={capture.files || null}
            onClose={closeCapture}
            onCreated={created}
            onSubmitted={onCaptureSubmitted}
          />
        ) : null}
        </Presence>
      </form>
      {sending ? <div className="mc-home-capture-note" role="status">{t('home.agent.sending')}</div> : null}
      {hint ? <div className="mc-home-capture-error" role="alert">{hint}</div> : null}
    </section>
  )
}

function todoItems(text) {
  return String(text || '').split('\n')
    .map((line) => line.match(/^\s*-\s+(.*)$/))
    .filter(Boolean)
    .map((match) => match[1].replace(/^\[[ xX]\]\s*/, '').trim())
    .filter(Boolean)
}

function imageDimensions(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => { resolve({ width: image.naturalWidth || 0, height: image.naturalHeight || 0 }); URL.revokeObjectURL(url) }
    image.onerror = () => { resolve({ width: 0, height: 0 }); URL.revokeObjectURL(url) }
    image.src = url
  })
}

// 与记录卡一致的右上角动作：悬停才出现，样式统一用「删除」胶囊。
function CardActions({ label, onDelete }) {
  return (
    <div className="mc-card-actions">
      <button type="button" data-action="delete" aria-label={label} title={label}
        onClick={(event) => { event.stopPropagation(); onDelete?.() }}>删除</button>
    </div>
  )
}

function ImageCard({ image, onDelete, onMenu }) {
  const ratio = image.width && image.height ? `${image.width} / ${image.height}` : '4 / 3'
  return (
    <article className="mc-image-card" onContextMenu={(event) => onMenu?.(event)}>
      <img src={boardImageUrl(image.id)} alt="画板图片" draggable={false} loading="lazy" style={{ aspectRatio: ratio }} />
      {onDelete ? <CardActions label="删除图片卡" onDelete={() => onDelete(image)} /> : null}
    </article>
  )
}

function StickyCard({ note, onToggle, onDelete, onMenu, onEdit }) {
  const todos = note.kind === 'todo' ? todoItems(note.text) : []
  const body = String(note.text || '').split('\n').filter((line) => !/^\s*-\s+/.test(line)).join('\n').trim()
  function edit(event) {
    if (event.target?.closest?.('button, input, label, a')) return
    event.stopPropagation()
    onEdit?.(note, event)
  }
  return (
    <article className="mc-sticky-card" data-kind={note.kind || 'note'}
      onDoubleClick={edit}
      onContextMenu={(event) => onMenu?.(event)}>
      <div className="mc-sticky-head">
        <span>{note.kind === 'todo' ? '待办清单' : '便利签'}</span>
      </div>
      {body ? <p className="mc-sticky-text">{body}</p> : null}
      {note.kind === 'todo' ? (
        <div className="mc-sticky-todos">
          {todos.map((text, index) => (
            <label key={`${index}-${text}`} className="mc-sticky-todo" data-done={Boolean(note.checked?.[index])}>
              <input type="checkbox" checked={Boolean(note.checked?.[index])}
                onChange={() => onToggle(note, index)} />
              <span>{text}</span>
            </label>
          ))}
        </div>
      ) : null}
      {!body && note.kind !== 'todo' ? <p className="mc-sticky-text">{note.text}</p> : null}
      {onDelete ? <CardActions label={note.kind === 'todo' ? '删除待办清单' : '删除便利签'} onDelete={() => onDelete(note)} /> : null}
    </article>
  )
}

const CAPTURE_ENTRIES = [
  { kind: 'launch', title: 'home.entry.launch', hint: 'home.entry.launchHint' },
  { kind: 'video', title: 'home.entry.video', hint: 'home.entry.videoHint' },
  { kind: 'meeting', title: 'home.entry.meeting', hint: 'home.entry.meetingHint' },
  { kind: 'doc', title: 'home.entry.doc', hint: 'home.entry.docHint' }
]

function Empty({ t, onNewCapture }) {
  return (
    <div className="mc-home-empty">
      <h2>摘录墙还是空的</h2>
      <p>从一场直播、一个视频链接、一次会议录音，或一篇公众号文章/网页开始。转写、截图和金句会自动铺到这里。</p>
      <div className="mc-home-empty-grid">
        {CAPTURE_ENTRIES.map((entry) => (
          <button key={entry.kind} type="button" onClick={() => onNewCapture({ kind: entry.kind })}>
            <strong>{t(entry.title)}</strong><span>{t(entry.hint)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function FilterChip({ filter, kind, count, onPick }) {
  const total = Number(count) || 0
  return (
    <button type="button" role="tab" aria-selected={kind === filter.id} data-active={kind === filter.id}
      disabled={total === 0 && kind !== filter.id}
      onClick={() => onPick(filter.id)}>
      {filter.label}<b className="mc-home-chip-count">{total}</b>
    </button>
  )
}

export function HomePage({ t, active = true, revision = 0, onOpenRecord, onNewCapture, onToast, onCaptureCreated,
  batchFocus = null, onBatchFocusHandled, packFocus = null, onPackFocusHandled,
  noteFocus = null, onNoteFocusHandled,
  library = null, dataDir = '' }) {
  const [data, setData] = React.useState(null)
  const [items, setItems] = React.useState([])
  const [highlights, setHighlights] = React.useState([])
  const [batches, setBatches] = React.useState([])
  const [openBatchId, setOpenBatchId] = React.useState('')
  const [batchAppend, setBatchAppend] = React.useState(false)
  const [focusedBatchId, setFocusedBatchId] = React.useState('')
  // 批次卡上的「重试失败项」：按批次记住忙碌状态，失败项全部重新入队后刷新首页。
  const [retryingBatches, setRetryingBatches] = React.useState({})
  const retryingBatchesRef = React.useRef(new Set())
  const [packs, setPacks] = React.useState([])
  const [wallIntro, setWallIntro] = React.useState(true)
  React.useEffect(() => {
    const timer = setTimeout(() => setWallIntro(false), 700)
    return () => clearTimeout(timer)
  }, [])
  const packsRef = React.useRef(packs)
  packsRef.current = packs
  const [openPackId, setOpenPackId] = React.useState('')
  const [packRenameFocus, setPackRenameFocus] = React.useState(false)
  const [packBusy, setPackBusy] = React.useState(false)
  const [packUndo, setPackUndo] = React.useState(null)
  const packBusyRef = React.useRef(false)
  const askingCardRef = React.useRef(false)
  const packUndoTimer = React.useRef(null)
  const packUndoSeq = React.useRef(0)
  const undoBusyRef = React.useRef(false)
  const layoutApiRef = React.useRef(null)
  const [notes, setNotes] = React.useState([])
  const [images, setImages] = React.useState([])
  const [pins, setPins] = React.useState(readPins)
  const [pinFlash, setPinFlash] = React.useState('')
  const pinFlashTimer = React.useRef(null)
  const [loading, setLoading] = React.useState(true)
  const [more, setMore] = React.useState(false)
  // 翻页状态机：more 只管页脚文字，done/error 决定还要不要再请求。
  // 三者都存一份 ref，观察器回调不依赖闭包里的旧 state 也能立刻停手。
  const [feedDone, setFeedDone] = React.useState(false)
  const [moreError, setMoreError] = React.useState('')
  const moreRef = React.useRef(false)
  const doneRef = React.useRef(false)
  const moreErrorRef = React.useRef('')
  const offsetRef = React.useRef(0)
  // 首屏重载会作废进行中的翻页请求，避免旧响应把新游标写回去。
  const feedSeqRef = React.useRef(0)
  const [error, setError] = React.useState('')
  const [kind, setKind] = React.useState('all')
  const [mode, setMode] = React.useState('scatter')
  const [sort, setSort] = React.useState('recent')
  const [localRevision, setLocalRevision] = React.useState(0)
  const sentinel = React.useRef(null)
  const itemsRef = React.useRef(items)
  itemsRef.current = items
  const homeRef = React.useRef(null)
  const pastePointRef = React.useRef(null)
  const pasteSeqRef = React.useRef(0)
  const pasteHandlersRef = React.useRef(null)
  const [confirm, setConfirm] = React.useState(null)
  // 首页卡片改名：同一张会话卡在墙面就地编辑，保存时写回资料库里同一条记录的标题。
  const [renamingCardId, setRenamingCardId] = React.useState('')
  const [cardRenameDraft, setCardRenameDraft] = React.useState('')
  const cardRenameTargetRef = React.useRef('')
  const [noteEditor, setNoteEditor] = React.useState(null)
  const focusHandledRef = React.useRef(0)
  const packFocusHandledRef = React.useRef(0)
  const noteFocusHandledRef = React.useRef(0)
  const [focusedNoteId, setFocusedNoteId] = React.useState('')
  const focusClearRef = React.useRef(null)
  const noteFocusClearRef = React.useRef(null)
  const { menu, open: openMenu, close: closeMenu } = useContextMenu()

  // 剪贴板自动识别：已知链接（库里已有的记录/卡片）不再提示，避免复制自己写回剪贴板时打扰。
  const knownUrls = React.useMemo(() => [
    ...items.map((item) => item.source_url).filter(Boolean),
    ...(data?.documents || []).map((doc) => doc.url).filter(Boolean)
  ], [items, data])
  const clipboard = useClipboardLink({
    enabled: active,
    paused: Boolean(confirm) || Boolean(openPackId) || Boolean(openBatchId) || Boolean(noteEditor),
    knownUrls,
    onAccept: (hit) => onNewCapture({ kind: hit.kind, url: hit.url }),
    // 多链接只填表、不自动预读；直播单独走发布会采集（预检是按单个房间做的）。
    onAcceptBatch: (hit) => onNewCapture({ kind: 'video', urls: hit.urls })
  })

  const load = React.useCallback(async (reset = true) => {
    if (reset) {
      feedSeqRef.current += 1
      setLoading(true)
    }
    try {
      const next = await homeFeed({ limit: FEED_PAGE_SIZE, offset: 0 })
      const rows = next.items || []
      setData(next)
      setItems((current) => {
        if (reset) return rows
        const seen = new Set(rows.map((item) => item.id))
        return [...rows, ...current.filter((item) => !seen.has(item.id))]
      })
      if (reset) {
        // 首屏重新加载（切换资料空间、刷新、删除后）要把翻页游标和「到底」状态归零，
        // 否则旧游标会接着请求已经不存在的页。
        offsetRef.current = rows.length
        doneRef.current = feedPageExhausted(rows)
        moreRef.current = false
        moreErrorRef.current = ''
        setFeedDone(doneRef.current)
        setMore(false)
        setMoreError('')
      }
      setHighlights(next.highlights || [])
      setBatches(Array.isArray(next.batches) ? next.batches : [])
      setPacks(Array.isArray(next.packs) ? next.packs : [])
      setError('')
    } catch (failure) {
      setError(failure?.message || String(failure))
    } finally {
      if (reset) setLoading(false)
    }
  }, [])

  // 视图隐藏时停止所有首页轮询与刷新；切回时用当前 revision 重新拉一遍首屏。
  React.useEffect(() => {
    if (active) load(true)
  }, [active, load, revision, localRevision])

  React.useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    stickyNotes().then((rows) => { if (!cancelled) setNotes(Array.isArray(rows) ? rows : []) }).catch(() => {})
    return () => { cancelled = true }
  }, [active, revision, localRevision])

  React.useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    boardImages().then((rows) => { if (!cancelled) setImages(Array.isArray(rows) ? rows : []) }).catch(() => {})
    return () => { cancelled = true }
  }, [active, revision, localRevision])

  React.useEffect(() => {
    if (!active) return undefined
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load(false)
    }, 30000)
    return () => clearInterval(timer)
  }, [active, load])

  // 主界面 ⌘V：没在输入框/弹层里时，图片按图片卡流程贴到画板，文字落成便利签（列表自动转待办）。
  React.useEffect(() => {
    pasteHandlersRef.current = { addNote, addImages, toast: onToast }
  })
  React.useEffect(() => {
    if (!active) return undefined
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
    function onPaste(event) {
      if (!event?.clipboardData || event.defaultPrevented) return
      if (!homeRef.current || homeRef.current.getClientRects().length === 0) return
      if (pasteBusy(event.target)) return
      const handlers = pasteHandlersRef.current
      if (!handlers) return
      const images = imageFilesFromClipboard(event.clipboardData)
      if (images.length) {
        const supported = images.filter((file) => isBoardImage(file.type, file.name))
        if (!supported.length) {
          handlers.toast?.('粘贴的图片格式不支持，仅限 PNG、JPEG、WebP、GIF、HEIC/HEIF')
          return
        }
        event.preventDefault()
        handlers.addImages?.(supported, pasteAnchor(pastePointRef, pasteSeqRef))
        return
      }
      const draft = stickyFromClipboard(event.clipboardData.getData('text/plain') || event.clipboardData.getData('text'))
      if (!draft) return
      const point = pasteAnchor(pastePointRef, pasteSeqRef)
      handlers.addNote?.({
        text: draft.text,
        x: point.x,
        y: point.y,
        toast: (note) => `已粘贴为${note?.kind === 'todo' ? '待办清单' : '便利签'}${draft.truncated ? '（已截断）' : ''}`
      })
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [active])

  async function loadMore() {
    // 翻页到底、正在请求、上一次失败还没重试时，一律不再发请求。
    // 少了这三道闸，观察器每次重新挂载都会立刻回调节点，页脚就在
    // 「正在加载…」和「继续下滑」之间反复闪。
    if (moreRef.current || doneRef.current || moreErrorRef.current) return
    const offset = offsetRef.current
    if (offset <= 0) return
    const seq = feedSeqRef.current
    moreRef.current = true
    setMore(true)
    try {
      const next = await homeFeed({ limit: FEED_PAGE_SIZE, offset })
      if (seq !== feedSeqRef.current) return
      const rows = next.items || []
      // 游标按后端返回条数推进（而非 items.length）：有重复卡片时也能往前走，不会原地打转。
      offsetRef.current = offset + rows.length
      const known = new Set(itemsRef.current.map((item) => item.id))
      const added = rows.filter((row) => row && !known.has(row.id)).length
      setItems((current) => mergeFeedPage(current, rows))
      // 短页是正常的最后一页；整页都是已有卡片说明分页原地打转了，同样到此为止，
      // 否则观察器会一直把「正在加载…」和「继续下滑」翻来翻去。
      if (feedPageExhausted(rows) || added === 0) {
        doneRef.current = true
        setFeedDone(true)
      }
    } catch (failure) {
      moreErrorRef.current = failure?.message || String(failure)
      setMoreError(moreErrorRef.current)
    } finally {
      moreRef.current = false
      setMore(false)
    }
  }

  function retryMore() {
    moreErrorRef.current = ''
    setMoreError('')
    loadMore()
  }

  React.useEffect(() => {
    const node = sentinel.current
    if (!active || !node || mode !== 'feed' || feedDone || typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadMore()
    }, { rootMargin: '400px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [active, mode, items.length, more, feedDone, moreError])

  // 散落模式没有滚动容器，页脚的翻页观察器不会触发；进门就把剩余页拉完，
  // 否则记录超过 60 条时，第 61 条以后永远上不了墙。
  React.useEffect(() => {
    if (!active || mode !== 'scatter' || feedDone || more || moreError) return
    if (items.length < FEED_PAGE_SIZE) return
    loadMore()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode, items.length, feedDone, more, moreError])

  const batchMemberIds = React.useMemo(() => {
    const ids = new Set()
    for (const batch of batches) for (const member of batch.members || []) ids.add(member.id)
    return ids
  }, [batches])
  const batchEntries = React.useMemo(
    () => batches.map((batch) => ({ type: 'batch', at: batch.created_at || 0, item: batch })),
    [batches]
  )
  // 布局始终基于全部卡片：筛选只决定显示，不会让整面墙重新洗牌。
  // 卡包成员先收起，再由卡包作为一张顶层卡参与避让。
  // rawEntries 同时给卡包浮层复用：展开后直接用同一套卡片组件，不另做摘要样式。
  const rawEntries = React.useMemo(() => [
    ...items.filter((item) => !batchMemberIds.has(item.id))
      .map((item) => ({ type: 'session', at: item.started_at || item.created_at || 0, item })),
    ...batchEntries,
    ...highlights.map((item) => ({ type: 'highlight', at: item.created_at || 0, item })),
    ...notes.map((item) => ({ type: 'note', at: item.created_at || 0, item })),
    ...images.map((item) => ({ type: 'image', at: item.created_at || 0, item })),
    ...(data?.documents || []).map((item) => ({ type: 'doc', at: item.updated_at || 0, item }))
  ], [items, batchMemberIds, batchEntries, highlights, notes, images, data])
  const rawEntryByKey = React.useMemo(
    () => new Map(rawEntries.map((entry) => [entryKey(entry), entry])),
    [rawEntries]
  )
  const allEntries = React.useMemo(() => applyPacks(rawEntries, packs).sort((a, b) => {
    const pinnedA = pins[`${a.type}-${a.item.id}`] ? 1 : 0
    const pinnedB = pins[`${b.type}-${b.item.id}`] ? 1 : 0
    const activeOf = (entry) => {
      if (entry.type === 'session') return ['recording', 'processing', 'queued'].includes(entry.item.status) ? 1 : 0
      if (entry.type === 'batch') return Number(entry.item.active) > 0 ? 1 : 0
      if (entry.type === PACK_TYPE) return Number(entry.item.active_count) > 0 ? 1 : 0
      return 0
    }
    const pinnedOrder = pinnedB - pinnedA
    const activeOrder = activeOf(b) - activeOf(a)
    if (pinnedOrder) return pinnedOrder
    if (activeOrder) return activeOrder
    if (sort === 'longest') {
      const durationOf = (entry) => (
        entry.type === 'session' ? Number(entry.item.duration) || 0
          : entry.type === PACK_TYPE ? Number(entry.item.duration) || 0
            : 0
      )
      const diff = durationOf(b) - durationOf(a)
      if (diff) return diff
    }
    if (sort === 'marks') {
      const marksOf = (entry) => (
        entry.type === 'session' ? Number(entry.item.quotes ?? entry.item.marks ?? 0) || 0 : 0
      )
      const diff = marksOf(b) - marksOf(a)
      if (diff) return diff
    }
    return b.at - a.at
  }), [rawEntries, packs, pins, sort])
  const showHighlights = kind === 'all' || kind === 'mark'
  const showNotes = kind === 'all' || kind === 'note'
  const entries = React.useMemo(() => allEntries.filter((entry) => {
    if (kind === 'pack') return entry.type === PACK_TYPE
    if (entry.type === PACK_TYPE) return packMatchesFilter(entry.item, kind)
    if (entry.type === 'batch') {
      if (kind === 'mark' || kind === 'live' || kind === 'meeting') return false
      if (kind === 'active') return Number(entry.item.active) > 0
      return true
    }
    if (entry.type === 'session') {
      if (kind === 'mark') return false
      if (kind === 'active') return isActiveTask(entry.item)
      if (['live', 'link_video', 'meeting'].includes(kind)) return entry.item.kind === kind
      return true
    }
    if (entry.type === 'doc') return kind === 'all' || kind === 'doc'
    if (entry.type === 'highlight') return showHighlights
    return showNotes
  }), [allEntries, kind, showHighlights, showNotes])
  const wallRef = React.useRef(null)
  // C1: filter/remove cards keep a short absolute-positioned ghost so remaining
  // cards reflow and FLIP immediately; the ghost is inert and never blocks input.
  const wallExit = useExitRows(wallRef, entries, entryKey, { max: 60 })
  const wallRows = wallExit.rows
  useFlip(wallRef, entries.map(entryKey).join('|'))
  const scatterSeenRef = React.useRef(false)
  React.useEffect(() => {
    if (mode === 'scatter' && allEntries.length > 0) scatterSeenRef.current = true
  }, [mode, allEntries.length])
  const openPack = React.useMemo(() => packById(packs, openPackId), [packs, openPackId])

  React.useEffect(() => {
    if (!openPackId) return
    if (packById(packs, openPackId)) return
    setOpenPackId('')
    setPackRenameFocus(false)
  }, [packs, openPackId])

  React.useEffect(() => () => {
    if (packUndoTimer.current) clearTimeout(packUndoTimer.current)
  }, [])

  // 选中「重命名」时打开浮层并聚焦标题；普通打开不抢焦点。
  function openPackOverlay(pack, rename = false) {
    if (!pack?.id) return
    setOpenPackId(pack.id)
    setPackRenameFocus(Boolean(rename))
  }
  const visibleKeys = new Set(entries.map(entryKey))

  React.useEffect(() => () => {
    if (focusClearRef.current) clearTimeout(focusClearRef.current)
    if (noteFocusClearRef.current) clearTimeout(noteFocusClearRef.current)
  }, [])

  React.useEffect(() => {
    if (!batchFocus?.id) return undefined
    if (focusHandledRef.current === batchFocus.nonce) return undefined
    const found = batches.find((batch) => batch.id === batchFocus.id)
    if (!found) return undefined
    focusHandledRef.current = batchFocus.nonce
    setKind('all')
    setFocusedBatchId(batchFocus.id)
    if (focusClearRef.current) clearTimeout(focusClearRef.current)
    focusClearRef.current = setTimeout(() => {
      setFocusedBatchId('')
      onBatchFocusHandled?.()
    }, 2400)
    if (mode === 'feed') {
      setTimeout(() => {
        const node = document.querySelector(`[data-batch-id="${batchFocus.id}"]`)
        if (node && typeof node.scrollIntoView === 'function') {
          node.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
        }
      }, 120)
    }
    return undefined
  }, [batchFocus?.nonce, batchFocus?.id, batches, mode, onBatchFocusHandled])

  React.useEffect(() => {
    if (!packFocus?.id) return undefined
    if (packFocusHandledRef.current === packFocus.nonce) return undefined
    const found = packs.find((pack) => String(pack.id) === String(packFocus.id))
    if (!found) return undefined
    packFocusHandledRef.current = packFocus.nonce
    setKind('all')
    setOpenPackId(found.id)
    setPackRenameFocus(false)
    onPackFocusHandled?.()
    return undefined
  }, [packFocus?.nonce, packFocus?.id, packs, onPackFocusHandled])

  // 搜索命中的便利签：回到首页并把它推到视野中间（散落画布飞过去，信息流滚动到卡片）。
  React.useEffect(() => {
    if (!noteFocus?.id) return undefined
    if (noteFocusHandledRef.current === noteFocus.nonce) return undefined
    const found = notes.find((note) => String(note.id) === String(noteFocus.id))
    if (!found) return undefined
    noteFocusHandledRef.current = noteFocus.nonce
    setKind('all')
    const ownerPack = packs.find((pack) => (pack.members || []).some((member) => (
      member?.type === 'note' && String(member.id) === String(found.id)
    )))
    if (ownerPack) {
      // Pack member notes are hidden from the top-level wall (applyPacks), so
      // focusing them means opening the pack that owns them.
      setOpenPackId(ownerPack.id)
      setPackRenameFocus(false)
      setFocusedNoteId('')
      onNoteFocusHandled?.()
      return undefined
    }
    setFocusedNoteId(String(found.id))
    if (noteFocusClearRef.current) clearTimeout(noteFocusClearRef.current)
    noteFocusClearRef.current = setTimeout(() => {
      noteFocusClearRef.current = null
      setFocusedNoteId('')
    }, 2400)
    if (mode === 'feed') {
      setTimeout(() => {
        try {
          document.querySelector(`[data-note-id="${found.id}"]`)?.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
        } catch {}
      }, 60)
    }
    onNoteFocusHandled?.()
    return undefined
  }, [noteFocus?.nonce, noteFocus?.id, notes, packs, mode, onNoteFocusHandled])

  function pickKind(next) {
    if (next === kind) return
    setKind(next)
  }

  function togglePin(key) {
    const pinning = !pins[key]
    setPins((current) => {
      const next = { ...current }
      if (next[key]) delete next[key]
      else next[key] = true
      try { localStorage.setItem(PINS_KEY, JSON.stringify(next)) } catch {}
      return next
    })
    // 只有刚钉上的那张卡播一次落针动效；其它已固定的卡片不跟着重播。
    if (pinFlashTimer.current) clearTimeout(pinFlashTimer.current)
    if (pinning) {
      setPinFlash(key)
      pinFlashTimer.current = setTimeout(() => setPinFlash(''), 700)
    } else {
      setPinFlash((current) => (current === key ? '' : current))
    }
  }

  React.useEffect(() => () => {
    if (pinFlashTimer.current) clearTimeout(pinFlashTimer.current)
  }, [])

  function pinAction(key) {
    return { id: 'pin', label: pins[key] ? '取消图钉' : '图钉固定', onSelect: () => togglePin(key) }
  }

  function clearPackUndo() {
    if (packUndoTimer.current) clearTimeout(packUndoTimer.current)
    packUndoTimer.current = null
    setPackUndo(null)
  }

  function forgetPin(key) {
    setPins((current) => {
      if (!current[key]) return current
      const next = { ...current }
      delete next[key]
      try { localStorage.setItem(PINS_KEY, JSON.stringify(next)) } catch {}
      return next
    })
  }

  function beginPackBusy() {
    if (packBusyRef.current) return false
    clearPackUndo()
    packBusyRef.current = true
    setPackBusy(true)
    return true
  }

  function endPackBusy() {
    packBusyRef.current = false
    setPackBusy(false)
  }

  function replacePack(updated) {
    if (!updated?.id) return
    setPacks((current) => {
      const found = current.some((pack) => String(pack.id) === String(updated.id))
      if (!found) return [...current, updated]
      return current.map((pack) => (String(pack.id) === String(updated.id) ? updated : pack))
    })
  }

  function schedulePackUndo(label, run) {
    if (packUndoTimer.current) clearTimeout(packUndoTimer.current)
    setPackUndo({ id: ++packUndoSeq.current, label, run })
    packUndoTimer.current = setTimeout(() => {
      packUndoTimer.current = null
      setPackUndo(null)
    }, 5200)
  }

  async function runPackUndo() {
    if (undoBusyRef.current || !packUndo) return
    const action = packUndo
    undoBusyRef.current = true
    packBusyRef.current = true
    setPackBusy(true)
    clearPackUndo()
    try {
      await action.run()
    } catch (failure) {
      onToast?.(failure?.message || '撤销失败，请重试')
    } finally {
      undoBusyRef.current = false
      packBusyRef.current = false
      setPackBusy(false)
    }
  }

  function newPackId() {
    return `pack-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  }

  async function createEmptyPack(point) {
    if (!beginPackBusy()) return
    try {
      const result = await createPack({
        id: newPackId(),
        title: nextPackTitle(packsRef.current),
        members: []
      })
      const pack = result?.pack
      if (!pack?.id) throw new Error('卡包创建失败')
      layoutApiRef.current?.place(packKey(pack.id), point)
      setPacks((current) => [...current, pack])
      schedulePackUndo(`已新建「${pack.title}」`, async () => {
        await deletePack(pack.id)
        layoutApiRef.current?.remove(packKey(pack.id))
        forgetPin(packKey(pack.id))
        setPacks((current) => current.filter((row) => String(row.id) !== String(pack.id)))
        onToast?.('已撤销新建卡包')
      })
    } catch (failure) {
      onToast?.(failure?.message || '新建卡包失败')
    } finally {
      endPackBusy()
    }
  }

  async function mergeCards({ sourceKey, targetEntry, sourceEntry, targetPosition, sourceOrigin }) {
    if (!sourceEntry || !targetEntry) return false
    if (!beginPackBusy()) return false
    try {
      if (targetEntry.type === PACK_TYPE) {
        const pack = packById(packsRef.current, targetEntry.item.id) || targetEntry.item
        const result = await addPackMembers(pack.id, [entryMember(sourceEntry)])
        const updated = result?.pack
        if (!updated?.id) throw new Error('放进卡包失败')
        replacePack(updated)
        schedulePackUndo(`已放进「${updated.title}」`, async () => {
          const undone = await removePackMembers(updated.id, [entryMember(sourceEntry)])
          if (undone?.pack) replacePack(undone.pack)
          if (sourceKey && sourceOrigin) layoutApiRef.current?.place(sourceKey, sourceOrigin)
          onToast?.('已撤销放入卡包')
        })
        return true
      }

      const result = await createPack({
        id: newPackId(),
        title: nextPackTitle(packsRef.current),
        members: [entryMember(targetEntry), entryMember(sourceEntry)]
      })
      const pack = result?.pack
      if (!pack?.id) throw new Error('合成卡包失败')
      if (targetPosition) layoutApiRef.current?.place(packKey(pack.id), targetPosition)
      setPacks((current) => [...current, pack])
      schedulePackUndo(`已合成「${pack.title}」`, async () => {
        await deletePack(pack.id)
        layoutApiRef.current?.remove(packKey(pack.id))
        forgetPin(packKey(pack.id))
        if (sourceKey && sourceOrigin) layoutApiRef.current?.place(sourceKey, sourceOrigin)
        if (targetPosition) layoutApiRef.current?.place(entryKey(targetEntry), targetPosition)
        setPacks((current) => current.filter((row) => String(row.id) !== String(pack.id)))
        onToast?.('已撤销合成，两张卡片已回到原处')
      })
      return true
    } catch (failure) {
      onToast?.(failure?.message || '合成卡包失败')
      return false
    } finally {
      endPackBusy()
    }
  }

  async function renamePackById(pack, title) {
    if (!pack?.id) return false
    if (!beginPackBusy()) return false
    try {
      const result = await renamePack(pack.id, title)
      const updated = result?.pack
      if (!updated?.id) throw new Error('改名失败')
      replacePack(updated)
      onToast?.(`已改名为「${updated.title}」`)
      return true
    } catch (failure) {
      onToast?.(failure?.message || '卡包改名失败')
      return false
    } finally {
      endPackBusy()
    }
  }

  async function reorderPackRows(pack, members) {
    if (!pack?.id || !Array.isArray(members)) return false
    if (!beginPackBusy()) return false
    try {
      const result = await reorderPackMembers(pack.id, members.map((member) => ({
        type: member.type,
        id: member.id
      })))
      const updated = result?.pack
      if (!updated?.id) throw new Error('保存卡包顺序失败')
      replacePack(updated)
      return true
    } catch (failure) {
      onToast?.(failure?.message || '保存卡包顺序失败')
      return false
    } finally {
      endPackBusy()
    }
  }

  function openPackMember(pack, member) {
    if (!member) return
    setOpenPackId('')
    setPackRenameFocus(false)
    if (member.type === 'session') {
      onOpenRecord?.({ id: member.id, title: member.title, kind: member.kind })
      return
    }
    if (member.type === 'batch') {
      setBatchAppend(false)
      setOpenBatchId(member.id)
      return
    }
    if (member.type === 'highlight') {
      onOpenRecord?.({ id: member.session_id, title: member.session_title || member.subtitle, kind: member.kind }, member.ts)
      return
    }
    if (member.type === 'doc') {
      openDoc({ url: member.url })
    }
  }

  async function removePackMember(pack, member) {
    if (!pack?.id || !member) return
    if (!beginPackBusy()) return
    try {
      const packPosition = layoutApiRef.current?.getPosition(packKey(pack.id))
      const result = await removePackMembers(pack.id, [{ type: member.type, id: member.id }])
      const updated = result?.pack
      if (!updated?.id) throw new Error('移出卡包失败')
      replacePack(updated)
      if (packPosition) {
        layoutApiRef.current?.place(packMemberKey(member), {
          x: packPosition.x + 96,
          y: packPosition.y + 60
        })
      }
      onToast?.(`已从「${updated.title}」移出 1 张卡片`)
    } catch (failure) {
      onToast?.(failure?.message || '移出卡包失败')
    } finally {
      endPackBusy()
    }
  }

  async function dissolvePack(pack) {
    if (!pack?.id) return
    if (!beginPackBusy()) return
    try {
      const packPosition = layoutApiRef.current?.getPosition(packKey(pack.id))
      const members = Array.isArray(pack.members) ? pack.members : []
      const spots = fanPositions(packPosition || { x: 0, y: 0 }, members.length)
      const placements = {}
      if (packPosition) {
        members.forEach((member, index) => {
          if (spots[index]) placements[packMemberKey(member)] = spots[index]
        })
      }
      await deletePack(pack.id)
      if (Object.keys(placements).length) layoutApiRef.current?.placeMany(placements)
      layoutApiRef.current?.remove(packKey(pack.id))
      forgetPin(packKey(pack.id))
      withViewTransition(() => setPacks((current) => current.filter((row) => String(row.id) !== String(pack.id))))
      setOpenPackId('')
      setPackRenameFocus(false)
      onToast?.(members.length
        ? `已解散「${pack.title}」，${members.length} 张卡片移出卡包`
        : `已删除「${pack.title}」`)
    } catch (failure) {
      onToast?.(failure?.message || '解散卡包失败')
    } finally {
      endPackBusy()
    }
  }

  // 卡包「全部删除」：包内记录与会话卡、批次、标记、便利签、图片、链接卡片一起删。
  // 先出确认弹层，确认前不关闭卡包浮层；任何一项失败都保留卡包，方便刷新后重试。
  function askDeletePack(pack) {
    if (!pack?.id) return
    const plan = packDeletePlan(pack, { batches })
    if (plan.missingBatches.length) {
      onToast?.('卡包里还有批次详情没加载，正在刷新；请稍后再试')
      load(false)
      return
    }
    if (!plan.total) {
      onToast?.('空卡包没有可删除的卡片')
      return
    }
    const active = plan.activeRecords.length
    setConfirm({
      title: `全部删除「${pack.title || '卡包'}」？`,
      body: `包内 ${plan.total} 张卡片会一起删除：${packDeleteSummary(plan)}。`
        + `记录会移到废纸篓，其它卡片直接删除${active ? `；其中 ${active} 条进行中的记录会先取消` : ''}。`
        + '删除后卡包也会消失；清空废纸篓前可找回记录。',
      label: '全部删除',
      danger: true,
      run: () => deletePackContents(pack, plan)
    })
  }

  async function deletePackContents(pack, plan) {
    if (!beginPackBusy()) return
    setOpenPackId('')
    setPackRenameFocus(false)
    try {
      if (plan.activeRecords.length) onToast?.(`正在取消 ${plan.activeRecords.length} 条进行中的任务…`)
      const result = await runPackDelete(plan, {
        deleteSessions, cancelSession, cancelLink, deleteMark,
        deleteStickyNote, deleteBoardImage, deleteDocCard, deletePack
      })
      const failedKeys = new Set(result.failed.map((row) => `${row.type}:${row.id}`))
      const removedOf = (type, ids) => new Set(ids.filter((id) => !failedKeys.has(`${type}:${id}`)))
      const goneNotes = removedOf('note', plan.notes)
      const goneImages = removedOf('image', plan.images)
      const goneDocs = removedOf('doc', plan.docs)
      const goneMarks = removedOf('highlight', plan.marks)
      // load() 只刷新记录/批次/文档；便利签、图片、标记仍由 revision effect 拉取，
      // 所以这里先按执行结果就地摘掉，再让 revision 统一校准，避免删完整包还留着一张卡。
      withViewTransition(() => {
        setNotes((current) => current.filter((row) => !goneNotes.has(String(row.id))))
        setImages((current) => current.filter((row) => !goneImages.has(String(row.id))))
        setHighlights((current) => current.filter((row) => !goneMarks.has(String(row.id))))
        if (goneDocs.size) {
          const ids = new Set([...goneDocs].map((key) => `doc:${key}`))
          setData((current) => (current
            ? { ...current, documents: (current.documents || []).filter((row) => !ids.has(String(row.id))) }
            : current))
        }
      })
      if (!result.failed.length) {
        layoutApiRef.current?.remove(packKey(pack.id))
        forgetPin(packKey(pack.id))
        withViewTransition(() => setPacks((current) => current.filter((row) => String(row.id) !== String(pack.id))))
        onToast?.(`已全部删除「${pack.title}」，共 ${plan.total} 张卡片`)
      } else {
        const removed = result.deletedRecords + result.deletedCards
        onToast?.(removed
          ? `已删除 ${removed} 张，${result.failed.length} 项失败；卡包已保留`
          : `全部删除失败：${result.failed[0]?.message || '请稍后重试'}`)
      }
      setLocalRevision((value) => value + 1)
    } catch (failure) {
      onToast?.(failure?.message || '全部删除失败')
      load(false)
    } finally {
      endPackBusy()
    }
  }

  function askCardId(type, item) {
    if (!item?.id) return ''
    if (type === 'session' || type === 'doc') return String(item.id)
    if (type === 'pack') return `pack:${item.id}`
    return `${type}:${item.id}`
  }

  async function askAgentAboutCard(type, item) {
    if (askingCardRef.current) {
      notify.info('正在准备 @ 卡片，请稍候…', { duration: 2000 })
      return
    }
    const cardId = askCardId(type, item)
    if (!cardId) {
      onToast?.('这张卡片还没有可用的标识')
      return
    }
    askingCardRef.current = true
    const toastId = notify.loading('正在准备 @ 卡片…')
    try {
      const synced = await syncCards()
      if (synced && synced.ok === false) {
        throw new Error(synced.errors?.[0]?.message || '卡片文件同步失败')
      }
      const result = await listCards('', { id: cardId, limit: 1 })
      const card = result?.cards?.[0]
      if (!card?.path) throw new Error('这张卡片还没有生成可 @ 的文件，请稍后再试')
      await openCardAgentDraft(card, { path: dataDir })
      notify.dismiss(toastId)
    } catch (failure) {
      notify.dismiss(toastId)
      notify.error(failure?.message || '无法在 Agent 中 @ 这张卡片')
    } finally {
      askingCardRef.current = false
    }
  }

  function packMenu(pack, event) {
    const key = packKey(pack.id)
    openMenu(event, [
      { id: 'ask-pack', label: '基于此卡包提问', hint: '在 Agent 中 @它', onSelect: () => askAgentAboutCard('pack', pack) },
      { separator: true },
      { id: 'open-pack', label: '打开卡包', onSelect: () => openPackOverlay(pack) },
      { id: 'rename-pack', label: '重命名', onSelect: () => openPackOverlay(pack, true) },
      pinAction(key),
      { separator: true },
      {
        id: 'dissolve-pack',
        label: Number(pack.count) > 0 ? '解散卡包' : '删除卡包',
        hint: Number(pack.count) > 0 ? '卡片不删除' : '',
        danger: true,
        onSelect: () => dissolvePack(pack)
      },
      ...(Number(pack.count) > 0 ? [{
        id: 'delete-pack-all',
        label: '全部删除',
        hint: '连同卡片一起删',
        danger: true,
        onSelect: () => askDeletePack(pack)
      }] : [])
    ])
  }

  function blankPackMenu(event, point) {
    openMenu(event, [{
      id: 'new-pack',
      label: '新建卡包',
      hint: '把卡片拖进来',
      onSelect: () => createEmptyPack(point)
    }])
  }

  function boardEntryMenu(entry, event) {
    const key = `${entry.type}-${entry.item.id}`
    const isQuote = entry.type === 'highlight' && entry.item.origin === 'quote'
    const actions = isQuote
      ? [pinAction(key)]
      : [
        { id: 'ask-card', label: '基于此卡片提问', hint: '在 Agent 中 @它', onSelect: () => askAgentAboutCard(entry.type, entry.item) },
        { separator: true },
        pinAction(key)
      ]
    if (entry.type === 'highlight') {
      actions.push({ id: 'open', label: '打开记录', onSelect: () => onOpenRecord({ id: entry.item.session_id, title: entry.item.session_title, kind: entry.item.kind }, entry.item.ts) })
    }
    if (entry.type === 'note') {
      actions.push({ id: 'delete', label: '删除便利签', onSelect: () => removeNote(entry.item) })
    }
    if (entry.type === 'image') {
      actions.push({ id: 'delete', label: '删除图片卡', onSelect: () => removeImage(entry.item) })
    }
    openMenu(event, actions)
  }

  function batchMenu(entry, event) {
    const key = `batch-${entry.item.id}`
    openMenu(event, [
      { id: 'ask-batch', label: '基于此卡片提问', hint: '在 Agent 中 @它', onSelect: () => askAgentAboutCard('batch', entry.item) },
      { separator: true },
      pinAction(key), { separator: true },
      { id: 'open', label: '打开批次', onSelect: () => { setBatchAppend(false); setOpenBatchId(entry.item.id) } },
      { id: 'append-batch', label: '加入新链接', onSelect: () => { setBatchAppend(true); setOpenBatchId(entry.item.id) } },
      { separator: true },
      { id: 'delete-batch', label: '全部删除', danger: true, onSelect: () => askDeleteBatch(entry.item) }
    ])
  }

  async function addNote({ text, x, y, toast }) {
    try {
      const note = await createStickyNote({ text, x, y })
      setNotes((current) => [...current, note])
      onToast?.(typeof toast === 'function' ? toast(note) : (toast || '便利签已贴上'))
      return note
    } catch (failure) {
      onToast?.(failure?.message || '便利签保存失败')
      return null
    }
  }

  // 双击便利签 / 待办：就地在卡片附近打开同一个编辑器，保存后按新文本重新判定待办。
  function openNoteEditor(note, event) {
    const host = homeRef.current
    if (!host || !note) return
    const rect = host.getBoundingClientRect()
    const left = Number(event?.clientX) - rect.left
    const top = Number(event?.clientY) - rect.top
    setNoteEditor({
      note,
      text: String(note.text || ''),
      left: Math.max(8, Math.min(Math.max(8, rect.width - 308), Number.isFinite(left) ? left : rect.width / 2)),
      top: Math.max(8, Math.min(Math.max(8, rect.height - 208), Number.isFinite(top) ? top : rect.height / 2))
    })
  }

  async function editNote(note, text) {
    const previous = notes
    const checked = Array.isArray(note.checked) ? note.checked : []
    setNotes((current) => current.map((row) => (row.id === note.id ? { ...row, text } : row)))
    try {
      const updated = await updateStickyNote(note.id, { text, checked })
      setNotes((current) => current.map((row) => (row.id === note.id ? { ...row, ...updated } : row)))
      onToast?.(updated?.kind === 'todo' ? '待办清单已更新' : '便利签已更新')
    } catch (failure) {
      setNotes(previous)
      onToast?.(failure?.message || '便利签保存失败')
    }
  }

  function saveNoteEditor() {
    const value = noteEditor?.text?.trim()
    const note = noteEditor?.note
    setNoteEditor(null)
    if (!note || !value) return
    editNote(note, value)
  }

  async function toggleNote(note, index) {
    const checked = (note.checked || []).slice()
    checked[index] = !checked[index]
    setNotes((current) => current.map((row) => row.id === note.id ? { ...row, checked } : row))
    try {
      await updateStickyNote(note.id, { checked })
    } catch (failure) {
      setNotes((current) => current.map((row) => row.id === note.id ? note : row))
      onToast?.(failure?.message || '待办状态保存失败')
    }
  }

  // 卡片删除统一走应用内确认弹层：取消 / 确认；不用浏览器原生 confirm（按钮是英文 Cancel/OK）。
  function askDeleteCard({ title, body, run }) {
    setConfirm({ title, body, label: '确认', danger: true, run })
  }

  function removeNote(note) {
    const label = note?.kind === 'todo' ? '待办清单' : '便利签'
    askDeleteCard({
      title: `删除这张${label}？`,
      body: `${label}会从摘录墙上移除，删除后无法恢复。`,
      run: () => dropNote(note)
    })
  }

  async function dropNote(note) {
    const previous = notes
    withViewTransition(() => setNotes((current) => current.filter((row) => row.id !== note.id)))
    try {
      await deleteStickyNote(note.id)
    } catch (failure) {
      setNotes(previous)
      onToast?.(failure?.message || '便利签删除失败')
    }
  }

  async function addImages(files, point = { x: 0, y: 0 }) {
    let index = 0
    for (const file of files) {
      if (!looksLikeImageFile(file)) continue
      try {
        const size = await imageDimensions(file)
        const image = await uploadBoardImage(file, {
          x: Math.max(0, (point.x || 0) + index * 28),
          y: Math.max(0, (point.y || 0) + index * 22),
          width: size.width,
          height: size.height
        })
        setImages((current) => [...current, image])
        index += 1
      } catch (failure) {
        onToast?.(failure?.message || '图片上传失败')
        break
      }
    }
    if (index > 0) onToast?.(index > 1 ? `已添加 ${index} 张图片` : '已添加图片卡')
  }

  function removeImage(image) {
    askDeleteCard({
      title: '删除这张图片卡？',
      body: '图片会从摘录墙上移除，删除后无法恢复。',
      run: () => dropImage(image)
    })
  }

  async function dropImage(image) {
    const previous = images
    withViewTransition(() => setImages((current) => current.filter((row) => row.id !== image.id)))
    try {
      await deleteBoardImage(image.id)
    } catch (failure) {
      setImages(previous)
      onToast?.(failure?.message || '图片删除失败')
    }
  }

  async function copyLink(url) {
    try {
      await navigator.clipboard.writeText(url)
      onToast?.('已复制链接')
    } catch (failure) {
      onToast?.(failure?.message || '复制失败')
    }
  }

  const openBatch = React.useMemo(
    () => batches.find((batch) => batch.id === openBatchId) || null,
    [batches, openBatchId]
  )
  const count = entries.length
  const dockCounts = {
    active: data?.stats?.active ?? items.filter(isActiveTask).length,
    live: data?.stats?.live || 0,
    link_video: data?.stats?.link_video || 0,
    meeting: data?.stats?.meeting || 0,
    doc: (data?.documents || []).length,
    mark: highlights.length,
    note: notes.length,
    pack: packs.length
  }
  function askDelete(item) {
    if (!item || isActiveTask(item)) return
    setConfirm({
      title: `删除「${item.title || item.id}」？`,
      body: '媒体、截图、转写与标记会移到废纸篓，清空废纸篓前可找回。',
      label: '移到废纸篓',
      danger: true,
      run: async () => {
        const previous = items
        withViewTransition(() => setItems((current) => current.filter((row) => row.id !== item.id)))
        try {
          await deleteSession(item.id)
          onToast?.('已移到废纸篓')
          load(false)
        } catch (failure) {
          setItems(previous)
          onToast?.(failure?.message || '删除失败')
        }
      }
    })
  }

  // 链接卡片（飞书文档/公众号/网页）删除：数据库记录、正文快照和 @ 卡片一起删。
  function askDeleteDoc(doc) {
    if (!doc) return
    const key = doc.key || String(doc.id || '').replace(/^doc:/, '')
    if (!key) {
      onToast?.('这张链接卡片缺少标识，无法删除')
      return
    }
    setConfirm({
      title: `删除「${doc.title || '链接卡片'}」？`,
      body: '链接卡片和正文快照会从摘录墙上移除，原始网页不受影响；删除后无法恢复。',
      label: '删除卡片',
      danger: true,
      run: async () => {
        const previous = data
        withViewTransition(() => setData((current) => (current
          ? { ...current, documents: (current.documents || []).filter((row) => String(row.id) !== String(doc.id)) }
          : current)))
        try {
          await deleteDocCard(key)
          onToast?.('已删除链接卡片')
          load(false)
        } catch (failure) {
          setData(previous)
          onToast?.(failure?.message || '删除链接卡片失败')
        }
      }
    })
  }

  async function retryBatchFailed(batch) {
    const batchId = batch?.id
    if (!batchId || retryingBatchesRef.current.has(batchId)) return
    const ids = (batch.members || [])
      .filter((member) => member?.id && member.status === 'error')
      .map((member) => member.id)
    if (!ids.length) {
      onToast?.('这批没有失败的记录')
      return
    }
    retryingBatchesRef.current.add(batchId)
    setRetryingBatches((current) => ({ ...current, [batchId]: true }))
    try {
      // 逐条重新入队；某一条仍在处理中（409）不影响其他失败项。
      const settled = await Promise.allSettled(ids.map((id) => retryLink(id)))
      const queued = settled.filter((row) => row.status === 'fulfilled').length
      const failed = settled.length - queued
      if (failed) {
        const reason = settled.find((row) => row.status === 'rejected')?.reason?.message || ''
        onToast?.(t('batch.retryPartial').replace('{n}', String(queued)).replace('{m}', String(failed))
          + (reason ? `：${reason}` : ''))
      } else {
        onToast?.(t('batch.retryQueued').replace('{n}', String(queued)))
      }
      await load(false)
    } catch (failure) {
      onToast?.(failure?.message || String(failure))
    } finally {
      retryingBatchesRef.current.delete(batchId)
      setRetryingBatches((current) => {
        const next = { ...current }
        delete next[batchId]
        return next
      })
    }
  }

  function askDeleteBatch(batch) {
    const ids = (batch?.members || []).map((member) => member.id).filter(Boolean)
    if (!ids.length) {
      onToast?.('这批记录已经删除')
      return
    }
    const active = Number(batch.active) || 0
    setOpenBatchId('')
    setBatchAppend(false)
    setConfirm({
      title: `全部删除「${batch.title || '批量视频'}」？`,
      body: active
        ? `共 ${ids.length} 条，其中 ${active} 条仍在处理中；会先取消，再把整批移到废纸篓。清空废纸篓前可找回。`
        : `共 ${ids.length} 条记录，会整批移到废纸篓；清空废纸篓前可找回。`,
      label: '全部删除',
      danger: true,
      run: async () => {
        const previousBatches = batches
        const previousItems = items
        withViewTransition(() => {
          setBatches((current) => current.filter((row) => row.id !== batch.id))
          setItems((current) => current.filter((row) => !ids.includes(row.id)))
        })
        onToast?.(active ? '正在取消并删除…' : '正在移到废纸篓…')
        try {
          const running = (batch.members || []).filter((member) => (
            ['queued', 'waiting_for_slot', 'preparing', 'downloading', 'transcribing', 'finalizing'].includes(member.status)
          ))
          await Promise.allSettled(running.map((member) => cancelLink(member.id)))
          let result = await deleteSessions(ids)
          for (let attempt = 1; attempt < 8 && result?.failed?.length; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 500))
            result = await deleteSessions(ids)
          }
          const count = Number(result?.count) || 0
          if (result?.failed?.length) {
            onToast?.(`已删除 ${count} 条，${result.failed.length} 条失败；稍后重试`)
            load(false)
          } else {
            onToast?.(`已删除 ${count || ids.length} 条`)
            load(false)
          }
        } catch (failure) {
          setBatches(previousBatches)
          setItems(previousItems)
          onToast?.(failure?.message || '删除失败')
          load(false)
        }
      }
    })
  }

  async function openDoc(doc) {
    if (!doc?.url) return
    try {
      await openExternal('url', doc.url)
    } catch {
      try {
        window.open(doc.url, '_blank', 'noopener')
      } catch {
        onToast?.('无法打开链接')
      }
    }
  }

  function startCardRename(item) {
    if (!item?.id) return
    cardRenameTargetRef.current = String(item.id)
    setRenamingCardId(String(item.id))
    setCardRenameDraft(item.title || '')
  }

  function cancelCardRename() {
    cardRenameTargetRef.current = ''
    setRenamingCardId('')
    setCardRenameDraft('')
  }

  async function commitCardRename(item) {
    if (!item?.id || cardRenameTargetRef.current !== String(item.id)) return
    const next = cardRenameDraft.trim()
    // 先清掉编辑态：回车提交后输入框失焦会再触发一次 onBlur，这里必须幂等。
    cardRenameTargetRef.current = ''
    setRenamingCardId('')
    setCardRenameDraft('')
    if (!next || next === item.title) return
    const previous = item.title || ''
    setItems((current) => current.map((row) => (
      String(row.id) === String(item.id) ? { ...row, title: next } : row
    )))
    try {
      await renameSession(item.id, next)
      onToast?.(`已重命名为「${next}」`)
      // 首页卡片和资料库是同一条记录：同步一份 @ 卡片文件，让 @ 菜单立刻显示新标题。
      syncCards().catch(() => {})
      load(false)
    } catch (failure) {
      setItems((current) => current.map((row) => (
        String(row.id) === String(item.id) ? { ...row, title: previous } : row
      )))
      onToast?.(failure?.message || '重命名失败')
    }
  }

  function cardMenu(item, event) {
    const pinKey = `session-${item.id}`
    openMenu(event, [
      { id: 'ask-card', label: '基于此卡片提问', hint: '在 Agent 中 @它', onSelect: () => askAgentAboutCard('session', item) },
      { separator: true },
      pinAction(pinKey), { separator: true },
      { id: 'open', label: '打开记录', onSelect: () => onOpenRecord(item) },
      { id: 'rename', label: '重命名', onSelect: () => startCardRename(item) },
      ...(item.source_url ? [{ id: 'copy', label: '复制链接', onSelect: () => copyLink(item.source_url) }] : []),
      ...(isActiveTask(item) ? [] : [{ id: 'delete', label: '删除记录', onSelect: () => askDelete(item) }]),
      { separator: true },
      { id: 'reveal', label: '在 Finder 中显示记录目录', onSelect: async () => {
        try { await revealRecord(item.id); onToast?.('已在 Finder 中显示') }
        catch (failure) { onToast?.(failure?.message || '无法显示记录目录') }
      } }
    ])
  }

  const hero = <Hero stats={data?.stats} items={items} t={t} onFilter={pickKind} onOpenRecord={onOpenRecord}
    onCaptureCreated={onCaptureCreated}
    onCaptureSubmitted={() => load(false)} library={library} dataDir={dataDir} active={active} />
  function docMenu(doc, event) {
    const pinKey = `doc-${doc.id || (doc.key ? `doc:${doc.key}` : '')}`
    openMenu(event, [
      { id: 'ask-doc', label: '基于此卡片提问', hint: '在 Agent 中 @它', onSelect: () => askAgentAboutCard('doc', doc) },
      { separator: true },
      pinAction(pinKey), { separator: true },
      { id: 'open-doc', label: '打开链接', onSelect: () => openDoc(doc) },
      ...(doc.url ? [{ id: 'copy-doc', label: '复制链接', onSelect: () => copyLink(doc.url) }] : []),
      { separator: true },
      { id: 'delete-doc', label: '删除链接卡片', danger: true, onSelect: () => askDeleteDoc(doc) }
    ])
  }

  // options.packMode：卡包浮层里复用同一张卡，但去掉删除/复制/右键等墙面动作。
  const renderEntry = (entry, options = {}) => {
    const packMode = Boolean(options.packMode)
    const openMember = options.onOpenMember
    if (entry.type === PACK_TYPE) {
      return <PackCard item={entry.item} memberEntries={rawEntryByKey} t={t}
        onOpen={(pack) => openPackOverlay(pack)}
        onMenu={(event) => packMenu(entry.item, event)}
        onDeleteAll={() => askDeletePack(entry.item)} />
    }
    if (entry.type === 'batch') {
      return <BatchCard item={entry.item} focused={!packMode && focusedBatchId === entry.item.id}
        t={t}
        retrying={Boolean(retryingBatches[entry.item.id])}
        onOpen={packMode ? () => openMember?.(entry) : (batch) => { setBatchAppend(false); setOpenBatchId(batch.id) }}
        onMenu={packMode ? undefined : (event) => batchMenu(entry, event)}
        onDelete={packMode ? undefined : askDeleteBatch}
        onRetry={packMode ? undefined : retryBatchFailed} />
    }
    if (entry.type === 'note') {
      return <StickyCard note={entry.item} onToggle={toggleNote}
        onDelete={packMode ? undefined : removeNote}
        onEdit={packMode ? undefined : openNoteEditor}
        onMenu={packMode ? undefined : (event) => boardEntryMenu(entry, event)} />
    }
    if (entry.type === 'image') {
      return <ImageCard image={entry.item}
        onDelete={packMode ? undefined : removeImage}
        onMenu={packMode ? undefined : (event) => boardEntryMenu(entry, event)} />
    }
    if (entry.type === 'highlight') {
      return <HighlightCard item={entry.item}
        onOpen={packMode ? () => openMember?.(entry) : onOpenRecord}
        onMenu={packMode ? undefined : (event) => boardEntryMenu(entry, event)} />
    }
    if (entry.type === 'doc') {
      return <DocWallCard doc={entry.item} onOpen={packMode ? () => openMember?.(entry) : openDoc}
        onDelete={packMode ? undefined : askDeleteDoc}
        onMenu={packMode ? undefined : docMenu} t={t} />
    }
    return <SessionCard item={entry.item} t={t}
      onOpen={packMode ? () => openMember?.(entry) : onOpenRecord}
      onCopyLink={packMode ? undefined : copyLink}
      onDelete={packMode ? undefined : askDelete}
      onMenu={packMode ? undefined : cardMenu}
      renaming={!packMode && renamingCardId === String(entry.item.id)}
      renameDraft={cardRenameDraft}
      onRenameChange={setCardRenameDraft}
      onRenameCommit={() => commitCardRename(entry.item)}
      onRenameCancel={cancelCardRename} />
  }

  const scatterVisible = mode === 'scatter' && allEntries.length > 0
  const effectiveMode = scatterVisible ? 'scatter' : 'feed'
  const booting = loading && !data

  return (
    <div className={`mc-home ${effectiveMode === 'scatter' ? 'is-scatter' : 'is-feed'}${booting ? ' is-booting' : ''}`} ref={homeRef}>
      {/* C5: hold the first-load skeleton for a short fade while the real page
          is already mounted underneath, instead of swapping the two branches. */}
      <Presence open={booting} duration={220}>
        {booting ? <HomeBoot /> : null}
      </Presence>
      {booting ? null : (
        <>
      {scatterVisible ? (
        <>
          <Presence open={Boolean(error)} duration={240}>
            {error ? <HomeErrorBlock error={error} onRetry={() => load(true)} /> : null}
          </Presence>
          <SetupProgressCards variant="scatter" revision={localRevision} active={active} />
          <ScatterCanvas
            active={active}
            skipInitialEntrance={scatterSeenRef.current && mode === 'scatter'}
            entries={allEntries}
            visibleKeys={visibleKeys}
            hero={hero}
            renderEntry={renderEntry}
            onCreateNote={addNote}
            onDropImages={addImages}
            pastePointRef={pastePointRef}
            pins={pins}
            pinningKey={pinFlash}
            focusKey={focusedBatchId ? `batch-${focusedBatchId}` : focusedNoteId ? `note-${focusedNoteId}` : ''}
            onShowAll={() => pickKind('all')}
            onToast={onToast}
            onMergeCards={mergeCards}
            onBlankContextMenu={blankPackMenu}
            layoutApiRef={layoutApiRef}
          />
        </>
      ) : (
        <div className="mc-home-scroll">
          {hero}
          <SetupProgressCards variant="feed" revision={localRevision} active={active} />
          <Presence open={Boolean(error)} duration={240}>
            {error ? <HomeErrorBlock error={error} onRetry={() => load(true)} /> : null}
          </Presence>
          <Presence open={!error && entries.length === 0 && wallRows.length === 0} duration={240}>
            {!error && entries.length === 0 && wallRows.length === 0 ? (
              <HomeEmptyBlock filterEmpty={Boolean(data?.stats?.total)} t={t}
                onNewCapture={onNewCapture} onShowAll={() => pickKind('all')} />
            ) : null}
          </Presence>
          {wallRows.length > 0 ? (
            <div className={`mc-home-wall${wallIntro ? ' mc-home-wall--initial' : ''}`} ref={wallRef}>
              {wallRows.map((row) => {
                const entry = row.item
                const pinned = Boolean(pins[`${entry.type}-${entry.item.id}`])
                const active = (entry.type === 'session' && isActiveTask(entry.item))
                  || (entry.type === 'batch' && Number(entry.item.active) > 0)
                  || (entry.type === PACK_TYPE && Number(entry.item.active_count) > 0)
                return (
                  <div className={`mc-home-cell${pinned ? ' is-pinned' : ''}${pinned && pinFlash === `${entry.type}-${entry.item.id}` ? ' is-pinning' : ''}${active ? ' is-active' : ''}${row.leaving ? ' is-leaving' : ''}`}
                    data-flip-id={row.leaving ? undefined : entryKey(entry)}
                    data-exit-id={entryKey(entry)}
                    data-mc-leaving={row.leaving ? 'true' : undefined}
                    aria-hidden={row.leaving ? 'true' : undefined}
                    style={row.style}
                    data-active={active ? 'true' : undefined}
                    data-batch-id={entry.type === 'batch' ? entry.item.id : undefined}
                    data-note-id={entry.type === 'note' ? entry.item.id : undefined}
                    data-pack-id={entry.type === PACK_TYPE ? entry.item.id : undefined}
                    key={`${entry.type}-${entry.item.id}`}>
                    {pinned && !row.leaving ? <PinMark /> : null}
                    {renderEntry(entry, row.leaving ? { packMode: true } : undefined)}
                  </div>
                )
              })}
            </div>
          ) : null}
          {items.length >= FEED_PAGE_SIZE ? (
            <div ref={sentinel} className="mc-home-more" data-state={moreError ? 'error' : more ? 'loading' : feedDone ? 'done' : 'idle'}>
              {moreError
                ? <button type="button" className="mc-home-ghost" onClick={retryMore}>加载失败，点击重试</button>
                : more ? '正在加载…' : feedDone ? '没有更多了' : '继续下滑'}
            </div>
          ) : null}
        </div>
      )}
      <div className="mc-home-dock" role="toolbar" aria-label="摘录墙视图">
        <div className="mc-home-seg" role="tablist" aria-label="展示方式">
          <button type="button" role="tab" aria-selected={effectiveMode === 'feed'} data-active={effectiveMode === 'feed'} onClick={() => withViewTransition(() => setMode('feed'))}>信息流</button>
          <button type="button" role="tab" aria-selected={effectiveMode === 'scatter'} data-active={effectiveMode === 'scatter'} onClick={() => withViewTransition(() => setMode('scatter'))}>散落</button>
        </div>
        <span className="mc-home-dock-sep" />
        <div className="mc-home-chips" role="tablist" aria-label="筛选">
          <button type="button" role="tab" aria-selected={kind === 'all'} data-active={kind === 'all'}
            onClick={() => pickKind('all')}>全部</button>
          <span className="mc-home-chip-sep" aria-hidden="true" />
          {RECORD_FILTERS.map((filter) => (
            <FilterChip key={filter.id} filter={filter} kind={kind} count={dockCounts[filter.id]} onPick={pickKind} />
          ))}
          <span className="mc-home-chip-sep" aria-hidden="true" />
          {CARD_FILTERS.map((filter) => (
            <FilterChip key={filter.id} filter={filter} kind={kind} count={dockCounts[filter.id]} onPick={pickKind} />
          ))}
          {kind === 'active' ? (
            <button type="button" role="tab" aria-selected data-active onClick={() => pickKind('all')}>
              进行中 <b className="mc-home-chip-count">{dockCounts.active ?? 0}</b>
            </button>
          ) : null}
        </div>
        <select className="mc-home-sort" value={sort} onChange={(event) => setSort(event.target.value)} aria-label="排序">
          <option value="recent">最近</option>
          <option value="longest">最长</option>
          <option value="marks">金句最多</option>
        </select>
        <span className="mc-home-dock-count">{count} 条</span>
        <button type="button" className="mc-home-add" aria-label="新建采集" title="新建采集" onClick={() => onNewCapture({})}>＋</button>
      </div>
      <Presence open={Boolean(clipboard.link || clipboard.batch)} duration={180}>
        {clipboard.link || clipboard.batch ? <ClipSuggest clipboard={clipboard} /> : null}
      </Presence>
      <Presence open={Boolean(packUndo)}>
        {packUndo ? <PackUndoBar key={packUndo.id} undo={packUndo} onUndo={runPackUndo} /> : null}
      </Presence>
      <Presence open={Boolean(noteEditor)}>
      {noteEditor ? (
        <NoteEditor
          key={noteEditor.note?.id || 'note'}
          left={noteEditor.left}
          top={noteEditor.top}
          text={noteEditor.text}
          title={noteEditor.note?.kind === 'todo' ? '编辑待办清单' : '编辑便利签'}
          hint="保存后自动识别 “- ” 开头的待办条目"
          onChange={(text) => setNoteEditor((current) => (current ? { ...current, text } : current))}
          onCancel={() => setNoteEditor(null)}
          onSave={saveNoteEditor}
        />
      ) : null}
      </Presence>
      <ContextMenu menu={menu} onClose={closeMenu} />

      <Presence open={Boolean(openPack)}>
      {openPack ? (
        <PackOverlay pack={openPack} t={t}
          busy={packBusy}
          renameFocus={packRenameFocus}
          menuOpen={Boolean(menu)}
          memberEntries={rawEntryByKey}
          renderEntry={renderEntry}
          onOpenMenu={openMenu}
          onAskMember={(member) => askAgentAboutCard(member?.type, member)}
          onClose={() => { setOpenPackId(''); setPackRenameFocus(false) }}
          onOpenMember={openPackMember}
          onRemoveMember={removePackMember}
          onDissolve={dissolvePack}
          onDeleteAll={askDeletePack}
          onRename={(title) => renamePackById(openPack, title)}
          onReorder={(members) => reorderPackRows(openPack, members)} />
      ) : null}
      </Presence>

      <Presence open={Boolean(openBatch)}>
      {openBatch ? (
        <BatchOverlay batch={openBatch} t={t}
          initialAppending={batchAppend}
          retrying={Boolean(retryingBatches[openBatch.id])}
          onRetry={retryBatchFailed}
          onClose={() => { setOpenBatchId(''); setBatchAppend(false) }}
          onRefresh={() => load(false)}
          onDeleteAll={askDeleteBatch}
          onOpenRecord={(member) => { setOpenBatchId(''); setBatchAppend(false); onOpenRecord(member) }} />
      ) : null}
      </Presence>

      <Presence open={Boolean(confirm)}>
      {confirm ? (
        <ConfirmDialog
          open
          onOpenChange={(next) => { if (!next) setConfirm(null) }}
          title={confirm.title}
          description={confirm.body}
          confirmLabel={confirm.label}
          cancelLabel="取消"
          danger={Boolean(confirm.danger)}
          onConfirm={() => {
            const run = confirm.run
            run?.()
          }}
        />
      ) : null}
      </Presence>
        </>
      )}
    </div>
  )
}
