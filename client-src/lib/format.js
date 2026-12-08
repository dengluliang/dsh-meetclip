export function pad(value) {
  return String(Math.max(0, Math.floor(value))).padStart(2, '0')
}

export function clock(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  if (total >= 3600) return `${Math.floor(total / 3600)}:${pad((total % 3600) / 60)}:${pad(total % 60)}`
  return `${pad(total / 60)}:${pad(total % 60)}`
}

export function duration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  if (total >= 3600) return `${Math.floor(total / 3600)} 小时 ${Math.floor((total % 3600) / 60)} 分`
  if (total >= 60) return `${Math.floor(total / 60)} 分 ${total % 60} 秒`
  return `${total} 秒`
}

export function bytes(value) {
  const size = Number(value) || 0
  if (size >= 1024 ** 3) return `${(size / 1024 ** 3).toFixed(1)} GB`
  if (size >= 1024 ** 2) return `${(size / 1024 ** 2).toFixed(1)} MB`
  if (size >= 1024) return `${(size / 1024).toFixed(0)} KB`
  return `${size} B`
}

export function dateTime(epochSeconds, locale = 'zh-CN') {
  if (!epochSeconds) return ''
  try {
    return new Intl.DateTimeFormat(locale, {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }).format(new Date(epochSeconds * 1000))
  } catch {
    return new Date(epochSeconds * 1000).toLocaleString()
  }
}

export function dayLabel(epochSeconds, locale = 'zh-CN') {
  if (!epochSeconds) return ''
  try {
    return new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', weekday: 'short' })
      .format(new Date(epochSeconds * 1000))
  } catch {
    return new Date(epochSeconds * 1000).toLocaleDateString()
  }
}

export function statusText(status, t, partial = false) {
  if (partial) return t('status.partial')
  const map = {
    pending: '待开始',
    queued: '排队中',
    recording: '采集中',
    processing: '处理中',
    done: '已完成',
    error: '出错',
    cancelled: '已取消'
  }
  return map[status] || status || ''
}

export function kindInfo(kind) {
  switch (kind) {
    case 'meeting': return { label: '会议', tone: 'meeting' }
    case 'link_video': return { label: '视频', tone: 'video' }
    default: return { label: '直播', tone: 'live' }
  }
}

export function statusTone(status) {
  if (status === 'done') return 'ok'
  if (status === 'error') return 'error'
  if (status === 'recording' || status === 'processing') return 'busy'
  if (status === 'queued' || status === 'pending') return 'warn'
  return 'idle'
}

export function groupSessions(sessions) {
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000
  const startOfYesterday = startOfToday - 86400
  const weekday = (new Date(startOfToday * 1000).getDay() + 6) % 7
  const startOfWeek = startOfToday - weekday * 86400
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime() / 1000
  const groups = [
    { id: 'active', label: '进行中', items: [] },
    { id: 'today', label: '今天', items: [] },
    { id: 'yesterday', label: '昨天', items: [] },
    { id: 'week', label: '本周', items: [] },
    { id: 'month', label: '本月', items: [] },
    { id: 'earlier', label: '更早', items: [] }
  ]
  const byId = Object.fromEntries(groups.map((group) => [group.id, group]))
  for (const session of sessions) {
    const active = session.status === 'recording' || session.status === 'processing' || session.status === 'queued'
    const stamp = session.started_at || session.created_at || 0
    if (active) byId.active.items.push(session)
    else if (stamp >= startOfToday) byId.today.items.push(session)
    else if (stamp >= startOfYesterday) byId.yesterday.items.push(session)
    else if (stamp >= startOfWeek) byId.week.items.push(session)
    else if (stamp >= startOfMonth) byId.month.items.push(session)
    else byId.earlier.items.push(session)
  }
  return groups.filter((group) => group.items.length > 0)
}

function transcriptOrder(a, b) {
  const difference = Number(a?.start) - Number(b?.start)
  if (difference) return difference
  if (typeof a?.id === 'number' && typeof b?.id === 'number') return a.id - b.id
  return 0
}

export function patchTranscriptOverlay(current, payload) {
  const kind = payload?.kind
  if (kind === 'transcript_reset') {
    return { rows: new Map(), partials: new Map() }
  }
  if (!['transcript_partial', 'transcript_chunk_done', 'transcript'].includes(kind)) {
    return current || { rows: new Map(), partials: new Map() }
  }

  const rows = new Map(current?.rows || [])
  const partials = new Map(current?.partials || [])
  const chunkId = String(payload.chunk_id ?? payload.event_id ?? `transcript:${Number(payload.start) || 0}`)
  if (kind === 'transcript' && !payload.chunk_id) {
    const text = String(payload.text || '')
    if (text.trim()) {
      rows.set(chunkId, {
        id: `transcript-${chunkId}`,
        chunk_id: chunkId,
        staged: Boolean(payload.staged),
        start: Number(payload.start) || 0,
        end: Number(payload.end) || 0,
        text,
        speaker: null
      })
    }
    return { rows, partials }
  }
  if (kind === 'transcript_partial') {
    if (rows.has(chunkId)) return current || { rows, partials }
    partials.set(chunkId, {
      chunk_id: chunkId,
      start: Number(payload.start) || 0,
      end: Number(payload.end) || 0,
      text: String(payload.text || '')
    })
  } else {
    partials.delete(chunkId)
    const text = String(payload.text || '')
    if ((kind === 'transcript' || !payload.staged) && text.trim()) {
      rows.set(chunkId, {
        id: `${kind === 'transcript' ? 'transcript' : 'chunk'}-${chunkId}`,
        chunk_id: chunkId,
        staged: kind === 'transcript' && Boolean(payload.staged),
        start: Number(payload.start) || 0,
        end: Number(payload.end) || 0,
        text,
        speaker: null
      })
    }
  }
  return { rows, partials }
}

export function reconcileTranscriptOverlay(overlay, detail) {
  if (!overlay || !detail) return overlay || { rows: new Map(), partials: new Map() }
  const stored = Array.isArray(detail.transcripts) ? detail.transcripts : []
  const previews = Array.isArray(detail.transcript_previews) ? detail.transcript_previews : []
  const storedAt = (start) => stored.some((row) => Math.abs(Number(row.start) - Number(start)) < 0.001)
  const previewChunks = new Set(previews.map((part) => String(part.chunk_id || '')))
  let changed = false
  const rows = new Map(overlay.rows || [])
  const partials = new Map(overlay.partials || [])

  for (const [chunkId, row] of rows) {
    if (storedAt(row.start)) {
      rows.delete(chunkId)
      changed = true
    }
  }
  for (const [chunkId, part] of partials) {
    if (storedAt(part.start) || previewChunks.has(chunkId)) {
      partials.delete(chunkId)
      changed = true
    }
  }
  return changed ? { rows, partials } : overlay
}

export function preserveTranscriptIdentity(previous, next) {
  if (!next || !Array.isArray(next.transcripts) || !previous || !Array.isArray(previous.transcripts)) return next
  const previousById = new Map(previous.transcripts.map((row) => [String(row.id), row]))
  const transcripts = next.transcripts.map((row) => {
    const prior = previousById.get(String(row.id))
    if (!prior) return row
    const keys = Object.keys(row)
    if (keys.length === Object.keys(prior).length && keys.every((key) => prior[key] === row[key])) return prior
    return row
  })
  return { ...next, transcripts }
}

export function mergeTranscripts(detail, extra = {}) {
  if (!detail) return []
  const stored = Array.isArray(detail.transcripts) ? detail.transcripts : []
  const pending = Array.isArray(extra.rows) ? extra.rows : []
  const pendingRows = pending.filter((row) => row.staged || !stored.some((saved) =>
    Math.abs(Number(saved.start) - Number(row.start)) < 0.001))
  const baseStored = pendingRows.some((row) => row.staged)
    ? stored.filter((saved) => !pendingRows.some((row) => row.staged &&
      ((Number(saved.start) < Number(row.end) && Number(row.start) < Number(saved.end)) ||
        Math.abs(Number(saved.start) - Number(row.start)) < 0.001)))
    : stored
  const saved = pendingRows.length ? [...baseStored, ...pendingRows] : stored
  const pendingChunks = new Set(pendingRows.map((row) => String(row.chunk_id || '')))
  const pendingStarts = pendingRows.map((row) => Number(row.start))
  const snapshotPreviews = Array.isArray(detail.transcript_previews) ? detail.transcript_previews : []
  const extraPreviews = Array.isArray(extra.partials) ? extra.partials : []
  const previewByChunk = new Map()
  for (const part of snapshotPreviews) {
    const chunkId = String(part.chunk_id || '')
    if (pendingChunks.has(chunkId) || pendingStarts.some((start) => Math.abs(start - Number(part.start)) < 0.001)) continue
    previewByChunk.set(chunkId || `snapshot-${previewByChunk.size}`, part)
  }
  for (const part of extraPreviews) {
    const chunkId = String(part.chunk_id || '')
    if (pendingChunks.has(chunkId)) continue
    previewByChunk.set(chunkId || `overlay-${previewByChunk.size}`, part)
  }
  const previews = [...previewByChunk.values()]
    .filter((part) => (part.text || '').trim().length > 0)
  if (previews.length === 0) return pendingRows.length ? saved.sort(transcriptOrder) : stored
  const overlaps = (row, part) =>
    (row.start < part.end && part.start < row.end) || Math.abs(row.start - part.start) < 0.001
  const recording = detail.recording || detail.processing
  const keptSaved = recording
    ? saved.filter((row) => !previews.some((part) => overlaps(row, part)))
    : saved
  const keptPreviews = recording
    ? previews
    : previews.filter((part) => !saved.some((row) => overlaps(row, part)))
  const mapped = keptPreviews.map((part, index) => ({
    id: `preview-${part.chunk_id || index}`,
    start: part.start,
    end: part.end,
    text: part.text,
    speaker: part.speaker || null,
    preview: true
  }))
  return [...keptSaved, ...mapped].sort(transcriptOrder)
}

export function speakerName(detail, raw) {
  if (!raw) return ''
  return detail?.speakers?.[raw] || raw
}

// One transcript row as plain text, matching what the reading view shows:
// time code first, then the speaker name when known.
export function transcriptLine(row, detail) {
  const text = String(row?.text || '').trim()
  if (!text) return ''
  const speaker = speakerName(detail, row?.speaker)
  const time = clock(row?.start)
  return speaker ? `[${time}] ${speaker}：${text}` : `[${time}] ${text}`
}

export function transcriptText(rows, detail) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => transcriptLine(row, detail))
    .filter(Boolean)
    .join('\n')
}
