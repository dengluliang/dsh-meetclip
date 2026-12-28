import {
  addLinks, createSession, deps, importMeeting, importMeetings, listSessions, meetingOptions, pickFile,
  precheckLive, previewLink, startSession, uploadFile
} from '../lib/api.js'
import { bytes, clock, dateTime, duration } from '../lib/format.js'
import { LinkCardForm } from './capture/LinkCardForm.jsx'
import { LoginRequiredNotice } from './login/LoginRequiredNotice.jsx'
import { initialLanguage } from '../lib/language.js'
import { openSettings } from '../lib/settings-bus.js'
import { linkBatchLeftovers, linkBatchSummary, submittableEntries } from '../lib/link-batch.js'
import { MAX_BATCH_LINKS, parseLinks, platformLabel, skipSummary } from '../lib/links.js'
import {
  MAX_MEETING_FILES, batchImportBody, defaultPackTitle, filesFromPaths, mediaKind,
  mergeMeetingFiles, singleImportBody, titleFromName
} from '../lib/meetingFiles.js'
import { Dialog } from '../interaction/dialog.jsx'

const KINDS = ['launch', 'video', 'meeting', 'doc']

// 视频表单：链接填进来就等于「我要导入」，所以预读全自动跑，不再让用户一条条点。
// 400ms 防抖躲开打字过程，最多 3 条并发，免得一次贴 50 条就打 50 个请求。
const AUTO_PREVIEW_DELAY = 400
const AUTO_PREVIEW_CONCURRENCY = 3

// 同一个采集表单可能同时出现在弹窗和内联面板里，错误 id 必须按实例唯一。
let formSerial = 0
function useFormId() {
  const ref = React.useRef(0)
  if (!ref.current) ref.current = ++formSerial
  return ref.current
}

export function NewCaptureDialog({ t, onClose, onCreated, onSubmitted, statusData, initialUrl = '', initialUrls = null, initialKind = '' }) {
  const [busy, setBusy] = React.useState(false)
  const [kind, setKind] = React.useState(() => {
    if (initialKind) return initialKind
    // 一组链接只可能是批量视频：直接落在「视频链接」表单上。
    if (initialUrls?.length) return 'video'
    if (initialUrl) return 'launch'
    const preferred = localStorage.getItem('meetclip.newKindDefault') || 'remember'
    if (preferred !== 'remember') return preferred
    return localStorage.getItem('meetclip.newKind') || 'launch'
  })
  const [options, setOptions] = React.useState(null)
  const [optionsError, setOptionsError] = React.useState('')
  const [health, setHealth] = React.useState({ depsReady: null, asrReady: null, active: 0 })

  React.useEffect(() => {
    let cancelled = false
    let timer = null
    async function load() {
      try {
        const value = await meetingOptions()
        if (cancelled) return
        setOptions(value)
        setOptionsError('')
        if (!value?.asr_ready) timer = setTimeout(load, 3000)
      } catch (failure) {
        if (!cancelled) {
          setOptionsError(failure?.message || String(failure))
          timer = setTimeout(load, 4000)
        }
      }
    }
    load()
    return () => { cancelled = true; if (timer) clearTimeout(timer) }
  }, [])

  React.useEffect(() => {
    let cancelled = false
    async function loadHealth() {
      const next = { depsReady: null, asrReady: null, active: 0 }
      try {
        const value = await deps()
        next.depsReady = Boolean(value?.ready ?? (value?.yt_dlp && value?.ffmpeg))
      } catch {}
      try {
        const options = await meetingOptions()
        next.asrReady = Boolean(options?.asr_ready)
      } catch {}
      try {
        const rows = await listSessions()
        next.active = (Array.isArray(rows) ? rows : []).filter((row) => ['queued', 'recording', 'processing'].includes(row.status)).length
      } catch {}
      if (!cancelled) setHealth(next)
    }
    loadHealth()
    return () => { cancelled = true }
  }, [])

  function handleKeyDown(event) {
    if (event.key !== 'Enter' || event.shiftKey) return
    if (event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229) return
    const target = event.target
    const tag = target?.tagName
    if (!(tag === 'INPUT' || target?.isContentEditable)) return
    if (/^(file|checkbox|radio|button|submit|reset)$/.test(target.type || '')) return
    const submit = [...document.querySelectorAll('.mc-new-body [data-new-submit="true"]')]
      .find((button) => !button.disabled && !button.closest('[hidden]'))
    if (submit) { event.preventDefault(); submit.click() }
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose?.() }} label={t('new.title')}
      className="mc-modal mc-new-modal" closeOnOutside={false} dismissOnEscape={!busy}
      contentProps={{ onKeyDown: handleKeyDown }}>
      <div className="mc-modal-head">
          <div className="mc-new-tabs" role="tablist">
            {KINDS.map((id) => (
              <button key={id} type="button" role="tab" className="mc-tab mc-new-tab"
                data-active={kind === id} aria-selected={kind === id} onClick={() => { setKind(id); localStorage.setItem('meetclip.newKind', id) }}>
                {t(`new.${id}`)}
              </button>
            ))}
          </div>
          <button type="button" className="mc-icon-button" disabled={busy} onClick={onClose} aria-label={t('new.close')}>×</button>
        </div>

        <div className="mc-new-body">
          {health.depsReady === false && (kind === 'launch' || kind === 'video') ? (
            <div className="mc-notice" data-tone="error">缺少采集组件（yt-dlp / ffmpeg），请在首页「配置进度」中安装。</div>
          ) : null}
          {health.asrReady === false && kind !== 'video' && kind !== 'doc' ? (
            <div className="mc-notice" data-tone="warn">
              云端语音未配置：仍可保存音视频与截图，配置后可重新转写。
              <button type="button" className="mc-link-button" onClick={() => openSettings({ tab: 'models' })}>去配置模型</button>
            </div>
          ) : null}
          {health.active > 0 && kind !== 'doc' ? (
            <div className="mc-notice" data-tone="info">已有 {health.active} 个任务在运行，新任务会排队；直播轮到后才开始采集。</div>
          ) : null}
          <div hidden={kind !== 'launch'}>
            <LaunchForm t={t} health={health} initialUrl={kind === 'launch' ? initialUrl : ''} onClose={onClose} onCreated={onCreated} onBusyChange={setBusy} />
          </div>
          <div hidden={kind !== 'video'}>
            <VideoForm t={t} options={options} initialUrl={kind === 'video' ? initialUrl : ''}
              initialText={kind === 'video' && initialUrls?.length ? initialUrls.join('\n') : ''}
              onClose={onClose} onCreated={onCreated} onSubmitted={onSubmitted} onBusyChange={setBusy} />
          </div>
          <div hidden={kind !== 'meeting'}>
            <MeetingForm t={t} options={options} optionsError={optionsError} onClose={onClose} onCreated={onCreated} onBusyChange={setBusy} />
          </div>
          <div hidden={kind !== 'doc'}>
            <LinkCardForm t={t} initialUrl={kind === 'doc' ? initialUrl : ''} onClose={onClose} onCreated={onCreated} onBusyChange={setBusy} />
          </div>
      </div>
    </Dialog>
  )
}

export function LaunchForm({ t, health, initialUrl = '', onClose, onCreated, onBusyChange }) {
  const formId = useFormId()
  const launchErrorId = `mc-launch-error-${formId}`
  const previewErrorId = `mc-launch-preview-error-${formId}`
  const [url, setUrl] = React.useState(initialUrl)
  const [result, setResult] = React.useState(null)
  const [checking, setChecking] = React.useState(false)
  const [error, setError] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)
  React.useEffect(() => { onBusyChange?.(submitting) }, [submitting, onBusyChange])
  const [createdId, setCreatedId] = React.useState('')
  const [checkNonce, setCheckNonce] = React.useState(0)

  React.useEffect(() => {
    const value = url.trim()
    if (!value || value.length < 10) {
      setResult(null)
      return undefined
    }
    let cancelled = false
    const timer = setTimeout(async () => {
      setChecking(true)
      setError('')
      try {
        const preview = await precheckLive(value)
        if (!cancelled) setResult(preview)
      } catch (failure) {
        if (!cancelled) {
          setResult(null)
          setError(failure?.message || String(failure))
        }
      } finally {
        if (!cancelled) setChecking(false)
      }
    }, 700)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [url, checkNonce])

  async function submit() {
    setSubmitting(true)
    setError('')
    try {
      const created = await createSession({ url: url.trim() })
      setCreatedId(created.id)
      try {
        await startSession(created.id)
        onCreated?.(created.id)
        onClose()
      } catch (failure) {
        setError(`${failure?.message || failure}（记录已创建，可在列表中打开）`)
      }
    } catch (failure) {
      setError(failure?.message || String(failure))
    } finally {
      setSubmitting(false)
    }
  }

  // The record already exists after a failed start; retrying must resume that
  // record instead of creating a second one.
  async function startExisting() {
    if (!createdId) return
    setSubmitting(true)
    setError('')
    try {
      await startSession(createdId)
      onCreated?.(createdId)
      onClose()
    } catch (failure) {
      setError(`${failure?.message || failure}（记录已创建，可在列表中打开）`)
    } finally {
      setSubmitting(false)
    }
  }

  const canSubmit = Boolean(result?.ok) && !checking && !submitting && !createdId && health?.depsReady !== false
  const previewFailed = Boolean(result && !result.ok)
  const launchInvalid = Boolean(error) || previewFailed
  const launchDescribedBy = [error ? launchErrorId : '', previewFailed ? previewErrorId : '']
    .filter(Boolean).join(' ')

  return (
    <div className="mc-new-form">
      <p className="mc-card-text">{t('new.launchHint')}</p>
      <label className="mc-form-row">
        <span>{t('new.url')}</span>
        <input className={`mc-input${launchInvalid ? ' mc-invalid' : ''}`} value={url}
          onChange={(event) => {
            setUrl(event.target.value)
            setError('')
            // 改链接后旧的预检结果（成功或失败）都不再对应当前输入，
            // 不能继续用旧结果放行提交。
            setResult(null)
          }}
          placeholder="https://live.bilibili.com/… 或 https://live.douyin.com/…" spellCheck={false} autoFocus
          aria-invalid={launchInvalid ? 'true' : undefined} aria-describedby={launchDescribedBy || undefined} />
      </label>

      {checking ? <div className="mc-inline-note">{t('new.checking')}</div> : null}
      {error ? (
        <div className="mc-error-row">
          <span className="mc-error-text" role="alert" id={launchErrorId}>{error}</span>
          {createdId ? null : (
            <button type="button" className="mc-button mc-button-small" onClick={() => setCheckNonce((value) => value + 1)}>重试预检</button>
          )}
        </div>
      ) : null}

      {result ? (
        <div className="mc-preview-card">
          {result.thumbnail ? <img src={result.thumbnail} alt="" onError={(event) => { event.currentTarget.style.display = 'none' }} /> : null}
          <div className="mc-preview-main">
            <strong>{result.title || t('new.noPreview')}</strong>
            <span>{[result.uploader, result.category, result.message].filter(Boolean).join(' · ')}</span>
            {result.started_at ? <span>开播 {dateTime(result.started_at)}</span> : null}
            {result.status ? <span>{({ live: '直播中', not_started: '尚未开播', replay: '轮播回放', invalid: '链接无效', unreachable: '暂时无法连接' })[result.status] || result.status}</span> : null}
            {result.ok
              ? <span className="mc-ok-text">{t('new.ready')}</span>
              : <span className="mc-error-text" role="alert" id={previewErrorId}>{result.message || t('new.failed')}</span>}
          </div>
        </div>
      ) : null}

      {result && !result.ok && result.action ? (
        <LoginRequiredNotice failure={result} platform={result.platform || 'bilibili'} onRetry={() => setCheckNonce((value) => value + 1)} />
      ) : null}

      {createdId ? <div className="mc-inline-note">{t('new.openRecord')}：{createdId}</div> : null}

      <div className="mc-modal-actions">
        <button type="button" className="mc-button" disabled={submitting} onClick={onClose}>{t('new.cancel')}</button>
        {createdId ? (
          <button type="button" className="mc-button" data-variant="primary" data-new-submit="true" disabled={submitting} onClick={startExisting}>
            {submitting ? t('new.checking') : '重试启动采集'}
          </button>
        ) : (
          <button type="button" className="mc-button" data-variant="primary" data-new-submit="true" disabled={!canSubmit} onClick={submit}>
            {submitting ? t('new.checking') : t('new.start')}
          </button>
        )}
      </div>
    </div>
  )
}

export function VideoForm({ t, options, initialUrl = '', initialText = '', batch = null, onClose, onCreated, onSubmitted, onBusyChange }) {
  const formId = useFormId()
  const linksHintId = `mc-video-links-hint-${formId}`
  const videoErrorId = `mc-video-error-${formId}`
  const trackErrorPrefix = `mc-video-track-error-${formId}`
  // initialText 是一批链接：填进表单就等于用户已经决定了，直接进自动预读队列。
  const [text, setText] = React.useState(initialText || initialUrl)
  const [entries, setEntries] = React.useState([])
  const [submitting, setSubmitting] = React.useState(false)
  React.useEffect(() => { onBusyChange?.(submitting) }, [submitting, onBusyChange])
  const [error, setError] = React.useState('')
  const [result, setResult] = React.useState(null)
  const [lastCreated, setLastCreated] = React.useState(null)
  const textareaRef = React.useRef(null)
  const entriesRef = React.useRef([])
  const startedRef = React.useRef(new Set())
  const queueRef = React.useRef([])
  const runningRef = React.useRef(0)
  const parsed = React.useMemo(() => parseLinks(text), [text])
  const acceptedUrls = React.useMemo(
    () => parsed.accepted.slice(0, MAX_BATCH_LINKS).map((row) => row.url),
    [parsed]
  )
  const skippedText = skipSummary(parsed.skipped)
  const appendBatch = Boolean(batch?.id)
  const batchTotal = Number(batch?.total) || (batch?.members || []).length

  entriesRef.current = entries

  React.useEffect(() => {
    const rows = parsed.accepted.slice(0, MAX_BATCH_LINKS)
    setEntries((current) => {
      const nextUrls = new Set(rows.map((row) => row.url))
      // Removing a card must also clear its preview dedupe marker so pasting
      // the same URL back schedules a fresh preview instead of staying bare.
      for (const entry of current) {
        if (!nextUrls.has(entry.url)) startedRef.current.delete(entry.url)
      }
      return rows.map((row) => {
        const existing = current.find((entry) => entry.url === row.url)
        return existing
          ? { ...existing, platform: row.platform }
          : { url: row.url, platform: row.platform, loading: false, preview: null, existing: null, failure: null, error: '', mode: 'auto', trackId: '' }
      })
    })
  }, [parsed])

  // 贴进来/改完链接就自动预读；删掉的链接会从 started 里摘掉，重新贴回来还能再跑。
  React.useEffect(() => {
    if (!acceptedUrls.length) return undefined
    const timer = setTimeout(() => schedulePreview(acceptedUrls), AUTO_PREVIEW_DELAY)
    return () => clearTimeout(timer)
  }, [acceptedUrls])

  // 按 url 定位，不按序号：预读是异步的，中途删一条卡片不会把结果写到别人身上。
  async function previewUrl(url) {
    if (!entriesRef.current.some((item) => item.url === url)) {
      startedRef.current.delete(url)
      return
    }
    setEntries((current) => current.map((item) => (item.url === url ? { ...item, loading: true, error: '' } : item)))
    try {
      const preview = await previewLink(url)
      setEntries((current) => current.map((item) => (item.url === url ? {
        ...item,
        loading: false,
        preview,
        existing: preview?.existing || null,
        failure: preview?.ok ? null : {
          status: preview?.status || '',
          code: preview?.code || '',
          message: preview?.message || t('new.notSupported'),
          action: preview?.action || null,
          detail: preview?.detail || '',
          platform: preview?.platform || item.platform || ''
        },
        error: preview?.ok ? '' : (preview?.message || t('new.notSupported')),
        trackId: preview?.default_subtitle_track_id || ''
      } : item)))
    } catch (failure) {
      setEntries((current) => current.map((item) => (item.url === url ? {
        ...item, loading: false, failure: {
          status: 'error',
          message: failure?.message || String(failure),
          detail: failure?.message || String(failure),
          platform: item.platform || ''
        }, error: failure?.message || String(failure)
      } : item)))
    }
  }

  function pump() {
    while (runningRef.current < AUTO_PREVIEW_CONCURRENCY && queueRef.current.length) {
      const url = queueRef.current.shift()
      runningRef.current += 1
      previewUrl(url).finally(() => {
        runningRef.current -= 1
        pump()
      })
    }
  }

  function schedulePreview(urls, { force = false } = {}) {
    const targets = urls.filter((url) => url && (force || !startedRef.current.has(url)))
    if (!targets.length) return
    targets.forEach((url) => startedRef.current.add(url))
    queueRef.current.push(...targets)
    pump()
  }

  function updateText(next) {
    setText(next)
    if (error) setError('')
    // 上一轮的结果只是提示：开始贴下一批时收起。失败/队列满的行还留在输入框里，结果继续显示。
    const pending = result?.rows?.some((row) => !row.ok && !row.duplicate)
    if (!pending) setResult(null)
  }

  // 删掉一条卡片 = 从输入框里删掉那一行：输入框始终是唯一事实来源，提交时不会再带上它。
  function removeEntry(url) {
    startedRef.current.delete(url)
    queueRef.current = queueRef.current.filter((item) => item !== url)
    const lines = text.split('\n')
    // 按解析后的完整 URL 匹配，别用 includes：一个短链是另一个链接前缀时会误删别的卡片。
    const index = lines.findIndex((line) => parseLinks(line).accepted.some((row) => row.url === url))
    if (index >= 0) lines.splice(index, 1)
    updateText(lines.join('\n').replace(/\n{3,}/g, '\n\n').trim())
  }

  function pasteLinks(event) {
    const value = String(event.clipboardData?.getData('text') || '')
    const result = parseLinks(value)
    if (!result.accepted.length) return
    event.preventDefault()
    updateText(result.accepted.map((row) => row.url).join('\n'))
  }

  /**
   * 提交一批链接。
   * - 预读已经判定「在库中」的条目不再提交；后端仍会兜底跳过并发期间才出现的重复。
   * - 一次提交即开启“连续添加”模式：批次卡或追加模式下表单不关闭，方便接着贴下一批。
   */
  async function submit() {
    const items = submittableEntries(entries).map((entry) => ({
      url: entry.url,
      title: entry.preview?.title || '',
      thumbnail: entry.preview?.thumbnail || '',
      transcription_mode: entry.mode,
      subtitle_track_id: entry.trackId || null
    }))
    if (!items.length) return
    // 预读阶段就跳过的重复没有发给后端，仍计入「自动跳过」，结果口径和逐条结果一致。
    const skippedBeforeSubmit = entries.filter((entry) => entry.existing).length
    setSubmitting(true)
    setError('')
    try {
      const multiRound = appendBatch || Boolean(lastCreated)
      const response = await addLinks(items, { batchId: batch?.id })
      const rows = response?.results || []
      const created = rows.filter((row) => row.ok && row.id)
      const summary = linkBatchSummary(rows)
      summary.skipped += skippedBeforeSubmit
      const stayOpen = Boolean(response?.batch) || multiRound
      setResult({ ok: response?.ok, rows, summary, stayOpen })
      // 已加入、已自动跳过的行都从输入框移走；失败/队列满行留着，改完可以直接再提交。
      const keep = new Set(linkBatchLeftovers(rows))
      setText(entries.filter((entry) => keep.has(entry.url)).map((entry) => entry.url).join('\n'))
      if (!created.length) return
      if (stayOpen) {
        const payload = response.batch
          ? { batch: response.batch, summary, appended: appendBatch }
          : { id: created[0].id, summary }
        setLastCreated(payload)
        onSubmitted?.(payload)
        return
      }
      onCreated?.({ id: created[0].id, summary })
      onClose?.()
    } catch (failure) {
      const rows = failure?.data?.results
      if (Array.isArray(rows) && rows.length) {
        // 全部失败/队列已满时后端回 400；照样按行展示原因，而不是只留一个 HTTP 400。
        setResult({ ok: false, rows, summary: linkBatchSummary(rows), stayOpen: false })
        setError('')
      } else {
        setError(failure?.message || String(failure))
      }
    } finally {
      setSubmitting(false)
    }
  }

  function finish() {
    if (lastCreated) onCreated?.(lastCreated)
    onClose?.()
  }

  const submittable = submittableEntries(entries)
  const duplicateCount = entries.filter((entry) => entry.existing).length
  const canSubmit = submittable.length > 0 && !submitting && entries.every((entry) => !entry.loading)
  // 输入框有内容却没有解析出任何可导入链接时，这是一个字段级校验错误，而不是普通空态。
  const noLinks = Boolean(text.trim()) && entries.length === 0
  const linksInvalid = noLinks || Boolean(error)
  const linksDescribedBy = [noLinks ? linksHintId : '', error ? videoErrorId : '']
    .filter(Boolean).join(' ')
  const summaryParts = []
  if (result?.summary) {
    if (result.summary.added) summaryParts.push(t('new.addedCount').replace('{n}', String(result.summary.added)))
    if (result.summary.skipped) summaryParts.push(t('new.duplicateCount').replace('{n}', String(result.summary.skipped)))
    if (result.summary.failed) summaryParts.push(t('new.failedCount').replace('{n}', String(result.summary.failed)))
  }

  return (
    <div className="mc-new-form">
      <p className="mc-card-text">
        {appendBatch
          ? t('new.batchVideoHint').replace('{title}', batch?.title || '批量视频').replace('{n}', String(batchTotal))
          : t('new.videoHint')}
      </p>
      <textarea ref={textareaRef} className={`mc-input mc-textarea${linksInvalid ? ' mc-invalid' : ''}`} value={text}
        onChange={(event) => updateText(event.target.value)} onPaste={pasteLinks}
        placeholder={'https://www.bilibili.com/video/…\nhttps://www.youtube.com/watch?v=…'} spellCheck={false} rows={4}
        aria-label="视频链接" aria-invalid={linksInvalid ? 'true' : undefined}
        aria-describedby={linksDescribedBy || undefined} />
      {noLinks || (parsed.total && skippedText) ? (
        <p className="mc-foot-meta" id={linksHintId} role={noLinks ? 'alert' : 'status'}>
          {noLinks
            ? `没识别到可导入的视频链接${skippedText ? `（${skippedText}）` : ''}`
            : `已跳过：${skippedText}`}
        </p>
      ) : null}
      {entries.some((entry) => entry.platform === 'douyin') ? (
        <div className="mc-notice" data-tone="info">
          抖音视频通常需要登录：预读失败时下方会直接出现「登录抖音」，按三步完成后重试即可。
        </div>
      ) : null}

      {entries.map((entry, index) => (
        <VideoEntry key={entry.url} t={t} entry={entry} index={index} trackErrorPrefix={trackErrorPrefix}
          onRemove={() => removeEntry(entry.url)}
          onChangeTrack={(trackId) => setEntries((current) => current.map((item) => (item.url === entry.url ? { ...item, trackId } : item)))}
          onChangeMode={(mode) => setEntries((current) => current.map((item) => (item.url === entry.url ? { ...item, mode } : item)))}
          onPreview={() => schedulePreview([entry.url], { force: true })} />
      ))}

      {duplicateCount ? (
        <p className="mc-foot-meta mc-entry-skip" role="status">
          {submittable.length
            ? t('new.duplicateHint').replace('{n}', String(duplicateCount))
            : t('new.allDuplicates')}
        </p>
      ) : null}

      {error ? <div className="mc-error-text" role="alert" id={videoErrorId}>{error}</div> : null}
      {result ? (
        <div className="mc-result-list" role="status">
          {summaryParts.length ? (
            <div className="mc-result-summary">
              <span>
                {summaryParts.join(' · ')}
                {result.stayOpen && result.summary?.added ? ` · ${t('new.continueHint')}` : ''}
                {result.summary?.queueFull ? ` · ${t('new.queueFullHint')}` : ''}
              </span>
            </div>
          ) : null}
          {result.rows.map((row, index) => (
            <div key={index} className="mc-result-row">
              <span className={row.ok ? 'mc-ok-text' : row.duplicate ? 'mc-skip-text' : 'mc-error-text'}>
                {row.ok ? '✓' : row.duplicate ? '⊘' : '×'}
              </span>
              <span className="mc-result-title">{row.title || row.url}</span>
              <span>{row.ok ? t('new.queueAdded') : row.duplicate ? t('new.duplicate') : row.message}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mc-modal-actions">
        <button type="button" className="mc-button" disabled={submitting} onClick={lastCreated ? finish : onClose}>
          {lastCreated ? t('new.finish') : result ? t('new.close') : t('new.cancel')}
        </button>
        <button type="button" className="mc-button" data-variant="primary" data-new-submit="true" disabled={!canSubmit} onClick={() => submit()}>
          {submitting ? t('new.checking') : appendBatch ? t('new.batchAdd') : t('new.add')}
        </button>
      </div>
    </div>
  )
}

function VideoEntry({ t, entry, index, trackErrorPrefix, onRemove, onChangeTrack, onChangeMode, onPreview }) {
  const preview = entry.preview
  const tracks = preview?.subtitle_tracks || []
  // 只有「字幕优先」且确实有多种字幕可选时才需要用户明确选一种。
  const needsTrack = entry.mode === 'auto' && preview?.subtitle_status === 'available' && tracks.length > 1 && !entry.trackId
  const trackErrorId = `${trackErrorPrefix}-${index}`
  const [thumbFailed, setThumbFailed] = React.useState(false)
  React.useEffect(() => { setThumbFailed(false) }, [preview?.thumbnail])
  const thumbnail = thumbFailed ? '' : (preview?.thumbnail || '')
  return (
    <div className="mc-preview-card mc-preview-entry" data-skip={entry.existing ? 'true' : undefined}>
      {thumbnail ? (
        <img src={thumbnail} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
          onError={() => setThumbFailed(true)} />
      ) : (
        <span className="mc-preview-thumb-placeholder">{platformLabel(preview?.platform || entry.platform)}</span>
      )}
      <div className="mc-preview-main">
        <strong>{preview?.title && preview.title !== '未命名视频' ? preview.title : (entry.existing?.title || entry.url)}</strong>
        <span>{[platformLabel(preview?.platform || entry.platform), preview?.uploader, preview?.duration ? duration(preview.duration) : '', preview?.filesize ? bytes(preview.filesize) : '', preview?.ok && !entry.existing ? preview?.message : ''].filter(Boolean).join(' · ')}</span>
        {entry.loading ? <span>{t('new.checking')}</span> : null}
        {entry.existing ? (
          <span className="mc-entry-skip">{t('new.duplicate')}</span>
        ) : entry.failure ? (
          <LoginRequiredNotice failure={entry.failure} platform={entry.failure.platform || preview?.platform || entry.platform}
            onRetry={onPreview} />
        ) : entry.error ? <span className="mc-error-text" role="alert">{entry.error}</span> : null}
        <div className="mc-entry-controls">
          {!entry.existing && preview?.ok && preview?.subtitle_status === 'available' ? (
            <>
              <select className="mc-input mc-select" value={entry.mode} onChange={(event) => onChangeMode(event.target.value)} aria-label="转写方式">
                <option value="auto">字幕优先</option>
                <option value="asr">语音识别</option>
              </select>
              {entry.mode === 'auto' && tracks.length > 1 ? (
                <select className={`mc-input mc-select${needsTrack ? ' mc-invalid' : ''}`} value={entry.trackId}
                  aria-label="字幕语言" aria-invalid={needsTrack ? 'true' : undefined}
                  aria-describedby={needsTrack ? trackErrorId : undefined}
                  onChange={(event) => onChangeTrack(event.target.value)}>
                  <option value="">请选择字幕语言</option>
                  {tracks.map((track) => <option key={track.id} value={track.id}>{track.title || track.language}</option>)}
                </select>
              ) : null}
              {needsTrack ? <span className="mc-error-text" id={trackErrorId} role="alert">请选择字幕语言</span> : null}
            </>
          ) : null}
          {!entry.existing && (entry.error || preview?.ok === false) && !entry.failure?.action ? (
            <button type="button" className="mc-button mc-button-small" onClick={onPreview} disabled={entry.loading}>重试</button>
          ) : null}
          <button type="button" className="mc-button mc-button-small mc-entry-remove" data-variant="danger"
            onClick={onRemove} aria-label={`删除 ${entry.url}`}>删除</button>
        </div>
        {!entry.existing && preview?.ok && preview?.subtitle_status !== 'available' ? (
          <span className="mc-foot-meta">未发现可用字幕，将使用云端 ASR 转写。</span>
        ) : null}
      </div>
    </div>
  )
}

export function MeetingForm({ t, options, optionsError, initialFile = null, initialFiles = null, onClose, onCreated, onBusyChange }) {
  const formId = useFormId()
  const fileErrorId = `mc-meeting-file-error-${formId}`
  const asrErrorId = `mc-meeting-asr-error-${formId}`
  const optionsErrorId = `mc-meeting-options-error-${formId}`
  const submitErrorId = `mc-meeting-error-${formId}`
  const [files, setFiles] = React.useState(() => initialMeetingFiles(initialFiles, initialFile))
  const [title, setTitle] = React.useState(() => {
    const initial = initialMeetingFiles(initialFiles, initialFile)
    return initial.length === 1 ? titleFromName(initial[0].name) : ''
  })
  const [packTitle, setPackTitle] = React.useState('')
  const [language, setLanguage] = React.useState(() => initialLanguage('', options))
  const languageTouched = React.useRef(false)
  const [dragging, setDragging] = React.useState(false)
  const [notice, setNotice] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)
  React.useEffect(() => { onBusyChange?.(submitting) }, [submitting, onBusyChange])
  const [error, setError] = React.useState('')
  const [fileError, setFileError] = React.useState('')
  const [result, setResult] = React.useState(null)

  const asrReady = options?.asr_ready !== false
  const busyUploading = files.some((file) => file.status === 'uploading')
  const multi = files.length > 1
  const ready = files.length > 0 && files.every((file) => file.status === 'ready' && file.path)
  const canSubmit = ready && !busyUploading && !submitting && asrReady

  // 设置里的默认语种可能比这个表单晚到；用户自己选过之后就不再覆盖。
  React.useEffect(() => {
    if (languageTouched.current || !options?.default_language) return
    setLanguage(options.default_language)
  }, [options?.default_language])

  function patchFile(key, patch) {
    setFiles((current) => current.map((file) => (file.key === key ? { ...file, ...patch } : file)))
  }

  function applyMerged(merged) {
    setFiles(merged.files)
    const messages = []
    if (merged.rejected.length) messages.push(`已跳过不支持的文件：${merged.rejected.join('、')}`)
    if (merged.duplicates) messages.push(`已跳过 ${merged.duplicates} 个重复文件`)
    if (merged.overflow) messages.push(`单次最多 ${MAX_MEETING_FILES} 个文件，已忽略 ${merged.overflow} 个`)
    setNotice(messages.join('；'))
  }

  async function choose() {
    if (busyUploading || submitting) return
    setError('')
    setFileError('')
    setNotice('')
    try {
      const picked = await pickFile('media', { multiple: true })
      const paths = Array.isArray(picked?.paths) && picked.paths.length
        ? picked.paths
        : (picked?.path ? [picked.path] : [])
      if (!paths.length) {
        if (picked && !picked.cancelled) setFileError(picked.error || t('settings.pickFailed'))
        return
      }
      const merged = mergeMeetingFiles(files, filesFromPaths(paths))
      applyMerged(merged)
      if (!title.trim()) {
        const first = merged.files.find((file) => file.path)
        if (first && merged.files.length === 1) setTitle(titleFromName(first.name))
      }
    } catch (failure) {
      setFileError(failure?.message || String(failure))
    }
  }

  async function uploadEntry(entry) {
    patchFile(entry.key, { status: 'uploading', progress: 0, error: '' })
    try {
      const uploaded = await uploadFile(entry.file, (ratio) => patchFile(entry.key, { progress: ratio }))
      if (!uploaded?.path) throw new Error(t('new.uploadFailed'))
      patchFile(entry.key, {
        status: 'ready',
        path: uploaded.path,
        name: uploaded.name || entry.name,
        bytes: uploaded.bytes || entry.bytes || 0,
        progress: 1,
        file: null,
        error: ''
      })
    } catch (failure) {
      patchFile(entry.key, {
        status: 'error',
        progress: 0,
        error: failure?.message || String(failure)
      })
    }
  }

  async function addUploads(rawFiles) {
    if (!rawFiles.length) return
    const stamp = Date.now()
    const incoming = rawFiles.map((file, index) => ({
      key: `drop:${stamp}:${index}:${file.name || ''}`,
      file,
      name: file.name || `文件 ${index + 1}`,
      path: '',
      bytes: Number(file.size) || 0,
      status: 'pending',
      progress: 0,
      error: ''
    }))
    const before = new Set(files.map((file) => file.key))
    const merged = mergeMeetingFiles(files, incoming)
    applyMerged(merged)
    const added = merged.files.filter((file) => file.file && !before.has(file.key))
    if (!title.trim() && merged.files.length === 1 && added.length) {
      setTitle(titleFromName(added[0].name))
    }
    for (const entry of added) {
      await uploadEntry(entry)
    }
  }

  function handleDrop(event) {
    event.preventDefault()
    setDragging(false)
    if (busyUploading || submitting) return
    const dropped = Array.from(event.dataTransfer?.files || [])
    if (!dropped.length) return
    setError('')
    setFileError('')
    addUploads(dropped)
  }

  function removeFile(key) {
    if (error) setError('')
    setFiles((current) => current.filter((file) => file.key !== key))
  }

  function languageField() {
    return (
      <label className="mc-field mc-field-lang">
        <span>{t('new.language')}</span>
        <select className="mc-input mc-select" value={language}
          onChange={(event) => { languageTouched.current = true; setLanguage(event.target.value) }}>
          {(options?.languages || []).length
            ? (options.languages || []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)
            : <option value="auto">{t('new.auto')}</option>}
        </select>
      </label>
    )
  }

  async function submit() {
    setSubmitting(true)
    setError('')
    setResult(null)
    try {
      if (files.length === 1) {
        const created = await importMeeting(singleImportBody(files[0], { title, language }))
        onCreated?.(created.id)
        onClose?.()
        return
      }
      const response = await importMeetings(batchImportBody(files, { language, packTitle }))
      const rows = Array.isArray(response?.results) ? response.results : []
      const okRows = rows.filter((row) => row.ok && row.id)
      const failedRows = rows.filter((row) => !row.ok)
      const ids = Array.isArray(response?.ids) && response.ids.length
        ? response.ids
        : okRows.map((row) => row.id).filter(Boolean)
      if (!ids.length) {
        setResult({ rows })
        setError(t('new.noImported'))
        return
      }
      onCreated?.({
        ids,
        pack: response?.pack || null,
        pack_error: response?.pack_error || '',
        results: rows,
        summary: { added: ids.length, failed: failedRows.length }
      })
      onClose?.()
    } catch (failure) {
      const rows = failure?.data?.results
      if (Array.isArray(rows) && rows.length) {
        setResult({ rows })
        setError(failure?.message || t('new.noImported'))
      } else {
        setError(failure?.message || String(failure))
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mc-new-form">
      <p className="mc-card-text">
        {multi
          ? t('new.batchMeetingHint').replace('{n}', String(files.length))
          : t('new.meetingHint')}
      </p>
      <div className="mc-file-field" data-filled={files.length ? 'true' : 'false'} data-drag={dragging ? 'true' : 'false'}
        title={t('new.meetingHint')}
        role="group" aria-label="会议文件" aria-invalid={fileError ? 'true' : undefined}
        aria-describedby={fileError ? fileErrorId : undefined}
        onDragOver={(event) => { event.preventDefault(); if (!dragging) setDragging(true) }}
        onDragLeave={(event) => { const next = event.relatedTarget; if (!next || !event.currentTarget.contains(next)) setDragging(false) }}
        onDrop={handleDrop}>
        <div className="mc-file-row">
          {files.length ? (
            <>
              <span className="mc-file-hint">{t('new.filesSelected').replace('{n}', String(files.length))}</span>
              <button type="button" className="mc-button mc-button-small" onClick={choose}
                disabled={busyUploading || submitting}>{t('new.addFiles')}</button>
            </>
          ) : (
            <>
              <span className="mc-file-hint">{t('new.dropHint')}</span>
              <button type="button" className="mc-button mc-button-small" onClick={choose}
                disabled={busyUploading || submitting}>{t('new.chooseFile')}</button>
            </>
          )}
        </div>
        {files.length ? (
          <ul className="mc-file-list">
            {files.map((file) => {
              const kind = mediaKind(file.name)
              const extension = file.name.includes('.') ? file.name.split('.').pop().toUpperCase().slice(0, 4) : ''
              const percent = Math.round((file.progress || 0) * 100)
              return (
                <li key={file.key} className="mc-file-item" data-state={file.status}>
                  <span className="mc-file-badge" aria-hidden="true">{extension || 'FILE'}</span>
                  <span className="mc-file-name" title={file.name}>{file.name}</span>
                  <span className="mc-file-size">
                    {kind === 'video' ? t('new.videoFile') : t('new.audioFile')}
                    {file.bytes ? ` · ${(file.bytes / 1024 / 1024).toFixed(1)} MB` : ''}
                  </span>
                  {file.status === 'uploading' ? (
                    <span className="mc-file-progress">
                      <span className="mc-progress"><span style={{ width: `${Math.max(1, Math.min(100, percent))}%` }} /></span>
                      <em>{percent}%</em>
                    </span>
                  ) : null}
                  {file.status === 'error' ? (
                    <span className="mc-file-error" title={file.error} role="alert">{file.error || t('new.uploadFailed')}</span>
                  ) : null}
                  <button type="button" className="mc-file-remove" aria-label={t('new.removeFile')} title={t('new.removeFile')}
                    disabled={busyUploading || submitting} onClick={() => removeFile(file.key)}>×</button>
                </li>
              )
            })}
          </ul>
        ) : null}
        {notice ? <div className="mc-file-note" role="status">{notice}</div> : null}
        {fileError ? <div className="mc-error-text" role="alert" id={fileErrorId}>{fileError}</div> : null}
      </div>

      <div className="mc-field-pair">
        <label className="mc-field mc-field-grow">
          <span>{multi ? t('new.packTitle') : t('new.titleLabel')}</span>
          {multi ? (
            <input className="mc-input" value={packTitle} maxLength={80}
              placeholder={defaultPackTitle()} onChange={(event) => setPackTitle(event.target.value)} />
          ) : (
            <input className="mc-input" value={title} placeholder={t('new.titlePlaceholder')}
              onChange={(event) => setTitle(event.target.value)} />
          )}
        </label>
        {languageField()}
      </div>

      {!asrReady ? <div className="mc-error-text" role="status" id={asrErrorId}>{t('new.asrNotReady')}</div> : null}
      {optionsError ? <div className="mc-error-text" role="alert" id={optionsErrorId}>{optionsError}</div> : null}
      {error ? <div className="mc-error-text" role="alert" id={submitErrorId}>{error}</div> : null}
      {result?.rows?.length ? (
        <div className="mc-result-list" role="status">
          {result.rows.map((row, index) => (
            <div key={index} className="mc-result-row">
              <span className={row.ok ? 'mc-ok-text' : 'mc-error-text'}>{row.ok ? '✓' : '×'}</span>
              <span className="mc-result-title">{row.title || row.name || row.path || `文件 ${index + 1}`}</span>
              <span>{row.ok ? t('new.queueAdded') : row.message}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mc-modal-actions">
        <button type="button" className="mc-button" disabled={submitting} onClick={onClose}>{t('new.cancel')}</button>
        <button type="button" className="mc-button" data-variant="primary" data-new-submit="true"
          disabled={!canSubmit} aria-describedby={[!asrReady ? asrErrorId : '', error ? submitErrorId : ''].filter(Boolean).join(' ') || undefined}
          onClick={submit}>
          {submitting
            ? t('new.checking')
            : multi ? t('new.importBatch').replace('{n}', String(files.length)) : t('new.submit')}
        </button>
      </div>
    </div>
  )
}

function initialMeetingFiles(initialFiles, initialFile) {
  const source = Array.isArray(initialFiles) && initialFiles.length
    ? initialFiles
    : (initialFile ? [initialFile] : [])
  const entries = source
    .map((file, index) => {
      const path = typeof file === 'string' ? file : file?.path
      if (!path) return null
      return {
        ...filesFromPaths([path])[0],
        key: `path:${path}:${index}`,
        bytes: typeof file === 'object' ? Number(file?.bytes) || 0 : 0
      }
    })
    .filter(Boolean)
  return mergeMeetingFiles([], entries).files
}
