// 批量加入视频链接的结果口径：新增 / 自动跳过重复 / 失败 / 队列满。
//
// 重复链接在提交前（预读读到 existing）和提交后（并发期间别人先加了）都可能出现，
// 两处都按「自动跳过」计数，不再让用户二次确认；表单、结果列表和首页提示共用这份逻辑。

export function linkBatchSummary(rows = []) {
  const list = Array.isArray(rows) ? rows : []
  return {
    added: list.filter((row) => row?.ok && row?.id).length,
    skipped: list.filter((row) => row?.duplicate || row?.skipped).length,
    failed: list.filter((row) => !row?.ok && !row?.duplicate && !row?.skipped
      && !row?.queue_full && !row?.queueFull).length,
    queueFull: list.filter((row) => row?.queue_full || row?.queueFull).length
  }
}

/** 提交后仍留在输入框里的行：失败和队列满的；重复行已自动移除，不再等用户确认。 */
export function linkBatchLeftovers(rows = []) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row && !row.ok && !row.duplicate && !row.skipped)
    .map((row) => String(row.url || ''))
    .filter(Boolean)
}

/** 预读已判定「在库中」的条目不再提交，其余保持表单顺序。 */
export function submittableEntries(entries = []) {
  return (Array.isArray(entries) ? entries : []).filter((entry) => entry?.url && !entry?.existing)
}
