// 剪贴板链接识别：用户刚复制的一段文本，如果基本就是一个链接，就判成可采集目标。
//
// 这里只做“判类型”，不碰 DOM / 剪贴板 API（方便单测）。真正的可达性、直播状态、
// 正文质量仍由后端预检（/api/precheck）与预读（/api/link/*）判断。
import { MAX_BATCH_LINKS, parseLinks, platformLabel } from './links.js'

// 整段剪贴板里，链接之外的文字最多留这么多；再多就当成正文，不自动提示。
const AROUND_LIMIT = 40
// 只认“整段基本只有一个链接”：两个以上说明是转发合集，交给批量表单而不是自动弹窗。
const MAX_URLS = 1
// 单条路径：链接之外只允许 40 字，所以整段超过这个长度就一定判负，不必再跑正则+全文替换。
// （4096 已经远超任何真实链接长度，正常剪贴板走不到这个分支。）
const MAX_SINGLE_CHARS = 8192
// 批量路径：剪贴板可能是「整页正文」（几 MB，实测 2MB ≈ 57ms/轮）。50 条链接加文案远短于
// 这个长度，扫前 200k 字符就够；否则每 1.8s 的轮询都要在主线程上做一次全量正则。
const MAX_SCAN_CHARS = 200_000

// 直播采集支持 B站和抖音；其他直播站不自动提示，免得弹出必败的预检。
const LIVE_HOSTS = ['live.bilibili.com', 'live.douyin.com']
const UNSUPPORTED_LIVE_HOSTS = ['live.douyu.com', 'live.huya.com', 'live.kuaishou.com']
const LIVE_LABELS = { 'live.bilibili.com': 'B站直播', 'live.douyin.com': '抖音直播' }
const FEISHU_HOST = /(^|\.)feishu\.cn$|(^|\.)larksuite\.com$|(^|\.)feishu\.net$/
const FEISHU_DOC_PATH = /^\/(docx|docs|wiki|sheets|base|mindnotes|file|drive)\//
const WECHAT_HOST = 'mp.weixin.qq.com'

const URL_RE = /https?:\/\/[^\s"'<>]+/gi
// 链接后面紧跟中文、句号、右括号时，那部分不属于 URL。
const URL_TAIL_RE = /[)"'“”‘’>\],.;:!?，。；：！？、\u4e00-\u9fff]+$/u
const WRAP_RE = /[\s"'“”‘’「」『』《》〈〉()（）[\]{}<>:：,，。.、;；!！?？\-—_*]+/g
const LOCAL_HOST_RE = /^(localhost|127\.|0\.0\.0\.0$|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)/i

export function normalizeClipboardText(value) {
  return String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .trim()
}

function parseHttp(value) {
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (!url.hostname) return null
    return url
  } catch {
    return null
  }
}

export function bareHost(hostname) {
  return String(hostname || '').toLowerCase().replace(/^www\./, '')
}

export function isLocalHost(hostname) {
  const host = bareHost(hostname)
  return !host || host === 'localhost' || LOCAL_HOST_RE.test(host) || host.endsWith('.local')
}

/** 比较两条链接是否是同一个目标：忽略末尾斜杠、#片段与常见分享追踪参数。 */
export function linkKey(value) {
  const url = parseHttp(String(value || '').trim())
  if (!url) return ''
  url.hash = ''
  url.searchParams.delete('utm_source')
  url.searchParams.delete('utm_medium')
  url.searchParams.delete('utm_campaign')
  url.searchParams.delete('share_source')
  url.searchParams.delete('share_medium')
  url.searchParams.delete('vd_source')
  return url.href.replace(/\/+$/, '').toLowerCase()
}

/**
 * 从一段剪贴板文本里取出唯一一条链接。
 * 返回 null 表示“不该自动提示”：没有链接、多条链接、或链接外还带着长正文。
 */
export function extractClipboardUrl(text) {
  const raw = normalizeClipboardText(text)
  if (!raw) return null
  // 正文长到装不下一整段链接 + 40 字旁白，直接判负。
  if (raw.length > MAX_SINGLE_CHARS) return null
  const matches = raw.match(URL_RE) || []
  if (matches.length === 0 || matches.length > MAX_URLS) return null
  const cleaned = matches[0].replace(URL_TAIL_RE, '')
  const url = parseHttp(cleaned)
  if (!url) return null
  const rest = raw.replace(matches[0], '').replace(WRAP_RE, '')
  if (rest.length > AROUND_LIMIT) return null
  return url
}

// 手机端「正在直播」分享文案：链接前还有一大段中文，不能套用 40 字的短文案限制。
// 只对带直播字样 + 唯一 v.douyin.com 短链的文本放宽；是否能采仍由后端预检定。
const LIVE_SHARE_TEXT = /正在直播|直播中/

export function extractLiveShareUrl(text) {
  const raw = normalizeClipboardText(text)
  if (!raw || raw.length > MAX_SINGLE_CHARS || !LIVE_SHARE_TEXT.test(raw)) return null
  const matches = raw.match(URL_RE) || []
  if (matches.length !== 1) return null
  const url = parseHttp(matches[0].replace(URL_TAIL_RE, ''))
  return url && bareHost(url.hostname) === 'v.douyin.com' ? url : null
}

/**
 * 把剪贴板文本判成一个可采集目标。
 *
 * @returns {{kind:'launch'|'video'|'doc', url:string, label:string, host:string}|null}
 *   kind 直接对应采集表单的类型；label 是给提示条看的短文案（B站直播 / 公众号 / 网页…）。
 */
export function classifyClipboard(text, { isDone = () => false } = {}) {
  let url = extractClipboardUrl(text)
  let liveShare = false
  if (!url) {
    url = extractLiveShareUrl(text)
    liveShare = Boolean(url)
  }
  if (!url) return null
  const host = bareHost(url.hostname)
  if (!host || isLocalHost(host)) return null
  if (!/\./.test(host)) return null

  const href = url.href
  // 已经在库里的链接不再提示：包括从卡片右键「复制链接」写回剪贴板的情况。
  if (isDone(href)) return null

  if (UNSUPPORTED_LIVE_HOSTS.includes(host)) return null
  if (LIVE_HOSTS.includes(host)) {
    return { kind: 'launch', url: href, label: LIVE_LABELS[host] || '直播', host }
  }
  if (liveShare) {
    return { kind: 'launch', url: href, label: '抖音直播', host }
  }

  // b23.tv 这类短链分不清直播还是视频，自动弹窗会弹错表单；留给用户自己贴。
  if (host === 'b23.tv') return null

  const parsed = parseLinks(href)
  if (parsed.accepted.length) {
    const first = parsed.accepted[0]
    return { kind: 'video', url: first.url, label: `${platformLabel(first.platform)}视频`, host }
  }

  if (host === WECHAT_HOST) {
    return { kind: 'doc', url: href, label: '公众号文章', host }
  }
  if (FEISHU_HOST.test(host) && FEISHU_DOC_PATH.test(url.pathname || '/')) {
    return { kind: 'doc', url: href, label: '飞书文档', host }
  }
  // 其余 http(s) 网页都当链接卡片处理：能读正文就读，读不到自动降级成仅链接。
  return { kind: 'doc', url: href, label: '网页', host }
}

// 批量提示至少要有这么多条：一条仍走上面的单条路径，两套 UI 不打架。
const MIN_BATCH = 2

/** 超长正文只扫前 MAX_SCAN_CHARS：切点退到最近的空白，免得把半截 URL 当成一条链接。 */
function scanWindow(raw) {
  if (raw.length <= MAX_SCAN_CHARS) return raw
  const cut = raw.slice(0, MAX_SCAN_CHARS)
  const edge = Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf(' '))
  return edge > MAX_SCAN_CHARS / 2 ? cut.slice(0, edge) : cut
}

/**
 * 多条视频链接：只认「平台白名单 + 真视频页」，返回一组可批量导入的链接。
 *
 * 和单条路径的差别：不做「链接外文字不超过 40 字」的限制——转发合集、合集标题、
 * 「1. 2. 3.」编号列表都天然带文案；改成靠 parseLinks 的平台白名单与视频页正则挡噪声
 * （淘宝/公众号/文档一概进不来）。直播链接单独计数，因为发布会预检是按单个房间做的，
 * 不能混进批量。
 *
 * @returns {{kind:'videos', urls:string[], labels:string[], live:number,
 *   skipped:object, truncated:boolean, key:string}|null}
 */
export function classifyClipboardBatch(text, { min = MIN_BATCH, max = MAX_BATCH_LINKS, isDone = () => false } = {}) {
  const raw = normalizeClipboardText(text)
  if (!raw) return null
  const parsed = parseLinks(scanWindow(raw), { max })
  const rows = parsed.accepted.filter((row) => !isDone(row.url))
  if (rows.length < min) return null
  return {
    kind: 'videos',
    urls: rows.map((row) => row.url),
    labels: [...new Set(rows.map((row) => platformLabel(row.platform)).filter(Boolean))],
    live: parsed.live.length,
    skipped: parsed.skipped,
    truncated: Number(parsed.skipped.overflow) > 0,
    // 忽略用：整批「识别到的目标」的指纹（视频 + 直播间），顺序无关。
    // 直播也算进来，否则忽略过 2 条视频后，再复制「同 2 条视频 + 1 个直播间」会被
    // 旧指纹吞掉，"另有直播间"那句提示永远见不到。
    key: [...rows.map((row) => linkKey(row.url)), ...parsed.live.map((row) => linkKey(row.url))]
      .sort().join('\n')
  }
}
