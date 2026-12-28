// 剪贴板监听：用户复制了一个可识别的链接后，首页弹一条提示，确认即打开对应采集/预读表单。
//
// 只在「首页可见、窗口有焦点、没有弹层、没在输入」时读剪贴板；读不到就安静退出。
// 隐私：剪贴板内容只在内存里比较，不写 localStorage / 不上报；只把「忽略过的链接」
// 记进 sessionStorage，关掉页面即清空。
import { classifyClipboard, classifyClipboardBatch, linkKey, normalizeClipboardText } from '../../lib/clipboard-link.js'

const POLL_MS = 1800
const DISMISS_KEY = 'meetclip.clipboard.dismissed.v1'
const DISMISS_BATCH_KEY = 'meetclip.clipboard.dismissed.batch.v1'
const TYPING_SELECTOR = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'

function readDismissed(key) {
  try {
    const rows = JSON.parse(sessionStorage.getItem(key) || '[]')
    return new Set(Array.isArray(rows) ? rows.filter((row) => typeof row === 'string') : [])
  } catch {
    return new Set()
  }
}

function saveDismissed(key, set) {
  try {
    sessionStorage.setItem(key, JSON.stringify([...set].slice(-80)))
  } catch {}
}

function clipboardApi() {
  try {
    return typeof navigator !== 'undefined' && navigator.clipboard?.readText ? navigator.clipboard : null
  } catch {
    return null
  }
}

export function useClipboardLink({ enabled = true, paused = false, knownUrls = [], onAccept, onAcceptBatch } = {}) {
  const [link, setLink] = React.useState(null)
  const [batch, setBatch] = React.useState(null)
  const [denied, setDenied] = React.useState(false)
  // 视图切走时，已经在等待 readText() 的那次扫描也可能继续回来；用 ref
  // 在 await 之后再确认一次，隐藏视图不弹建议。
  const enabledRef = React.useRef(enabled)
  enabledRef.current = enabled
  const pausedRef = React.useRef(paused)
  pausedRef.current = paused
  const lastTextRef = React.useRef('')
  const dismissedRef = React.useRef(readDismissed(DISMISS_KEY))
  const dismissedBatchRef = React.useRef(readDismissed(DISMISS_BATCH_KEY))
  const deniedRef = React.useRef(false)
  const knownRef = React.useRef(new Set())
  const acceptRef = React.useRef(onAccept)
  acceptRef.current = onAccept
  const acceptBatchRef = React.useRef(onAcceptBatch)
  acceptBatchRef.current = onAcceptBatch

  const knownKey = React.useMemo(() => knownUrls.map((url) => linkKey(url)).filter(Boolean).join('\n'), [knownUrls])
  React.useEffect(() => {
    knownRef.current = new Set(knownKey ? knownKey.split('\n') : [])
  }, [knownKey])

  const scan = React.useCallback(async () => {
    if (!enabled || paused) return
    if (!enabledRef.current || pausedRef.current) return
    if (typeof document === 'undefined') return
    if (document.visibilityState !== 'visible') return
    if (typeof document.hasFocus === 'function' && !document.hasFocus()) return
    // 弹层（采集、设置、确认框）打开时不打扰
    if (document.querySelector('.mc-ui-dialog')) return
    const active = document.activeElement
    if (active && typeof active.closest === 'function' && active.closest(TYPING_SELECTOR)) {
      // Typing somewhere else means the old card suggestion is stale. Reset
      // the last read so leaving the input re-classifies the same clipboard.
      setLink(null)
      setBatch(null)
      lastTextRef.current = ''
      return
    }

    const api = clipboardApi()
    if (!api) return
    let text = ''
    try {
      text = await api.readText()
    } catch (failure) {
      if (!enabledRef.current || pausedRef.current) return
      // 浏览器需要用户手势/权限；记下后等下一次点击再试，别反复弹权限框。
      if (failure?.name === 'NotAllowedError' || failure?.name === 'SecurityError') {
        deniedRef.current = true
        setDenied(true)
      }
      return
    }
    // 读取期间视图被隐藏/弹层打开：结果作废，不能落到隐藏首页里。
    if (!enabledRef.current || pausedRef.current) return
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
    if (deniedRef.current) {
      deniedRef.current = false
      setDenied(false)
    }
    const normalized = normalizeClipboardText(text)
    if (!normalized || normalized === lastTextRef.current) return
    lastTextRef.current = normalized
    const isDone = (url) => knownRef.current.has(linkKey(url))
    // 先试单条：意图明确，一个按钮就转。单条不成立再看是不是一整套视频链接。
    const hit = classifyClipboard(normalized, { isDone })
    if (hit) {
      setBatch(null)
      setLink(dismissedRef.current.has(linkKey(hit.url)) ? null : hit)
      return
    }
    const hitBatch = classifyClipboardBatch(normalized, { isDone })
    if (!hitBatch) {
      // Clipboard is now ordinary text (or a known link): drop the old offer.
      setLink(null)
      setBatch(null)
      return
    }
    setLink(null)
    setBatch(dismissedBatchRef.current.has(hitBatch.key) ? null : hitBatch)
  }, [enabled, paused])

  React.useEffect(() => {
    if (!enabled) return undefined
    scan()
    const timer = setInterval(scan, POLL_MS)
    const wake = () => { if (document.visibilityState === 'visible') scan() }
    window.addEventListener('focus', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', wake)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [enabled, scan])

  // 权限被拦后，等下一次用户手势再试一次：浏览器只在这种时机接受剪贴板读取。
  React.useEffect(() => {
    if (!denied || !enabled) return undefined
    const retry = () => scan()
    window.addEventListener('pointerdown', retry, { once: true, capture: true })
    return () => window.removeEventListener('pointerdown', retry, { capture: true })
  }, [denied, enabled, scan])

  const accept = React.useCallback(() => {
    const hit = link
    if (!hit) return
    setLink(null)
    acceptRef.current?.(hit)
  }, [link])

  const dismiss = React.useCallback(() => {
    const hit = link
    if (hit) {
      dismissedRef.current.add(linkKey(hit.url))
      saveDismissed(DISMISS_KEY, dismissedRef.current)
    }
    setLink(null)
  }, [link])

  // 批量提示只负责「把链接填进表单」，不自动预读：一次点击不该触发 N 个网络请求。
  const acceptBatch = React.useCallback(() => {
    const hit = batch
    if (!hit) return
    setBatch(null)
    acceptBatchRef.current?.(hit)
  }, [batch])

  const dismissBatch = React.useCallback(() => {
    const hit = batch
    if (hit?.key) {
      dismissedBatchRef.current.add(hit.key)
      saveDismissed(DISMISS_BATCH_KEY, dismissedBatchRef.current)
    }
    setBatch(null)
  }, [batch])

  return { link, batch, denied, accept, dismiss, acceptBatch, dismissBatch }
}
