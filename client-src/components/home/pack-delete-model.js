// 卡包「全部删除」的纯模型：先把包内每种卡片归成可执行清单，再按类型调用对应接口。
// 不碰 React 与 DOM，node:test 可以直接验证计数、去重、批次展开和失败重试。
export const PACK_DELETE_ACTIVE_STATUSES = [
  'pending', 'queued', 'waiting_for_slot', 'preparing', 'downloading',
  'recording', 'processing', 'transcribing', 'finalizing'
]

export const PACK_DELETE_TYPE_LABELS = {
  session: '条记录',
  batch: '个批次',
  highlight: '个标记',
  note: '张便利签',
  image: '张图片',
  doc: '张链接卡片'
}

function docKey(id) {
  return String(id || '').replace(/^doc:/, '')
}

/**
 * 把卡包拆成删除清单。
 *
 * 批次成员在卡包里只存 `{type,id}`，真正的记录列表来自首页已加载的 `batches`；
 * 找不到批次时返回 `missingBatches`，调用方应先刷新再删，避免只删掉批次卡、
 * 把成员记录留在墙上。
 */
export function packDeletePlan(pack, { batches = [] } = {}) {
  const members = Array.isArray(pack?.members) ? pack.members : []
  const batchMap = new Map(
    (Array.isArray(batches) ? batches : []).map((batch) => [String(batch?.id || ''), batch])
  )
  const counts = { session: 0, batch: 0, highlight: 0, note: 0, image: 0, doc: 0 }
  const records = []
  const seenRecords = new Set()
  const batchIds = []
  const missingBatches = []
  const marks = []
  const notes = []
  const images = []
  const docs = []

  function addRecord(id, kind, status, source, title) {
    const key = String(id || '')
    if (!key || seenRecords.has(key)) return
    seenRecords.add(key)
    records.push({ id: key, kind: kind || '', status: status || '', source, title: title || '' })
  }

  for (const member of members) {
    const type = String(member?.type || '')
    if (counts[type] === undefined) continue
    counts[type] += 1
    if (type === 'session') {
      addRecord(member.id, member.kind, member.status, 'session', member.title)
      continue
    }
    if (type === 'batch') {
      const batchId = String(member.id || '')
      batchIds.push(batchId)
      const batch = batchMap.get(batchId)
      if (!batch) {
        missingBatches.push(batchId)
        continue
      }
      for (const row of batch.members || []) {
        addRecord(row?.id, row?.kind || 'link_video', row?.status, 'batch', row?.title)
      }
      continue
    }
    if (type === 'highlight') {
      marks.push({ id: String(member.id || ''), sessionId: String(member.session_id || '') })
      continue
    }
    if (type === 'note') {
      notes.push(String(member.id || ''))
      continue
    }
    if (type === 'image') {
      images.push(String(member.id || ''))
      continue
    }
    if (type === 'doc') docs.push(docKey(member.id))
  }

  const sessionIds = records.map((record) => record.id)
  const sessionSet = new Set(sessionIds)
  // 记录删除会级联删掉自己的标记；只有独立标记（来源记录不在本次删除范围）才单独删。
  const ownMarks = marks
    .filter((mark) => mark.id && (!mark.sessionId || !sessionSet.has(mark.sessionId)))
    .map((mark) => mark.id)
  const activeRecords = records.filter((record) => PACK_DELETE_ACTIVE_STATUSES.includes(record.status))

  return {
    packId: String(pack?.id || ''),
    title: String(pack?.title || ''),
    total: members.length,
    counts,
    records,
    sessionIds,
    batchIds,
    missingBatches,
    marks: ownMarks,
    notes,
    images,
    docs,
    activeRecords
  }
}

/** 确认弹层里的一句话摘要，例如「3 条记录、1 个批次、2 张链接卡片」。 */
export function packDeleteSummary(plan) {
  const counts = plan?.counts || {}
  return Object.entries(PACK_DELETE_TYPE_LABELS)
    .map(([type, label]) => (Number(counts[type]) > 0 ? `${counts[type]} ${label}` : ''))
    .filter(Boolean)
    .join('、')
}

function failureId(failure) {
  return String(failure?.id || failure?.member?.id || '')
}

/**
 * 执行删除清单：先取消进行中的记录，再批量移记录到废纸篓，最后删其它卡片。
 * 任何一项失败都保留卡包，让用户刷新后能看到剩下的成员并重试。
 */
export async function runPackDelete(plan, services = {}) {
  const {
    deleteSessions, cancelSession, cancelLink, deleteMark,
    deleteStickyNote, deleteBoardImage, deleteDocCard, deletePack,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    retries = 12,
    retryDelay = 500
  } = services
  const failed = []
  const active = Array.isArray(plan?.activeRecords) ? plan.activeRecords : []

  await Promise.all(active.map(async (record) => {
    try {
      if (record.kind === 'link_video' && cancelLink) await cancelLink(record.id)
      else if (cancelSession) await cancelSession(record.id)
    } catch {
      // 已经自己结束/出队的任务取消会 409，不阻塞后续删除。
    }
  }))

  let pending = Array.isArray(plan?.sessionIds) ? plan.sessionIds.slice() : []
  let deletedRecords = 0
  if (pending.length && deleteSessions) {
    let lastError = null
    for (let attempt = 0; attempt < Math.max(1, retries) && pending.length; attempt += 1) {
      try {
        const result = await deleteSessions(pending)
        const failedRows = Array.isArray(result?.failed) ? result.failed : []
        const failedRecords = failedRows.map(failureId).filter(Boolean)
        deletedRecords += Math.max(0, pending.length - failedRecords.length)
        pending = failedRecords
        lastError = null
        if (!pending.length) break
      } catch (error) {
        lastError = error
      }
      if (pending.length && attempt + 1 < retries) await sleep(retryDelay)
    }
    if (pending.length) {
      failed.push({
        type: 'session',
        message: lastError?.message || `${pending.length} 条记录未能删除`,
        ids: pending
      })
    }
  }

  const jobs = [
    ...(plan?.notes || []).map((id) => ({ type: 'note', id, run: () => deleteStickyNote?.(id) })),
    ...(plan?.images || []).map((id) => ({ type: 'image', id, run: () => deleteBoardImage?.(id) })),
    ...(plan?.docs || []).map((id) => ({ type: 'doc', id, run: () => deleteDocCard?.(id) })),
    ...(plan?.marks || []).map((id) => ({ type: 'highlight', id, run: () => deleteMark?.(id) }))
  ].filter((job) => typeof job.run === 'function')
  const settled = await Promise.allSettled(jobs.map((job) => job.run()))
  settled.forEach((result, index) => {
    if (result.status !== 'rejected') return
    const job = jobs[index]
    // 404 说明卡片已被别的窗口删掉，目标状态已经达成。
    if (result.reason?.status === 404) return
    failed.push({ type: job.type, id: job.id, message: result.reason?.message || '删除失败' })
  })

  let packDeleted = false
  if (!failed.length && plan?.packId && deletePack) {
    try {
      await deletePack(plan.packId)
      packDeleted = true
    } catch (error) {
      failed.push({ type: 'pack', id: plan.packId, message: error?.message || '删除卡包失败' })
    }
  }

  return {
    total: Number(plan?.total) || 0,
    deletedRecords,
    deletedCards: jobs.length - failed.filter((row) => row.type !== 'session' && row.type !== 'pack').length,
    failed,
    packDeleted
  }
}
