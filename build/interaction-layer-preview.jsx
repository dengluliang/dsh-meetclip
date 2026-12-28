// Isolated browser fixture for the unified interaction layer. It is a
// verification surface, not product UI: every primitive gets one realistic
// trigger and the smoke script drives it with real clicks and keys.
import React from 'react'
import { createRoot } from 'react-dom/client'
import interactionCss from '../client-src/interaction/interaction.css'
import {
  ConfirmDialog, ContextMenuArea, ContextMenuOverlay, Dialog, Menu, Popover, Tooltip, TooltipProvider, notify, useContextMenu
} from '../client-src/interaction/index.jsx'
import { SortableStack } from '../client-src/interaction/sortable.jsx'
import { InteractionHost } from '../client-src/interaction/host.jsx'
import { SearchSurface } from '../client-src/interaction/search.jsx'

const tokens = {
  '--dsw-alias-bg-base': '#f7f6f3',
  '--dsw-alias-bg-layer-1': '#ffffff',
  '--dsw-alias-bg-layer-2': '#ffffff',
  '--dsw-alias-bg-overlay': '#ffffff',
  '--dsw-alias-label-primary': '#1d1d1f',
  '--dsw-alias-label-secondary': '#6b6b70',
  '--dsw-alias-label-tertiary': '#929298',
  '--dsw-alias-label-primary-inverted': '#ffffff',
  '--dsw-alias-border-l1': 'rgba(0,0,0,.08)',
  '--dsw-alias-border-l2': 'rgba(0,0,0,.12)',
  '--dsw-alias-brand-primary': '#1d1d1f',
  '--dsw-alias-button-primary-fill': '#1d1d1f',
  '--dsw-alias-button-primary-hover': '#333333',
  '--dsw-alias-interactive-bg-hover': 'rgba(0,0,0,.045)',
  '--dsw-alias-interactive-bg-active': 'rgba(0,0,0,.075)',
  '--dsw-alias-state-success-primary': '#2f9d62',
  '--dsw-alias-state-error-primary': '#d24b45',
  '--dsw-alias-state-warn-primary': '#b7791f',
  '--mc-dur-instant': '0.001ms',
  '--mc-dur-none': '0ms',
  '--mc-dur-xs': '100ms',
  '--mc-dur-120': '120ms',
  '--mc-dur-fast': '140ms',
  '--mc-dur-150': '150ms',
  '--mc-dur-sm': '160ms',
  '--mc-dur-180': '180ms',
  '--mc-dur-200': '200ms',
  '--mc-dur-base': '220ms',
  '--mc-dur-md': '240ms',
  '--mc-dur-slow': '340ms',
  '--mc-dur-380': '380ms',
  '--mc-dur-480': '480ms',
  '--mc-dur-xl': '560ms',
  '--mc-dur-800': '800ms',
  '--mc-dur-900': '900ms',
  '--mc-dur-loop': '1100ms',
  '--mc-dur-pulse': '1400ms',
  '--mc-dur-shimmer': '1600ms',
  '--mc-ease': 'cubic-bezier(.22, .82, .24, 1)',
  '--mc-ease-default': 'ease',
  '--mc-ease-in-out': 'ease-in-out',
  '--mc-ease-linear': 'linear',
  '--mc-ease-decelerate': 'cubic-bezier(.2, .8, .2, 1)',
  '--mc-ease-spring': 'cubic-bezier(.2, 1.1, .3, 1)',
  '--mc-ease-bounce': 'cubic-bezier(.2, 1.25, .4, 1)',
  '--mc-ease-overshoot': 'cubic-bezier(.2, .9, .25, 1.2)'
}
for (const [key, value] of Object.entries(tokens)) document.documentElement.style.setProperty(key, value)
document.documentElement.style.background = tokens['--dsw-alias-bg-base']
document.body.style.cssText = 'margin:0;background:#f7f6f3;color:#1d1d1f;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;'

const style = document.createElement('style')
style.textContent = interactionCss + `
  body { padding: 28px; }
  #layer-root h1 { font-size: 22px; margin: 0 0 6px; }
  #layer-root p { color: #6b6b70; margin: 0 0 22px; font-size: 13px; }
  #layer-root .row { display:flex; flex-wrap:wrap; gap:8px; margin: 0 0 14px; }
  #layer-root .demo-button { height:36px; padding:0 14px; border:1px solid rgba(0,0,0,.14); border-radius:10px; background:#fff; cursor:pointer; }
  #layer-root .demo-danger { color:#c54a43; }
  .mc-ui-test-dialog { padding: 22px 24px; }
  .mc-ui-test-dialog h2 { margin: 0 0 12px; font-size: 18px; }
  .mc-ui-test-dialog p { margin: 0 0 14px; color: #6b6b70; font-size: 12px; }
  .mc-ui-test-dialog input { width: 280px; height: 34px; padding: 0 9px; border: 1px solid rgba(0,0,0,.14); border-radius: 8px; margin-right: 8px; }
  .mc-ui-popover .pop-body { display: flex; align-items:center; gap: 8px; }
  .mc-ui-sortable { width: 320px; }
  .mc-ui-sortable-row .row-text { font-size: 12px; }
  #ctx-area { display:flex; width: 220px; height: 64px; align-items:center; justify-content:center; border:1px dashed rgba(0,0,0,.2); border-radius: 12px; font-size: 12px; color:#6b6b70; }
`
document.head.append(style)

function Fixture() {
  const inputRef = React.useRef(null)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [nestedOpen, setNestedOpen] = React.useState(false)
  const [rootConfirmOpen, setRootConfirmOpen] = React.useState(false)
  const [popoverOpen, setPopoverOpen] = React.useState(false)
  const [rootConfirmResult, setRootConfirmResult] = React.useState('')
  const [nestedResult, setNestedResult] = React.useState('')
  const [toastResult, setToastResult] = React.useState('')
  const [searchOpen, setSearchOpen] = React.useState(false)
  const [searchQuery, setSearchQuery] = React.useState('')
  const [searchResult, setSearchResult] = React.useState('')
  const [items, setItems] = React.useState([
    { id: 'a', label: '卡片 A' }, { id: 'b', label: '卡片 B' }, { id: 'c', label: '卡片 C' }
  ])
  const legacyMenu = useContextMenu()

  React.useEffect(() => { window.__layerPreviewReady = true }, [])

  const notifyWithAction = () => {
    notify.success('已保存到会摘', {
      action: { label: '撤销', onClick: () => setToastResult('已撤销') }
    })
  }

  const menuItems = [
    { id: 'open', type: 'item', label: '打开弹窗', icon: null, onSelect: () => setDialogOpen(true) },
    { id: 'notify', type: 'item', label: '发一条通知', onSelect: notifyWithAction },
    {
      id: 'more',
      type: 'submenu',
      label: '更多操作',
      items: [
        { id: 'sub-open-search', type: 'item', label: '从子菜单打开搜索', onSelect: () => setSearchOpen(true) },
        { id: 'sub-notify', type: 'item', label: '从子菜单发通知', onSelect: notifyWithAction }
      ]
    },
    { id: 'sep', type: 'separator' },
    { id: 'danger', type: 'item', label: '删除（演示）', danger: true, onSelect: () => setRootConfirmOpen(true) }
  ]
  const contextItems = [
    { id: 'ctx-dialog', type: 'item', label: '从右键打开弹窗', onSelect: () => setDialogOpen(true) },
    { id: 'ctx-notify', type: 'item', label: '从右键发通知', onSelect: notifyWithAction }
  ]
  const searchItems = [
    { id: 's1', label: '发布会回放' },
    { id: 's2', label: '产品周会' },
    { id: 's3', label: '物模型白皮书' }
  ]
  const searchGroups = [{
    id: 'records',
    label: '记录',
    items: searchItems.filter((item) => !searchQuery.trim() || item.label.includes(searchQuery.trim()))
  }]

  return (
    <div id="layer-root" className="mc-ui-layer">
      <h1>交互层验收夹具</h1>
      <p>真实组件 / 真实焦点 / 真实键盘。仅用于 Phase 1 的自动检查。</p>
      <div className="row">
        <button type="button" id="open-dialog" className="demo-button" onClick={() => setDialogOpen(true)}>打开弹窗</button>
        <button type="button" id="open-root-confirm" className="demo-button demo-danger" onClick={() => setRootConfirmOpen(true)}>根级确认</button>
        <button type="button" id="notify" className="demo-button" onClick={notifyWithAction}>发通知</button>
        <button type="button" id="open-search" className="demo-button" onClick={() => setSearchOpen(true)}>打开搜索</button>
        <Menu label="图层菜单" trigger={<button type="button" id="open-menu" className="demo-button">打开菜单</button>} items={menuItems} />
        <Popover
          open={popoverOpen}
          onOpenChange={setPopoverOpen}
          placement="bottom-end"
          label="测试浮层"
          renderTrigger={(props) => <button type="button" id="open-popover" className="demo-button" {...props}>打开浮层</button>}
        >
          <div className="pop-body">
            <input type="checkbox" id="popover-check" aria-label="只看已整理" />
            <label htmlFor="popover-check">只看已整理</label>
            <button type="button" id="popover-close" className="demo-button" onClick={() => setPopoverOpen(false)}>完成</button>
          </div>
        </Popover>
        <TooltipProvider>
          <Tooltip content="这是统一提示"><button type="button" id="tooltip-trigger" className="demo-button">?</button></Tooltip>
        </TooltipProvider>
      </div>
      <div className="row">
        <ContextMenuArea items={contextItems}>
          <div id="ctx-area" tabIndex={0}>右键这个区域</div>
        </ContextMenuArea>
        <div id="legacy-ctx-area" tabIndex={0}
          onContextMenu={(event) => legacyMenu.open(event, [
            { label: '旧式菜单项', hint: '从坐标打开', onSelect: () => setToastResult('旧式菜单已选') },
            { label: '旧式菜单打开弹窗', hint: '焦点交给新弹窗', onSelect: () => setDialogOpen(true) },
            { separator: true },
            { label: '危险项（演示）', danger: true, onSelect: () => setToastResult('已选危险项') }
          ])}
          style={{ display: 'flex', width: 220, height: 64, alignItems: 'center', justifyContent: 'center', border: '1px dashed rgba(0,0,0,.2)', borderRadius: 12, fontSize: 12, color: '#6b6b70' }}
        >
          右键（坐标菜单）
        </div>
      </div>
      <div className="row">
        <SortableStack
          items={items}
          getId={(item) => item.id}
          getLabel={(item) => item.label}
          onReorder={setItems}
          renderItem={(item, { index }) => <span className="row-text">{item.label} · {index + 1}</span>}
        />
      </div>
      <div className="row">
        <span id="root-result">{rootConfirmResult}</span>
        <span id="nested-result">{nestedResult}</span>
        <span id="toast-result">{toastResult}</span>
        <span id="search-result">{searchResult}</span>
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        label="测试弹窗"
        className="mc-ui-test-dialog"
        initialFocus={inputRef}
      >
        <h2>测试弹窗</h2>
        <p>焦点应该进入输入框；嵌套确认再关闭后回到这里；Esc 只关闭最上层。</p>
        <input ref={inputRef} id="dialog-input" placeholder="弹窗内输入" />
        <button type="button" id="dialog-nested" className="demo-button" onClick={() => setNestedOpen(true)}>嵌套确认</button>
        <button type="button" id="dialog-close" className="demo-button" onClick={() => setDialogOpen(false)}>关闭弹窗</button>
      </Dialog>
      <ConfirmDialog
        open={nestedOpen}
        onOpenChange={setNestedOpen}
        title="嵌套确认"
        description="关闭后焦点应回到弹窗里的“嵌套确认”按钮。"
        confirmLabel="确认嵌套"
        cancelLabel="返回"
        onConfirm={() => setNestedResult('已确认嵌套')}
      />
      <ConfirmDialog
        open={rootConfirmOpen}
        onOpenChange={setRootConfirmOpen}
        title="根级确认"
        description="取消应获得初始焦点。"
        confirmLabel="确认删除"
        cancelLabel="取消"
        danger
        onConfirm={() => setRootConfirmResult('已确认删除')}
      />
      <SearchSurface
        open={searchOpen}
        onOpenChange={setSearchOpen}
        label="搜索会摘"
        placeholder="搜索记录、转写与金句"
        query={searchQuery}
        onQueryChange={setSearchQuery}
        groups={searchGroups}
        renderItem={(item) => <span>{item.label}</span>}
        onSelect={(item) => { setSearchResult(item.label); setSearchOpen(false) }}
      />
      <InteractionHost />
      <ContextMenuOverlay menu={legacyMenu.menu} onClose={legacyMenu.close} />
    </div>
  )
}

createRoot(document.getElementById('root')).render(<Fixture />)
