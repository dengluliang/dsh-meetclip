import assert from 'node:assert/strict'
import test from 'node:test'

import {
  mergeQuoteSpans, normalizeQuoteText, quoteFromRow, quoteSimilarity, resolveQuoteHits
} from '../client-src/lib/quotes.js'

const rows = [
  { start: 0, end: 5, text: '大家好，今天聊一聊冬季用车。' },
  { start: 5, end: 12, text: '第一，出发前要检查胎压和玻璃水。' },
  { start: 12, end: 20, text: '第二，充电前要提前热车，并注意跟车距离。' }
]

test('normalizeQuoteText 只折叠空白，不动全角标点', () => {
  assert.equal(normalizeQuoteText('  第一，\n检查  胎压。 '), '第一， 检查 胎压。')
  assert.equal(normalizeQuoteText('，。！？'), '，。！？')
})

test('quoteFromRow 取整句的 start/end/原文', () => {
  assert.deepEqual(quoteFromRow(rows[1]), {
    ts: 5, ts_end: 12, text: rows[1].text, before: '', after: '', scope: 'sentence'
  })
})

test('整句和片段都能精确锚回转写行', () => {
  const quotes = [
    { id: 1, ts: 5, ts_end: 12, scope: 'sentence', text: rows[1].text },
    { id: 2, ts: 12, ts_end: 20, scope: 'fragment', text: '提前热车' }
  ]
  const result = resolveQuoteHits(quotes, rows)
  assert.equal(result.anchors.get(1).exact, true)
  assert.equal(result.anchors.get(1).rowIndex, 1)
  assert.deepEqual(result.byRow.get(1), [{ quoteId: 1, start: 0, end: rows[1].text.length }])
  const fragment = result.byRow.get(2)[0]
  assert.equal(rows[2].text.slice(fragment.start, fragment.end), '提前热车')
})

test('原文空白和标点被重写后仍能找到原句', () => {
  const spaced = resolveQuoteHits([
    { id: 1, ts: 6, ts_end: 10, text: '第一  出发前要检查胎压和玻璃水' }
  ], rows)
  assert.equal(spaced.anchors.get(1).exact, true)
  assert.equal(spaced.anchors.get(1).rowIndex, 1)
  // 标点级兜底比较时 quote 文本里没有句号，高亮自然止于“水”后；不应扩到别的字符。
  assert.equal(rows[1].text.slice(spaced.byRow.get(1)[0].start, spaced.byRow.get(1)[0].end),
    '第一，出发前要检查胎压和玻璃水')
})

test('跨行多选合成一条 quote，并拆回多段 span', () => {
  const quote = { id: 1, ts: 5, ts_end: 20, scope: 'fragment', text: '玻璃水。 第二' }
  const result = resolveQuoteHits([quote], rows)
  assert.equal(result.anchors.get(1).exact, true)
  assert.equal(result.anchors.get(1).spans.length, 2)
  const first = result.byRow.get(1)[0]
  const second = result.byRow.get(2)[0]
  assert.equal(rows[1].text.slice(first.start, first.end), '玻璃水。')
  assert.equal(rows[2].text.slice(second.start, second.end), '第二')
})

test('原文被小幅重写时按相似度做行级锚定，不给错字画下划线', () => {
  const result = resolveQuoteHits([
    { id: 1, ts: 12, ts_end: 20, text: '第二，充电之前要提前热车，并注意跟车距离。' }
  ], rows)
  const anchor = result.anchors.get(1)
  assert.equal(anchor.exact, false)
  assert.equal(anchor.missing, false)
  assert.equal(anchor.rowIndex, 2)
  assert.equal(anchor.spans.length, 0)
  assert.equal(result.byRow.has(2), false)
})

test('原文彻底对不上时仍保留时间锚（可点击 seek），标记 missing', () => {
  const result = resolveQuoteHits([
    { id: 1, ts: 13, ts_end: 14, text: '完全找不到的句子' }
  ], rows)
  const anchor = result.anchors.get(1)
  assert.equal(anchor.exact, false)
  assert.equal(anchor.missing, true)
  assert.equal(anchor.rowIndex, 2)
})

test('没有转写行时仍有 anchor 记录，不抛异常', () => {
  const result = resolveQuoteHits([{ id: 1, ts: 0, ts_end: 0, text: '一句话' }], [])
  assert.equal(result.anchors.get(1).rowIndex, null)
  assert.equal(result.anchors.get(1).missing, true)
})

test('quoteSimilarity 对相同文本为 1，对无关文本足够低', () => {
  assert.equal(quoteSimilarity('提前热车', '提前热车'), 1)
  assert.ok(quoteSimilarity('提前热车，注意跟车距离', '提前热车，注意跟车距离。') > 0.9)
  assert.ok(quoteSimilarity('提前热车', '今晚吃火锅') < 0.3)
})

test('mergeQuoteSpans 合并重叠和相邻区间', () => {
  const text = 'abcdefghij'
  assert.deepEqual(mergeQuoteSpans([
    { start: 2, end: 5 }, { start: 4, end: 7 }, { start: 9, end: 12 }, { start: 7, end: 7 }
  ], text.length), [{ start: 2, end: 7 }, { start: 9, end: 10 }])
  assert.deepEqual(mergeQuoteSpans(null, 3), [])
})
