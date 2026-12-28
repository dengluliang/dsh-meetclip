import { Menu } from '../../interaction/menu.jsx'
import { libraryMeta, sortLibraries } from '../../lib/libraries.js'

/**
 * 资料空间切换器：顶部导航右侧的玻璃胶囊。
 *
 * 切换是跨视图的全局状态，所以入口放在首页与资料库共用的头部；
 * 菜单里除了切换，还有新建与管理（管理跳设置 → 资料空间）。
 */
export function LibrarySwitcher({ rows, active, busy, onSelect, onCreate, onManage, defaultOpen = false }) {
  const list = sortLibraries(rows)
  const name = active?.name || '未命名空间'
  const items = [
    { id: 'head', type: 'label', label: '切换资料空间' },
    ...list.map((row) => ({
      id: row.id,
      label: row.name,
      checked: Boolean(row.active),
      description: libraryMeta(row) || (row.active ? '正在使用' : ''),
      disabled: Boolean(busy) || (!row.active && row.exists === false),
      onSelect: () => { if (!row.active && !busy) onSelect?.(row) }
    })),
    { id: 'sep', type: 'separator' },
    { id: 'create', label: '新建资料空间…', icon: '＋', disabled: Boolean(busy), onSelect: () => onCreate?.() },
    { id: 'manage', label: '管理资料空间…', icon: '⚙', onSelect: () => onManage?.() }
  ]

  return (
    <div className="mc-lib-switch">
      <Menu
        label="切换资料空间"
        align="end"
        className="mc-lib-menu"
        defaultOpen={defaultOpen}
        items={items}
        trigger={
          <button type="button" className="mc-lib-trigger"
            title={active?.dataDir ? `${name}\n${active.dataDir}` : name}
            disabled={Boolean(busy)}>
            <span className="mc-lib-dot" aria-hidden="true" />
            <span className="mc-lib-name">{busy ? '切换中…' : name}</span>
            <span className="mc-lib-caret" aria-hidden="true">⌄</span>
          </button>
        }
      />
    </div>
  )
}
