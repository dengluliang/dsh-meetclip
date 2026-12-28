// 金句：把「时间 + 原文快照」重新锚到当前转写行上的纯逻辑。
//
// 不能存 transcripts.id：直播结束/重新转写会 DELETE + INSERT 整份转写。
// 所以存的是用户看到的那句原文 + ts/ts_end + 前后文，读时按当前行重新找。
// 这里不碰 DOM、不碰 React，方便单测。

const SPACE = /\s/

export function normalizeQuoteText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

/** 整句：一行转写的全文就是这条金句的原文。 */
export function quoteFromRow(row) {
  return {
    ts: Number(row?.start) || 0,
    ts_end: Number(row?.end) || Number(row?.start) || 0,
    text: normalizeQuoteText(row?.text),
    before: '',
    after: '',
    scope: 'sentence'
  }
}

function compact(text) {
  const chars = []
  const map = []
  let pendingSpace = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (SPACE.test(ch)) {
      if (chars.length && !pendingSpace) {
        chars.push(' ')
        map.push(i)
        pendingSpace = true
      }
      continue
    }
    chars.push(ch.toLowerCase())
    map.push(i)
    pendingSpace = false
  }
  return { text: chars.join(''), map }
}

const PUNCT = /[\s\p{P}\p{S}]/u

function withoutPunct(text) {
  const chars = []
  const map = []
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (PUNCT.test(ch)) continue
    chars.push(ch.toLowerCase())
    map.push(i)
  }
  return { text: chars.join(''), map }
}

/** 在原文里找金句；返回原始字符串上的 [start,end)。先空白归一，再忽略标点。 */
function locateInText(text, needle) {
  const hay = compact(text)
  const target = compact(needle).text
  if (!target) return null
  const at = hay.text.indexOf(target)
  if (at >= 0) {
    return { start: hay.map[at], end: hay.map[at + target.length - 1] + 1, kind: 'exact' }
  }
  const hayLoose = withoutPunct(text)
  const targetLoose = withoutPunct(needle).text
  if (!targetLoose) return null
  const looseAt = hayLoose.text.indexOf(targetLoose)
  if (looseAt >= 0) {
    return { start: hayLoose.map[looseAt], end: hayLoose.map[looseAt + targetLoose.length - 1] + 1, kind: 'loose' }
  }
  return null
}

function bigrams(text) {
  const counts = new Map()
  for (let i = 0; i < text.length - 1; i += 1) {
    const pair = text.slice(i, i + 2)
    counts.set(pair, (counts.get(pair) || 0) + 1)
  }
  return counts
}

/** 字符 bigram 的 Dice 相似度；只用于“原文被重写后找最像的一行”。 */
export function quoteSimilarity(a, b) {
  const left = withoutPunct(normalizeQuoteText(a)).text
  const right = withoutPunct(normalizeQuoteText(b)).text
  if (!left || !right) return 0
  if (left === right) return 1
  if (left.length < 2 || right.length < 2) return 0
  const aPairs = bigrams(left)
  const bPairs = bigrams(right)
  let overlap = 0
  for (const [pair, count] of aPairs) overlap += Math.min(count, bPairs.get(pair) || 0)
  const total = Math.max(1, left.length - 1) + Math.max(1, right.length - 1)
  return (2 * overlap) / total
}

function candidateWindow(rows, ts, tsEnd) {
  if (!rows.length) return null
  let first = -1
  let last = -1
  for (let i = 0; i < rows.length; i += 1) {
    const start = Number(rows[i].start) || 0
    const end = Number.isFinite(Number(rows[i].end)) ? Number(rows[i].end) : start
    if (end >= ts - 1) { first = i; break }
  }
  for (let i = 0; i < rows.length; i += 1) {
    const start = Number(rows[i].start) || 0
    if (start <= tsEnd + 1) last = i
    else break
  }
  if (first < 0) {
    // 时间全在转写之前：取起点最近的那行。
    let best = 0
    let distance = Infinity
    for (let i = 0; i < rows.length; i += 1) {
      const d = Math.abs((Number(rows[i].start) || 0) - ts)
      if (d < distance) { distance = d; best = i }
    }
    first = best
  }
  if (last < first) last = first
  // 给跨行匹配留一行余量（时间轴偶尔差一两秒）。
  first = Math.max(0, first - 1)
  last = Math.min(rows.length - 1, last + 1)
  return [first, last]
}

/**
 * 把 quotes 锚回 rows（rows 必须是 mergeTranscripts 后的当前转写，含直播 preview 行）。
 *
 * @returns {{ byRow: Map<number, Array<{quoteId: any, start: number, end: number}>>,
 *             anchors: Map<any, {rowIndex: number|null, spans: Array, exact: boolean, missing: boolean}> }}
 */
export function resolveQuoteHits(quotes, rows) {
  const list = Array.isArray(rows) ? rows : []
  const byRow = new Map()
  const anchors = new Map()
  const push = (rowIndex, hit) => {
    if (!byRow.has(rowIndex)) byRow.set(rowIndex, [])
    byRow.get(rowIndex).push(hit)
  }

  ;(Array.isArray(quotes) ? quotes : []).forEach((quote, index) => {
    const id = quote?.id ?? `quote-${index}`
    const text = normalizeQuoteText(quote?.text)
    const ts = Number(quote?.ts) || 0
    const tsEnd = Math.max(ts, Number(quote?.ts_end) || ts)
    if (!list.length) {
      anchors.set(id, { rowIndex: null, spans: [], exact: false, missing: true })
      return
    }
    if (!text) {
      anchors.set(id, { rowIndex: null, spans: [], exact: false, missing: true })
      return
    }
    const window = candidateWindow(list, ts, tsEnd)
    const [first, last] = window
    const starts = []
    let raw = ''
    for (let i = first; i <= last; i += 1) {
      starts.push(raw.length)
      raw += String(list[i].text || '')
      if (i < last) raw += '\n'
    }
    const found = locateInText(raw, text)
    if (found) {
      const spans = []
      for (let i = first; i <= last; i += 1) {
        const a = starts[i - first]
        const b = a + String(list[i].text || '').length
        const start = Math.max(found.start, a)
        const end = Math.min(found.end, b)
        if (end > start) spans.push({ rowIndex: i, start: start - a, end: end - a })
      }
      if (spans.length) {
        spans.forEach((span) => push(span.rowIndex, { quoteId: id, start: span.start, end: span.end }))
        anchors.set(id, { rowIndex: spans[0].rowIndex, spans, exact: true, missing: false })
        return
      }
    }
    // 原文被重写/校正了：找最像的候选行，只做行级锚定（不随便给错字加金）。
    let best = -1
    let bestScore = 0
    for (let i = first; i <= last; i += 1) {
      const score = quoteSimilarity(text, list[i].text)
      if (score > bestScore) { bestScore = score; best = i }
    }
    if (best >= 0 && bestScore >= 0.6) {
      anchors.set(id, { rowIndex: best, spans: [], exact: false, missing: false })
      return
    }
    // 最后退化成“时间最近的一行”：列表点时间仍然能 seek。
    let nearest = 0
    let distance = Infinity
    for (let i = 0; i < list.length; i += 1) {
      const d = Math.abs((Number(list[i].start) || 0) - ts)
      if (d < distance) { distance = d; nearest = i }
    }
    anchors.set(id, { rowIndex: nearest, spans: [], exact: false, missing: true })
  })
  return { byRow, anchors }
}

/** 把同一行上的金句区间合并（重叠/相邻的选区只画一段），给渲染用。 */
export function mergeQuoteSpans(hits, length) {
  const spans = (hits || [])
    .filter((hit) => Number.isFinite(hit?.start) && Number.isFinite(hit?.end)
      && hit.start >= 0 && hit.end > hit.start)
    .map((hit) => ({ start: Math.min(length, hit.start), end: Math.min(length, hit.end) }))
    .filter((hit) => hit.end > hit.start)
    .sort((a, b) => a.start - b.start || b.end - a.end)
  const out = []
  for (const span of spans) {
    const last = out[out.length - 1]
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end)
    else out.push({ ...span })
  }
  return out
}
