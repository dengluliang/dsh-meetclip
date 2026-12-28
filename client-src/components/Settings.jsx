import { SettingsAbout } from './SettingsAbout.jsx'
import { SettingsBackup } from './SettingsBackup.jsx'
import { SettingsAccount } from './SettingsAccount.jsx'
import { SettingsCapture } from './SettingsCapture.jsx'
import { SettingsFeishu } from './SettingsFeishu.jsx'
import { SettingsLibraries } from './SettingsLibraries.jsx'
import { SettingsLive } from './SettingsLive.jsx'
import { SettingsModels } from './SettingsModels.jsx'
import { SettingsVideo } from './SettingsVideo.jsx'
import { prefersReducedMotion, withViewTransition } from '../interaction/motion.js'

const TABS = [
  ['models', 'settings.tab.models', '模型'],
  ['account', 'settings.tab.account', '账号'],
  ['capture', 'settings.tab.capture', '采集'],
  ['feishu', 'settings.tab.feishu', '飞书'],
  ['libraries', 'settings.tab.libraries', '资料空间'],
  ['backup', 'settings.tab.backup', '备份'],
  ['about', 'settings.tab.about', '关于']
]

const VALID = new Set(TABS.map(([id]) => id))

export function Settings({ t, initialTab = '', focusAnchor = '', focusNonce = 0, onRestartSetup = null, onClose = null }) {
  const [tab, setTab] = React.useState(() => {
    if (VALID.has(initialTab)) return initialTab
    const saved = localStorage.getItem('meetclip.settingsTab')
    return VALID.has(saved) ? saved : 'models'
  })
  // Tabs are mounted lazily, then kept hidden so drafts (base URL, API key,
  // backup choices, ...) survive switching. Scroll positions are per tab.
  const [visited, setVisited] = React.useState(() => ({ [tab]: true }))
  const shellRef = React.useRef(null)
  const scrollByTab = React.useRef({})

  function selectTab(next) {
    if (next === tab) return
    const host = shellRef.current?.closest?.('.mc-settings-dialog-body')
    if (host) scrollByTab.current[tab] = host.scrollTop
    withViewTransition(() => {
      setVisited((current) => (current[next] ? current : { ...current, [next]: true }))
      setTab(next)
    })
    localStorage.setItem('meetclip.settingsTab', next)
  }

  React.useEffect(() => {
    const host = shellRef.current?.closest?.('.mc-settings-dialog-body')
    if (host) host.scrollTop = scrollByTab.current[tab] || 0
  }, [tab])

  React.useEffect(() => {
    if (!VALID.has(initialTab)) return
    setVisited((current) => (current[initialTab] ? current : { ...current, [initialTab]: true }))
    setTab(initialTab)
  }, [initialTab, focusNonce])

  React.useEffect(() => {
    if (!focusAnchor || typeof document === 'undefined') return
    const timer = setTimeout(() => {
      const node = document.querySelector(`[data-settings-anchor="${focusAnchor}"]`)
      if (node && typeof node.scrollIntoView === 'function') {
        node.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
      }
    }, 80)
    return () => clearTimeout(timer)
  }, [focusAnchor, focusNonce, tab])

  function label(key, fallback) {
    const value = typeof t === 'function' ? t(key) : ''
    return value && value !== key ? value : fallback
  }

  return (
    <div className="mc-settings-shell" ref={shellRef}>
      <header className="mc-settings-hero">
        <h2 className="mc-settings-title">会摘设置</h2>
      </header>

      <nav className="mc-settings-tabs" role="tablist" aria-label="会摘设置">
        {TABS.map(([id, key, fallback]) => (
          <button key={id} type="button" role="tab" className="mc-settings-tab" autoFocus={tab === id}
            aria-selected={tab === id} onClick={() => selectTab(id)}>
            {label(key, fallback)}
          </button>
        ))}
      </nav>

      <div className="mc-settings-pane" hidden={tab !== 'models'}>{visited.models ? <SettingsModels t={t} /> : null}</div>
      <div className="mc-settings-pane" hidden={tab !== 'account'}>{visited.account ? <SettingsAccount /> : null}</div>
      <div className="mc-settings-pane" hidden={tab !== 'libraries'}>{visited.libraries ? <SettingsLibraries t={t} /> : null}</div>
      <div className="mc-settings-pane" hidden={tab !== 'capture'}>
        {visited.capture ? (
        <div className="mc-settings-panel">
          <SettingsCapture t={t} />
          <SettingsLive t={t} />
          <SettingsVideo t={t} />
        </div>
        ) : null}
      </div>
      <div className="mc-settings-pane" hidden={tab !== 'backup'}>{visited.backup ? <SettingsBackup t={t} onClose={onClose} /> : null}</div>
      <div className="mc-settings-pane" hidden={tab !== 'feishu'}>{visited.feishu ? <SettingsFeishu /> : null}</div>
      <div className="mc-settings-pane" hidden={tab !== 'about'}>{visited.about ? <SettingsAbout t={t} onRestartSetup={onRestartSetup} /> : null}</div>
    </div>
  )
}
