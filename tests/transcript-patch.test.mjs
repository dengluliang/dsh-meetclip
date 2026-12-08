import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeTranscripts, patchTranscriptOverlay, preserveTranscriptIdentity, reconcileTranscriptOverlay } from '../client-src/lib/format.js'

const emptyOverlay = () => ({ rows: new Map(), partials: new Map() })

test('partial updates replace the chunk draft without adding a final row', () => {
  let overlay = patchTranscriptOverlay(emptyOverlay(), {
    kind: 'transcript_partial', chunk_id: 'run:0:10', start: 0, end: 10, text: 'first'
  })
  overlay = patchTranscriptOverlay(overlay, {
    kind: 'transcript_partial', chunk_id: 'run:0:10', start: 0, end: 10, text: 'updated'
  })
  assert.equal(overlay.partials.size, 1)
  assert.equal(overlay.partials.get('run:0:10').text, 'updated')
  assert.equal(overlay.rows.size, 0)
})

test('chunk completion promotes a row and ignores late partials', () => {
  let overlay = patchTranscriptOverlay(emptyOverlay(), {
    kind: 'transcript_partial', chunk_id: 'run:0:10', start: 0, end: 10, text: 'draft'
  })
  overlay = patchTranscriptOverlay(overlay, {
    kind: 'transcript_chunk_done', chunk_id: 'run:0:10', start: 0, end: 10, text: 'final'
  })
  const completed = overlay.rows.get('run:0:10')
  assert.equal(completed.text, 'final')
  assert.equal(overlay.partials.size, 0)
  overlay = patchTranscriptOverlay(overlay, {
    kind: 'transcript_partial', chunk_id: 'run:0:10', start: 0, end: 10, text: 'late'
  })
  assert.equal(overlay.partials.size, 0)
  assert.equal(overlay.rows.get('run:0:10'), completed)
})

test('local transcript events append incrementally without a full snapshot', () => {
  const overlay = patchTranscriptOverlay(emptyOverlay(), {
    kind: 'transcript', event_id: 11, start: 3, end: 8, text: 'local segment'
  })
  assert.equal(overlay.rows.size, 1)
  assert.equal(overlay.rows.get('11').text, 'local segment')
})

test('staged and empty completions do not add rows', () => {
  let overlay = patchTranscriptOverlay(emptyOverlay(), {
    kind: 'transcript_chunk_done', chunk_id: 'staged', start: 0, end: 10, text: 'replacement', staged: true
  })
  overlay = patchTranscriptOverlay(overlay, {
    kind: 'transcript_chunk_done', chunk_id: 'silent', start: 10, end: 20, text: '   '
  })
  assert.equal(overlay.rows.size, 0)
  assert.equal(overlay.partials.size, 0)
})

test('reset clears pending rows and drafts', () => {
  let overlay = patchTranscriptOverlay(emptyOverlay(), {
    kind: 'transcript_chunk_done', chunk_id: 'old', start: 0, end: 10, text: 'old'
  })
  overlay = patchTranscriptOverlay(overlay, {
    kind: 'transcript_partial', chunk_id: 'new', start: 10, end: 20, text: 'draft'
  })
  overlay = patchTranscriptOverlay(overlay, { kind: 'transcript_reset' })
  assert.equal(overlay.rows.size, 0)
  assert.equal(overlay.partials.size, 0)
})

test('snapshot reconciliation removes rows by start and reflected previews by chunk id', () => {
  const overlay = {
    rows: new Map([['done', { chunk_id: 'done', start: 10, end: 20, text: 'done' }]]),
    partials: new Map([['draft', { chunk_id: 'draft', start: 20, end: 30, text: 'draft' }]])
  }
  const reconciled = reconcileTranscriptOverlay(overlay, {
    transcripts: [{ id: 1, start: 10.0005, end: 20, text: 'server-adjusted' }],
    transcript_previews: [{ chunk_id: 'draft', start: 20, end: 30, text: 'draft' }]
  })
  assert.equal(reconciled.rows.size, 0)
  assert.equal(reconciled.partials.size, 0)
})

test('merge keeps stored row identity while adding stable pending rows and partials', () => {
  const saved = { id: 1, start: 0, end: 5, text: 'saved', speaker: null }
  const pending = { id: 'chunk-run:5:10', chunk_id: 'run:5:10', start: 5, end: 10, text: 'pending', speaker: null }
  const detail = { recording: true, transcripts: [saved], transcript_previews: [] }
  const merged = mergeTranscripts(detail, {
    rows: [pending],
    partials: [{ chunk_id: 'run:10:15', start: 10, end: 15, text: 'draft' }]
  })
  assert.equal(merged[0], saved)
  assert.equal(merged[1], pending)
  assert.equal(merged[2].text, 'draft')
  assert.equal(mergeTranscripts(detail, { rows: [] })[0], saved)
})

test('merge deduplicates snapshot and pending rows by start, regardless of final text', () => {
  const saved = { id: 9, start: 5, end: 10, text: 'server text' }
  const pending = { id: 'chunk-run:5:10', chunk_id: 'run:5:10', start: 5.0005, end: 10, text: 'client text' }
  const merged = mergeTranscripts({ transcripts: [saved], transcript_previews: [] }, { rows: [pending] })
  assert.deepEqual(merged, [saved])
  assert.equal(mergeTranscripts({ transcripts: [saved] })[0], saved)
})

test('staged rows replace overlapping stored rows until the final snapshot arrives', () => {
  const saved = { id: 3, start: 0, end: 10, text: 'old' }
  const staged = { id: 'transcript-1', chunk_id: '1', staged: true, start: 0.2, end: 9.8, text: 'new' }
  const merged = mergeTranscripts({ transcripts: [saved], transcript_previews: [] }, { rows: [staged] })
  assert.deepEqual(merged, [staged])
})

test('successive snapshots preserve identical stored row objects', () => {
  const stored = { id: 1, start: 0, end: 5, text: 'unchanged', speaker: null }
  const previous = { transcripts: [stored] }
  const next = preserveTranscriptIdentity(previous, { transcripts: [{ ...stored }] })
  assert.equal(next.transcripts[0], stored)
  const edited = preserveTranscriptIdentity(previous, { transcripts: [{ ...stored, text: 'edited' }] })
  assert.notEqual(edited.transcripts[0], stored)
})
