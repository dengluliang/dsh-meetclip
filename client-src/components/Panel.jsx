import { activateLibrary, openExternal, openFullDiskAccess, status } from '../lib/api.js'
import {
  beginEngineRestart, endEngineRestart, getLibraryHint, getStatusSignal,
  subscribeLibraryHint, subscribeStatusSignal
} from '../lib/status-bus.js'
import { busyWorkText } from '../lib/libraries.js'
import { clearFocus, focusRecord, resetRecords } from '../lib/records-bus.js'
import { LibraryPanel } from './libraries/LibraryPanel.jsx'
import { RecordsBrowser } from './RecordsBrowser.jsx'
import { NewCaptureDialog } from './NewCaptureDialog.jsx'
import { GlobalSearchDialog } from './GlobalSearchDialog.jsx'
import { TopBar } from './shell/TopBar.jsx'
import { HomePage } from './home/HomePage.jsx'
import { Deferred } from './Deferred.jsx'
import { HelpDialog } from './HelpDialog.jsx'
import { closeSettings, getSettingsRequest, subscribeSettings } from '../lib/settings-bus.js'
import { notify } from '../interaction/runtime.js'
import { Dialog } from '../interaction/dialog.jsx'
import { Presence } from '../interaction/presence.jsx'
import { useShortcut } from '../interaction/shortcuts.js'

// Both views stay mounted now (to preserve their local state). Memoizing them
// keeps unrelated panel state — dialogs, library menus, search — from
// re-rendering the whole kept-alive view on every open/close.
const MemoHomePage = React.memo(HomePage)
const MemoRecordsBrowser = React.memo(RecordsBrowser)

export function Panel({ t }) {
  const [data, setData] = React.useState(null)
  const [error, setError] = React.useState('')
  const [loading, setLoading] = React.useState(true)
  const [revision, setRevision] = React.useState(0)
  const [view, setView] = React.useState('home')
  const [visitedViews, setVisitedViews] = React.useState({ home: true, library: false })
  const changeView = React.useCallback((next) => {
    setVisitedViews((current) => (current[next] ? current : { ...current, [next]: true }))
    setView(next)
  }, [])
  const [newOpen, setNewOpen] = React.useState(false)
  const [newInitialUrl, setNewInitialUrl] = React.useState('')
  const [newInitialUrls, setNewInitialUrls] = React.useState(null)
  const [newInitialKind, setNewInitialKind] = React.useState('')
  const [batchFocus, setBatchFocus] = React.useState(null)
  const [packFocus, setPackFocus] = React.useState(null)
  const [noteFocus, setNoteFocus] = React.useState(null)
  const [homeRevision, setHomeRevision] = React.useState(0)
  const [searchOpen, setSearchOpen] = React.useState(false)
  const [searchQuery, setSearchQuery] = React.useState('')
  const showNotice = React.useCallback((message) => {
    if (!message) return
    notify.info(String(message), { duration: 4000 })
  }, [])
  const [setupMode, setSetupMode] = React.useState(false)
  const [forceSetup, setForceSetup] = React.useState(false)
  const [settingsRequest, setSettingsRequest] = React.useState(getSettingsRequest)
  const [helpOpen, setHelpOpen] = React.useState(false)
  const [signal, setSignal] = React.useState(getStatusSignal)
  // 资料空间：切换会停/重启引擎，所以单独维护状态，避免把中途的 stopped 当成未配置。
  const [libraryBusy, setLibraryBusy] = React.useState(false)
  const [libraryTarget, setLibraryTarget] = React.useState(null)
  const [libraryWork, setLibraryWork] = React.useState([])
  const [libraryManage, setLibraryManage] = React.useState(false)
  const [libraryHint, setLibraryHint] = React.useState(getLibraryHint)

  React.useEffect(() => subscribeStatusSignal(setSignal), [])
  React.useEffect(() => subscribeLibraryHint(setLibraryHint), [])
  React.useEffect(() => subscribeSettings((request) => setSettingsRequest(request)), [])

  // A committed engine restart (storage switch) refreshes both the panel status
  // and the home feed without a page reload.
  React.useEffect(() => {
    if (!signal.revision) return
    setRevision((value) => value + 1)
    setHomeRevision((value) => value + 1)
  }, [signal.revision])

  // Status fetched before the latest committed engine restart must not decide that
  // the install is unconfigured; only a snapshot taken at/after that revision may.
  const loadedRevision = React.useRef(0)

  const load = React.useCallback(async (quiet = true) => {
    if (!quiet) setLoading(true)
    try {
      const next = await status()
      loadedRevision.current = getStatusSignal().revision
      setData(next)
      setError('')
    } catch (failure) {
      setError(failure?.message || String(failure))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    load(false)
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load(true)
    }, 8000)
    return () => clearInterval(timer)
  }, [load, revision])

  React.useEffect(() => {
    if (!data) return
    // The storage switch stops the engine inside one host request; do not mistake
    // that transient stop for an unconfigured install.
    if (signal.restarting) return
    if (loadedRevision.current < signal.revision) return
    const backendState = data.backend?.state
    if (data.env?.ready === false || backendState === 'stopped' || backendState === 'error') setSetupMode(true)
  }, [data, signal.restarting, signal.revision])

  const libraries = data?.libraries || []
  const activeLibrary = data?.library || null

  const reloadLibraries = React.useCallback(async () => {
    await load(true)
  }, [load])

  /**
   * 切到另一个资料空间。返回 409 library_busy 时先问用户：
   * 有采集/转写在跑，需要确认才能停引擎。
   */
  const switchLibrary = React.useCallback(async (entry, interrupt = false) => {
    if (!entry?.id || libraryBusy) return
    setLibraryBusy(true)
    beginEngineRestart()
    try {
      const result = await activateLibrary({ id: entry.id, interrupt })
      setLibraryTarget(null)
      setLibraryWork([])
      clearFocus()
      resetRecords()
      setBatchFocus(null)
      setRevision((value) => value + 1)
      setHomeRevision((value) => value + 1)
      if (result?.switched === false) showNotice(`当前已经在「${entry.name}」`)
      else showNotice(`已切换到「${entry.name}」`)
    } catch (failure) {
      if (failure?.data?.code === 'library_busy') {
        setLibraryTarget(entry)
        setLibraryWork(failure.data?.detail?.work || [])
      } else {
        showNotice(failure?.message || String(failure))
      }
    } finally {
      endEngineRestart()
      setLibraryBusy(false)
    }
  }, [libraryBusy])

  useShortcut((event) => {
    const modifier = event.metaKey || event.ctrlKey
    if (!(modifier && (event.key.toLowerCase() === 'k' || (event.shiftKey && event.key.toLowerCase() === 'f')))) return false
    const root = document.querySelector('.mc-root')
    const active = document.activeElement
    // 页面没焦点或焦点在会摘面板里时接管；焦点在输入框/别的面板时让给它们。
    const idle = !active || active === document.body || active === document.documentElement
    const inside = root && active && root.contains(active)
    const typing = active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName || '')
    // With the palette open, its input lives in a body portal; the global
    // shortcut must still toggle it closed instead of typing into the query.
    if (searchOpen && (idle || inside || active?.closest?.('.mc-ui-search-dialog'))) {
      if (inside && typing) return false
      event.preventDefault()
      setSearchOpen(false)
      setSearchQuery('')
      return true
    }
    if (!((idle || inside) && !(inside && typing))) return false
    event.preventDefault()
    setSearchQuery('')
    setSearchOpen(true)
    return true
  }, { order: 10 })

  const setupBlocked = Boolean(data) && !signal.restarting && (
    setupMode || data.env?.ready === false ||
    ['stopped', 'error'].includes(data.backend?.state)
  )

  // 打开记录的落点统一是资料库：把「要看哪条、从哪个时间点看」交给 records-bus，
  // 资料库挂载后自己取走（不再靠 prop 在「还没挂载」的时候传递）。
  const openRecord = React.useCallback((record, time) => {
    const id = record && typeof record === 'object' ? record.id : record
    if (!id) return
    changeView('library')
    focusRecord({
      id,
      title: (record && typeof record === 'object' && record.title) || '',
      kind: (record && typeof record === 'object' && record.kind) || '',
      time: typeof time === 'number' ? time : null
    })
  }, [])

  function openSearchResult(result) {
    const target = result?.target || {}
    const kind = result?.kind || ''
    // 卡片类结果没有 session_id：链接直接打开原网页，卡包/便利签回首页定位。
    if (kind === 'doc' && target.url) {
      setSearchOpen(false)
      setSearchQuery('')
      openExternal('url', target.url).catch((failure) => showNotice(failure?.message || '无法打开链接'))
      return true
    }
    if (kind === 'pack' && target.pack_id) {
      setSearchOpen(false)
      setSearchQuery('')
      changeView('home')
      setPackFocus({ id: target.pack_id, nonce: Date.now() })
      return true
    }
    if (kind === 'note' && target.note_id) {
      setSearchOpen(false)
      setSearchQuery('')
      changeView('home')
      setNoteFocus({ id: target.note_id, nonce: Date.now() })
      return true
    }
    if (!target.session_id) {
      // Keep the dialog (and the query) open so the user can pick something else.
      showNotice('无法定位该结果。')
      return false
    }
    setSearchOpen(false)
    setSearchQuery('')
    openRecord({
      id: target.session_id,
      title: result.title || result.name || '记录',
      kind: result.kind || ''
    }, typeof target.time === 'number' ? target.time : null)
    return true
  }

  const handleCaptureCreated = React.useCallback((payload) => {
    setHomeRevision((value) => value + 1)
    setRevision((value) => value + 1)
    if (payload && typeof payload === 'object' && payload.kind === 'doc') {
      const card = payload.card || {}
      const name = card.title || '链接卡片'
      if (payload.warning) showNotice(`已登记链接卡片《${name}》：${payload.warning}`)
      else if (payload.link_only) showNotice(`已登记链接卡片《${name}》，首页摘录墙和会话 @ 都能看到。`)
      else showNotice(`已生成会摘卡片《${name}》，首页摘录墙和会话 @ 都能看到。`)
      return
    }
    if (payload && typeof payload === 'object' && payload.batch) {
      changeView('home')
      setBatchFocus({ id: payload.batch.id, nonce: Date.now() })
      const summary = payload.summary || {}
      if (summary.added || summary.skipped || summary.failed) {
        const parts = [`已加入 ${summary.added || 0} 条`]
        if (summary.skipped) parts.push(`自动跳过 ${summary.skipped} 条重复`)
        if (summary.failed) parts.push(`${summary.failed} 条失败`)
        showNotice(parts.join('，'))
      }
      return
    }
    if (payload && typeof payload === 'object' && Array.isArray(payload.ids)) {
      changeView('home')
      const summary = payload.summary || {}
      const parts = [`已导入 ${payload.ids.length} 个文件`]
      if (payload.pack?.title) parts.push(`已收进「${payload.pack.title}」`)
      if (payload.pack_error) parts.push(`卡包创建失败：${payload.pack_error}`)
      const failedNames = (Array.isArray(payload.results) ? payload.results : [])
        .filter((row) => !row.ok)
        .map((row) => row.name || row.title)
        .filter(Boolean)
      if (summary.failed) {
        const shown = failedNames.slice(0, 2).join('、')
        parts.push(`${summary.failed} 个失败${shown ? `：${shown}${failedNames.length > 2 ? ' 等' : ''}` : ''}`)
      }
      showNotice(parts.join('，'))
      if (payload.pack?.id) setPackFocus({ id: payload.pack.id, nonce: Date.now() })
      return
    }
    const id = payload && typeof payload === 'object' ? payload.id : payload
    if (!id) return
    const summary = payload && typeof payload === 'object' ? payload.summary : null
    if (summary?.skipped || summary?.failed) {
      showNotice([summary.skipped ? `自动跳过 ${summary.skipped} 条重复` : '',
        summary.failed ? `${summary.failed} 条失败` : ''].filter(Boolean).join('，'))
    }
    openRecord({ id, title: '正在处理…' })
  }, [openRecord])

  const handleNewCapture = React.useCallback(({ url = '', urls = null, kind = '' } = {}) => {
    setNewInitialUrl(url)
    setNewInitialUrls(Array.isArray(urls) && urls.length ? urls : null)
    setNewInitialKind(kind)
    setNewOpen(true)
  }, [])
  const clearBatchFocus = React.useCallback(() => setBatchFocus(null), [])
  const clearPackFocus = React.useCallback(() => setPackFocus(null), [])
  const clearNoteFocus = React.useCallback(() => setNoteFocus(null), [])
  const refreshStatus = React.useCallback(() => setRevision((value) => value + 1), [])

  return (
    <div className="mc-root">
      <div className="mc-ambient" aria-hidden="true"><i /><i /><i /></div>
      <TopBar
        t={t}
        view={view}
        onView={(next) => { changeView(next); clearFocus(); setBatchFocus(null) }}
        libraries={libraries}
        activeLibrary={activeLibrary}
        libraryBusy={libraryBusy}
        onLibrarySelect={(entry) => switchLibrary(entry)}
        onLibraryCreate={() => setLibraryManage(true)}
        onLibraryManage={() => setLibraryManage(true)}
        onSearch={() => { setSearchQuery(''); setSearchOpen(true) }}
        onHelp={() => setHelpOpen(true)}
        onSettings={() => setSettingsRequest(getSettingsRequest() || { tab: 'models', nonce: Date.now() })}
        settingsDisabled={setupBlocked || forceSetup}
      />

      {libraryHint && !setupBlocked ? (
        <div className="mc-lib-hint" role="status">
          <span>
            当前工作区属于「{libraryHint.name}」资料空间，正在显示「
            {activeLibrary?.name || '当前空间'}」的数据。
          </span>
          <button type="button" disabled={libraryBusy}
            onClick={() => switchLibrary({ id: libraryHint.id, name: libraryHint.name })}>
            切换到「{libraryHint.name}」
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="mc-error" role="alert">
          <p className="mc-error-title">{t('status.hostError')}</p>
          <p className="mc-error-text">{error}</p>
          <p className="mc-error-text">{t('status.errorHint')}</p>
          <button type="button" className="mc-button" onClick={() => setRevision((value) => value + 1)}>
            {t('common.retry')}
          </button>
        </div>
      ) : null}

      {!error && data && !setupBlocked && data.locations?.dataDirWritable === false ? (
        <div className="mc-banner mc-banner-warn">
          <span>数据目录不可写</span>
          <span className="mc-banner-hint">
            请给 DeepSeek Harness 完全磁盘访问权限后完全退出（⌘Q）再打开；
            或在会摘面板右上角「设置 → 采集 → 存储位置」换一个可写目录。
          </span>
          <button type="button" className="mc-button mc-button-small"
            onClick={() => openFullDiskAccess().catch(() => {})}>打开系统设置</button>
        </div>
      ) : null}

      {!error && !data ? (
        <div className="mc-setup-loading">
          <span className="mc-setup-spinner" />
          <span>正在检查本地环境…</span>
        </div>
      ) : null}

      {!error && (setupBlocked || forceSetup) ? (
        <Deferred
          chunk="settings"
          view="SetupWizard"
          loading={(
            <div className="mc-setup-loading">
              <span className="mc-setup-spinner" />
              <span>正在加载首次配置…</span>
            </div>
          )}
          props={{
            t,
            status: data,
            onComplete: (payload = {}) => {
              setSetupMode(false)
              setForceSetup(false)
              setRevision((value) => value + 1)
              setHomeRevision((value) => value + 1)
              changeView('home')
              load(false)
              if (payload?.start) {
                setNewInitialUrl('')
                setNewInitialKind(payload.start)
                setNewOpen(true)
              }
            }
          }}
        />
      ) : null}

      {!error && data && !setupBlocked && !forceSetup && visitedViews.home ? (
        <div className="mc-view-slot" hidden={view !== 'home'}>
        <MemoHomePage
          t={t}
          active={view === 'home'}
          revision={homeRevision}
          onOpenRecord={openRecord}
          onNewCapture={handleNewCapture}
          onToast={showNotice}
          onCaptureCreated={handleCaptureCreated}
          batchFocus={batchFocus}
          onBatchFocusHandled={clearBatchFocus}
          packFocus={packFocus}
          onPackFocusHandled={clearPackFocus}
          noteFocus={noteFocus}
          onNoteFocusHandled={clearNoteFocus}
          library={activeLibrary}
          dataDir={data?.locations?.dataDirCanonical || data?.locations?.dataDir || data?.library?.dataDir || ''}
        />
        </div>
      ) : null}

      {!error && data && !setupBlocked && !forceSetup && visitedViews.library ? (
        <div className="mc-view-slot" hidden={view !== 'library'}>
        <MemoRecordsBrowser
          key={data?.library?.id || data?.library?.dataDir || data?.locations?.dataDir || 'default'}
          t={t}
          active={view === 'library'}
          statusData={data}
          onStatusRefresh={refreshStatus}
        />
        </div>
      ) : null}

      <Presence open={Boolean(libraryTarget)}>
      {libraryTarget ? (
        <Dialog open onOpenChange={(next) => {
          if (next || libraryBusy) return
          setLibraryTarget(null)
          setLibraryWork([])
        }} label="切换资料空间" className="mc-modal mc-confirm" closeOnOutside={false}>
          <div className="mc-section-title">还有任务在跑</div>
          <p className="mc-foot-meta">
            切到「{libraryTarget.name}」需要先停本地引擎。{busyWorkText(libraryWork)}会受影响；
            正在采集的直播会先保存已经录到的部分，再如实结束。
          </p>
          <div className="mc-actions">
            <button type="button" className="mc-button" disabled={libraryBusy}
              onClick={() => { setLibraryTarget(null); setLibraryWork([]) }}>取消</button>
            <button type="button" className="mc-button" data-variant="primary" disabled={libraryBusy}
              onClick={() => switchLibrary(libraryTarget, true)}>
              {libraryBusy ? '正在收尾并切换…' : '停止采集并切换'}
            </button>
          </div>
        </Dialog>
      ) : null}
      </Presence>

      <Presence open={Boolean(libraryManage)}>
      {libraryManage ? (
        <Dialog open onOpenChange={(next) => { if (!next) setLibraryManage(false) }} label="资料空间"
          className="mc-modal mc-lib-modal" closeOnOutside={false}>
          <div className="mc-lib-modal-head">
            <span className="mc-lib-modal-title">资料空间</span>
            <button type="button" className="mc-icon-button" onClick={() => setLibraryManage(false)}
              aria-label="关闭">×</button>
          </div>
          <LibraryPanel
            t={t}
            rows={libraries}
            active={activeLibrary}
            sharedDir={data?.sharedDir || ''}
            dataDir={data?.locations?.dataDir || ''}
            busy={libraryBusy}
            showSharing={false}
            variant="dialog"
            onSwitch={(entry) => switchLibrary(entry)}
            onChanged={reloadLibraries}
          />
        </Dialog>
      ) : null}
      </Presence>

      <Presence open={Boolean(settingsRequest && !setupBlocked && !forceSetup)}>
      {settingsRequest && !setupBlocked && !forceSetup ? (
        <Dialog open onOpenChange={(next) => { if (!next) { closeSettings(); setSettingsRequest(null) } }}
          label="会摘设置" className="mc-modal mc-settings-dialog">
          <Deferred
            chunk="settings"
            view="SettingsDialog"
            props={{
              embedded: true,
              t,
              request: settingsRequest,
              onClose: () => { closeSettings(); setSettingsRequest(null) },
              onRestartSetup: () => {
                closeSettings()
                setSettingsRequest(null)
                setForceSetup(true)
              }
            }}
            // 占位保持弹层的骨架，不然打开设置的瞬间会闪一下「没有框」的白页。
            loading={(
              <>
                <div className="mc-settings-dialog-head">
                  <span className="mc-settings-dialog-title">会摘设置</span>
                  <button type="button" className="mc-icon-button" aria-label="关闭设置"
                    onClick={() => { closeSettings(); setSettingsRequest(null) }}>×</button>
                </div>
                <div className="mc-settings-dialog-body">
                  <div className="mc-deferred-note">正在加载设置…</div>
                </div>
              </>
            )}
          />
        </Dialog>
      ) : null}
      </Presence>

      <Presence open={helpOpen}>
      {helpOpen ? (
        <HelpDialog
          onClose={() => setHelpOpen(false)}
          onStart={(kind) => {
            setHelpOpen(false)
            changeView('home')
            setNewInitialUrl('')
            setNewInitialKind(kind)
            setNewOpen(true)
          }}
        />
      ) : null}
      </Presence>

      <Presence open={Boolean(!setupBlocked && !forceSetup && searchOpen)}>
      {!setupBlocked && !forceSetup && searchOpen ? (
        <GlobalSearchDialog
          t={t}
          initialQuery={searchQuery}
          onClose={() => { setSearchOpen(false); setSearchQuery('') }}
          onOpenResult={openSearchResult}
        />
      ) : null}
      </Presence>

      <Presence open={Boolean(!setupBlocked && !forceSetup && newOpen)}>
      {!setupBlocked && !forceSetup && newOpen ? (
        <NewCaptureDialog
          t={t}
          statusData={data}
          initialUrl={newInitialUrl}
          initialUrls={newInitialUrls}
          initialKind={newInitialKind}
          onClose={() => { setNewOpen(false); setNewInitialUrl(''); setNewInitialUrls(null); setNewInitialKind('') }}
          onSubmitted={() => {
            // 批量表单会保持打开继续加下一批；先刷新墙上的批次卡，完成后只差定位。
            setHomeRevision((value) => value + 1)
            setRevision((value) => value + 1)
          }}
          onCreated={(payload) => {
            setNewOpen(false)
            setNewInitialUrl('')
            setNewInitialUrls(null)
            setNewInitialKind('')
            handleCaptureCreated(payload)
          }}
        />
      ) : null}
      </Presence>
    </div>
  )
}
