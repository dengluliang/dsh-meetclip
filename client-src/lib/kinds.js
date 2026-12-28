// 筛选与搜索共用的一份词表：记录按来源分，卡片按形态分。
// 首页底部工具栏、⌘K 搜索、资料库三处都从这里取，改词只改这一处。

export const RECORD_FILTERS = [
  { id: 'live', label: '直播' },
  { id: 'link_video', label: '视频' },
  { id: 'meeting', label: '会议' }
]

export const CARD_FILTERS = [
  { id: 'doc', label: '链接' },
  { id: 'mark', label: '金句' },
  { id: 'note', label: '便利签' },
  { id: 'pack', label: '卡包' }
]

// 搜索里不单列「金句」：它和旧标记都是记录的字段，命中后回到记录本身。
export const SEARCH_SCOPES = [
  { id: 'all', label: '全部' },
  ...RECORD_FILTERS,
  { id: 'doc', label: '链接' },
  { id: 'note', label: '便利签' },
  { id: 'pack', label: '卡包' }
]

const LABELS = Object.fromEntries([...RECORD_FILTERS, ...CARD_FILTERS].map((item) => [item.id, item.label]))

export function filterLabel(id, fallback = '') {
  return LABELS[id] || fallback || id
}
