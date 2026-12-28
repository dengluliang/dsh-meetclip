import { meetingOptions, retranscribeSession, updateOptions as patchOptions } from '../lib/api.js'
import { initialLanguage } from '../lib/language.js'
import { Dialog } from '../interaction/dialog.jsx'

export function RetranscribeDialog({ t, sessionId, detail, onClose, onDone }) {
  const meta = detail?.meta || {}
  const [options, setOptions] = React.useState(null)
  const initialProvider = meta.asr_engine?.provider === 'mimo' ? 'mimo' : 'default'
  const [provider, setProvider] = React.useState(initialProvider)
  const [initialLang, setInitialLang] = React.useState(() => initialLanguage(meta.language_hint, null))
  const [language, setLanguage] = React.useState(() => initialLanguage(meta.language_hint, null))
  const [hotwords, setHotwords] = React.useState(meta.hotwords || '')
  const [busy, setBusy] = React.useState('')
  const [error, setError] = React.useState('')
  const [errorSource, setErrorSource] = React.useState('')
  const languageTouched = React.useRef(false)
  const missing = Array.isArray(detail?.asr_failures) ? detail.asr_failures.length : 0
  const legacySpeakers = Boolean(detail?.speakers && Object.keys(detail.speakers).length)
  // Compare with the effective initial language, not with an empty hint: old
  // records without a hint are shown with the configured default and must
  // not claim a from-scratch transcription before the user changes anything.
  const restartRequired = provider !== initialProvider || (language || '') !== (initialLang || '')

  React.useEffect(() => {
    meetingOptions().then((value) => {
      setOptions(value)
      // 旧记录的 language_hint 为空：显示设置里的默认语种，而不是空白的「自动」。
      if (!meta.language_hint && value?.default_language) {
        setInitialLang(value.default_language)
        if (!languageTouched.current) setLanguage(value.default_language)
      }
    }).catch((failure) => {
      setError(failure?.message || String(failure))
      setErrorSource('load')
    })
  }, [])

  const hotwordSupported = options?.hotwords_supported !== false
  const languages = options?.languages || []

  function clearSaveError() {
    if (errorSource !== 'save') return
    setError('')
    setErrorSource('')
  }

  async function save(startAfter) {
    setBusy(startAfter ? 'retranscribe' : 'save')
    setError('')
    setErrorSource('')
    try {
      const body = {
        language,
        hotwords: hotwordSupported ? hotwords : ''
      }
      if (provider !== 'default') body.asr_provider = provider
      await patchOptions(sessionId, body)
      if (startAfter) {
        await retranscribeSession(sessionId, restartRequired ? { resume: false } : {})
      }
      onDone?.()
      onClose()
    } catch (failure) {
      setError(failure?.message || String(failure))
      setErrorSource('save')
    } finally {
      setBusy('')
    }
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose?.() }} label="转写选项"
      className="mc-modal mc-event-editor" closeOnOutside={false}>
        <div className="mc-modal-head"><h3>转写选项</h3><button type="button" className="mc-icon-button" disabled={Boolean(busy)} onClick={onClose} aria-label="关闭转写选项">×</button></div>
        <p className="mc-card-text">
          修改后可沿用到下次转录；已完成的片段不会重复识别，旧文字会保留到新结果成功。
          {missing > 0 ? ` 当前有 ${missing} 个片段没完成，不改引擎/语种时只补这些片段。` : ''}
          {restartRequired ? ' 引擎或语种已改变，保存后会从头转录。' : ''}
        </p>
        {legacySpeakers ? (
          <p className="mc-card-text">这条记录已有发言人标签；重新转写会清除它们，且不会再生成新的发言人。</p>
        ) : null}

        <label className="mc-form-row">
          <span>引擎</span>
          <select className="mc-input mc-select" value={provider} disabled={Boolean(busy)}
            aria-describedby={error ? 'mc-retranscribe-error' : undefined}
            onChange={(event) => { setProvider(event.target.value); clearSaveError() }}>
            <option value="default">跟随默认设置</option>
            <option value="mimo">云端识别</option>
          </select>
        </label>
        <label className="mc-form-row">
          <span>语种</span>
          <select className="mc-input mc-select" value={language} disabled={Boolean(busy)}
            aria-describedby={error ? 'mc-retranscribe-error' : undefined}
            onChange={(event) => { languageTouched.current = true; setLanguage(event.target.value); clearSaveError() }}>
            {languages.length
              ? languages.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)
              : <option value="auto">自动识别</option>}
          </select>
        </label>
        <label className="mc-form-row">
          <span>热词</span>
          <input className="mc-input" value={hotwords} disabled={!hotwordSupported || Boolean(busy)}
            aria-describedby={error ? 'mc-retranscribe-error' : undefined}
            onChange={(event) => { setHotwords(event.target.value); clearSaveError() }}
            placeholder={hotwordSupported ? '人名、产品名或术语，用逗号分隔' : '当前引擎不支持热词'} />
        </label>
        {error ? <p className="mc-error-text" role="alert" id="mc-retranscribe-error">{error}</p> : null}
        <div className="mc-modal-actions">
          <button type="button" className="mc-button" disabled={Boolean(busy)} onClick={onClose}>取消</button>
          <button type="button" className="mc-button" disabled={Boolean(busy)} onClick={() => save(false)}>{busy === 'save' ? '保存中…' : '仅保存'}</button>
          <button type="button" className="mc-button" data-variant="primary" disabled={Boolean(busy) || options?.asr_ready === false} onClick={() => save(true)}>
            {busy === 'retranscribe' ? '提交中…'
              : busy === 'save' ? '保存中…'
                : restartRequired ? '保存并从头转录'
                  : missing > 0 ? '保存并补转录'
                    : '保存并开始转录'}
          </button>
        </div>
    </Dialog>
  )
}
