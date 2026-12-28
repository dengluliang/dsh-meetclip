import { previewFeishuDoc } from '../../lib/api.js'

let probeSerial = 0
function useProbeId() {
  const ref = React.useRef(0)
  if (!ref.current) ref.current = ++probeSerial
  return ref.current
}

/**
 * 真正读一篇文档才算飞书可用。设置页、账号页和首次引导共用。
 */
export function FeishuDocProbe({ compact = false, onLogin, onSuccess }) {
  const probeId = useProbeId()
  const errorId = `mc-feishu-probe-error-${probeId}`
  const [url, setUrl] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [result, setResult] = React.useState(null)
  const [error, setError] = React.useState(null)
  const sequenceRef = React.useRef(0)
  const abortRef = React.useRef(null)

  React.useEffect(() => () => {
    sequenceRef.current += 1
    abortRef.current?.abort()
  }, [])

  function changeUrl(value) {
    setUrl(value)
    setResult(null)
    setError(null)
    if (abortRef.current) {
      // Editing the link invalidates the in-flight probe and its old success.
      sequenceRef.current += 1
      abortRef.current.abort()
      abortRef.current = null
      setBusy(false)
    }
  }

  async function run() {
    if (busy) return
    const value = url.trim()
    if (!value) { setError({ message: '先粘贴一篇飞书文档链接', invalid: true }); return }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const sequence = ++sequenceRef.current
    setBusy(true)
    setResult(null)
    setError(null)
    try {
      const next = await previewFeishuDoc({ url: value, signal: controller.signal })
      if (sequence !== sequenceRef.current) return
      setResult(next)
      onSuccess?.(next)
    } catch (failure) {
      if (sequence !== sequenceRef.current || failure?.name === 'AbortError') return
      setError({
        code: failure?.data?.code || '',
        message: failure?.message || '读取失败',
        hint: failure?.data?.hint || '',
        invalid: false
      })
    } finally {
      if (sequence === sequenceRef.current) {
        setBusy(false)
        abortRef.current = null
      }
    }
  }

  return (
    <div className={`mc-doc-probe${compact ? ' is-compact' : ''}`}>
      <div className="mc-doc-probe-title">验证读取</div>
      <p className="mc-form-note">登录只代表账号有效；读一篇文档才能确认 Agent 和飞书卡片真的能用。</p>
      <div className="mc-doc-probe-row">
        <input className={`mc-input${error?.invalid ? ' mc-invalid' : ''}`} value={url} spellCheck={false}
          placeholder="粘贴一篇飞书文档链接，例如 https://xxx.feishu.cn/docx/…"
          aria-invalid={error?.invalid ? 'true' : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => changeUrl(event.target.value)} />
        <button type="button" className="mc-button" disabled={busy} onClick={run}>
          {busy ? '读取中…' : '测试读取'}
        </button>
      </div>
      {result ? (
        <p className="mc-form-note" data-tone="ok" role="status">
          读取成功：{result.title || '（无标题）'}{result.has_content ? ` · ${result.content_chars} 字正文` : ' · 仅链接'}
        </p>
      ) : null}
      {error ? (
        <div className="mc-doc-probe-error">
          <p className="mc-error-text" role="alert" id={errorId}>{error.message}{error.hint ? `：${error.hint}` : ''}</p>
          <div className="mc-actions">
            {onLogin ? <button type="button" className="mc-button mc-button-small" onClick={onLogin}>去登录飞书</button> : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
