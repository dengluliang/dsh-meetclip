import { loadChunk } from '../lib/chunks.js'

/**
 * 按需 chunk 的渲染壳：先画占位，chunk 到了再换成真组件。
 *
 * 这里不用 React.lazy / Suspense：宿主的 chunk 是「注册 + 取导出」，没有模块
 * 默认导出可 lazy，直接拿导出里的具名组件更清楚，也方便在失败时给出可点的重试。
 *
 * @param {object} props
 * @param {string} props.chunk - 按需模块名（见 lib/chunks.js 的 SPECS）。
 * @param {string} props.view - 该模块里要渲染的具名导出。
 * @param {object} [props.props] - 透传给真组件的属性。
 * @param {*} [props.loading] - 占位内容；不给就什么都不渲染。
 */
export function Deferred({ chunk, view, props = {}, loading = null }) {
  const [loaded, setLoaded] = React.useState(null)
  const [error, setError] = React.useState('')
  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false
    setError('')
    loadChunk(chunk).then((module) => {
      if (cancelled) return
      if (typeof module?.[view] !== 'function') {
        setError(`按需模块 ${chunk} 里没有 ${view}`)
        return
      }
      // 注意 setLoaded(() => Component)：直接 setLoaded(Component) 会被 React 当成
      // 状态更新函数调用，组件被当作 (prev) => next 执行一次，直接炸。
      setLoaded(() => module[view])
    }).catch((reason) => {
      if (!cancelled) setError(reason?.message || String(reason))
    })
    return () => { cancelled = true }
  }, [chunk, view, attempt])

  if (loaded) {
    const View = loaded
    return <View {...props} />
  }
  if (error) {
    return (
      <div className="mc-deferred-failed" role="alert">
        <span>界面没加载出来：{error}</span>
        <button type="button" className="mc-button mc-button-small"
          onClick={() => setAttempt((value) => value + 1)}>重试</button>
      </div>
    )
  }
  return loading
}
