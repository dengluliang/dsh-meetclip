import assert from 'node:assert/strict'
import test from 'node:test'
import { linkBatchLeftovers, linkBatchSummary, submittableEntries } from '../client-src/lib/link-batch.js'

test('linkBatchSummary separates added, auto-skipped duplicates, failures and queue-full rows', () => {
  const rows = [
    { ok: true, id: 'a', url: 'https://a' },
    { ok: false, duplicate: true, skipped: true, url: 'https://b', existing: { id: 'old' } },
    { ok: false, skipped: true, url: 'https://c' },
    { ok: false, queue_full: true, url: 'https://d' },
    { ok: false, queueFull: true, url: 'https://e' },
    { ok: false, url: 'https://f', message: '不支持' },
    { ok: true, url: 'https://g' }
  ]
  assert.deepEqual(linkBatchSummary(rows), { added: 1, skipped: 2, failed: 1, queueFull: 2 })
  assert.deepEqual(linkBatchSummary(), { added: 0, skipped: 0, failed: 0, queueFull: 0 })
})

test('linkBatchLeftovers keeps retriable rows and drops auto-skipped duplicates', () => {
  const rows = [
    { ok: true, id: 'a', url: 'https://added' },
    { ok: false, duplicate: true, skipped: true, url: 'https://dupe' },
    { ok: false, queue_full: true, url: 'https://queue' },
    { ok: false, url: 'https://failed', message: '链接无效' }
  ]
  assert.deepEqual(linkBatchLeftovers(rows), ['https://queue', 'https://failed'])
})

test('submittableEntries drops entries already in the library and empty rows', () => {
  const entries = [
    { url: 'https://new1' },
    { url: 'https://old', existing: { id: 'old' } },
    { url: '' },
    { url: 'https://new2', existing: null }
  ]
  assert.deepEqual(submittableEntries(entries).map((entry) => entry.url), ['https://new1', 'https://new2'])
})
