# 交互层重构 · Phase 2 通知、菜单与菜单监听的迁移

日期：2026-12-28  
基线：`dde5b15`；Phase 0：`c47899f`；Phase 1：`6b5f994`  
Phase 2 提交：本文件所在提交

## 1. 交付结果

Phase 2 范围内已完成：

- **自研通知宿主迁移到 `notify`**：只迁移了真正有 toast 宿主/状态的 3 个文件（`Panel.jsx`、`RecordsBrowser.jsx`、`SessionDetail.jsx`）；表单/状态类 `notice` 保持内联语义不变。
- **右键菜单统一**：12 个旧式 `openMenu(event, items)` 调用点全部改用 `interaction/menu.jsx` 的 `ContextMenuOverlay`；`components/ContextMenu.jsx` 已删除。
- **下拉菜单统一**：HomePage “＋”、资料空间切换器、SessionDetail “更多” 改用统一 `Menu`。
- **旧实现与相关监听删除**：旧 `.mc-context` / `.mc-toast` / `.mc-home-plus-menu` / `.mc-lib-menu` 内部样式删除；HomePage 与 LibrarySwitcher 中为自研菜单维护的 document/window 监听删除。
- **真实缺陷修复**：见第 4 节，均补了检查。

不在本轮范围、保持原样：

- 17 处自研 modal、GlobalSearchDialog、筛选/内联采集 Popover、卡包排序（Phase 3）。
- 表单/状态反馈 `mc-notice`（不是 toast）。
- 11 处 screen/dialog 级 `keydown` 与 1 处粘贴监听（归属见第 7 节）。

## 2. 通知

| 位置 | 原实现 | 现实现 |
| --- | --- | --- |
| `components/Panel.jsx` | `notice` state + 4 秒 effect + `.mc-banner` 浮条 | `showNotice` → `notify.info(..., { duration: 4000 })` |
| `components/RecordsBrowser.jsx` | `toast` state + 4 秒 effect + `.mc-toast` | `showToast` → `notify.info(..., { duration: 4000 })` |
| `components/SessionDetail.jsx` | `toast` state + 6 秒 effect + `.mc-toast` + 动作按钮 | `showToast` → `notify.info(..., { duration: 6000, action: { label, onClick: run } })` |

`HomePage onToast` 由 Panel 传入 `showNotice`，因此首页产生的通知也进入同一运行时。

保留的差异语义：

- SessionDetail 的撤销按钮回调原样传给 Sonner action；`SessionDetail` 的持久 `notices`（信息/错误栏，带内联动作）保留，不改成 toast。
- 表单校验、登录要求、设置页内联提示保留为 `mc-notice`/status，不迁移为瞬时 toast。
- 唯一 `InteractionHost` 仍挂在 `shell.overlay`，由 Phase 1 的 runtime 单例分发；设置等懒 chunk 共用同一个 notifier。

旧 toast DOM 和 CSS 已删除；Panel 的持久告警（`mc-banner mc-banner-warn`）仍保留 `.mc-banner` 样式。

## 3. 菜单

新增 `client-src/interaction/menu.jsx`，包含：

- `Menu`：Radix DropdownMenu 的行为 + 统一 `.mc-ui-menu` 样式；支持 `label`、`align`、`defaultOpen`、`description`、`checked`（渲染 `menuitemcheckbox` / `aria-checked`）、`disabled`、`danger`、`hint`、`shortcut`、`submenu`。
- `ContextMenuArea`、`useContextMenu`、`ContextMenuOverlay`：兼容旧式 `{ label, hint, disabled, danger, onSelect, separator, submenu }`，调用方无需改业务逻辑。
- 拆分后业务组件只 import `interaction/menu.jsx`；`interaction/index.jsx` 继续 re-export，供统一交互层夹具和后续迁移使用。

迁移清单：

| 组件 | 菜单 |
| --- | --- |
| `components/home/HomePage.jsx` | 6 个右键菜单 + “＋”采集菜单 |
| `components/RecordsBrowser.jsx` | 记录行右键菜单 |
| `components/SessionDetail.jsx` | 转写/截图右键菜单 + “更多”下拉 |
| `components/SpeakersPanel.jsx` | 发言人右键菜单 |
| `components/MinutesNotesPanel.jsx` | 2 个笔记/纪要右键菜单 |
| `components/shell/LibrarySwitcher.jsx` | 资料空间切换器 |

样式与语义：

- HomePage 菜单保留原来的两行结构（标题 + 说明），宽度 286px；资料空间菜单保留 268px 宽度、当前空间勾选与条数/目录说明。
- 删除旧 `.mc-context`、`.mc-toast`、`.mc-home-plus-menu`、`.mc-lib-menu-head/.mc-lib-item*` 等规则；`.mc-lib-menu` 仅作为新统一菜单的宽度类。
- `SessionDetail` 原来自定义的 `menuOpen` 状态、点击外部/Esc 处理和 `.mc-menu` 标记全部移除，改由 Radix 与 `Menu` 负责。
- 保留 `Escape` 优先关闭最上层浮层的原则：菜单打开时先由菜单消费，不触发下层查找栏/灯箱关闭。

## 4. 过程中发现并修复的缺陷

### 4.1 旧式右键菜单打开后停在视口左上角

Radix ContextMenu 只在它自己的 trigger 收到 `contextmenu` 事件时记录指针坐标；之前 `ContextMenuOverlay` 用受控 `open` 直接打开，坐标未记录，菜单被锚定在左上角，在真实业务页里被顶栏遮住，点击无法命中菜单项。

修复：隐藏 trigger 在 `menu.x/menu.y` 处派发一次 `contextmenu`，由 Radix 记录锚点后自行打开。

回归保护：

- Phase 1 夹具断言 imperative 菜单锚点在指针附近（不是左上角）。
- Phase 2 业务 smoke 的点击辅助会检查 `elementFromPoint` 确实命中目标，被遮挡直接失败。

### 4.2 `interaction.css` 少一个右花括号，后半段样式全部失效

`interaction.css` 遗留了一个未关闭的 `.mc-ui-kicker {`（未使用），导致后续所有 dialog/menu/popover/tooltip 规则被浏览器当成嵌套规则，实际都不生效。删除该死规则后，tooltip 计算样式检查通过（主题色背景、5px 内边距）。

新增 `tests/interaction-css.test.mjs`：扫描 `client-src` 全部 `.css` 的花括号配平（跳过注释和字符串）。

### 4.3 Tooltip 类名前缀重复

`mc-mc-ui-tooltip` / `mc-mc-ui-tooltip-arrow` 修正为 `mc-ui-tooltip` / `mc-ui-tooltip-arrow`；层夹具新增 hover 打开与样式断言。

## 5. 验证

环境：macOS，Node v24.19.0，Chrome 159，headless；业务页使用真实 `Panel`/`SessionDetail`/`RecordsBrowser` 组件与固定 fetch mock，不接触真实资料库。

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| `node --test tests/*.test.mjs` | **455 / 455** | 新增 runtime、build external、CSS 配平检查 |
| `node build/build-client.mjs` | 通过 | 见第 6 节包体 |
| `node build/render-smoke.mjs` | 通过 | 4 个 slot + settings chunk |
| `node build/interaction-layer-smoke.mjs` | **22 / 22** | `evidence/interaction-layer-verify.json` |
| `node build/phase2-integration-smoke.mjs` | **32 / 32** | `evidence/phase2-integration-verify.json` |

Phase 2 业务 smoke 实际覆盖：

- HomePage “＋”菜单：4 个入口与 4 条说明、统一样式、Esc 回焦、点击「视频链接」打开内联采集。
- 资料空间菜单：标题、当前空间 `menuitemcheckbox[aria-checked=true]`、说明、Esc 回焦。
- SessionDetail “更多”：导出/查找/删除、危险项样式、Esc 回焦、点击「查找」后焦点交给查找输入框。
- 首页记录卡片右键菜单（旧式 `openMenu(event, items)`）与记录列表行右键菜单。
- 记录右键「复制标题与链接」→ 唯一 Sonner 通知显示原成功文案。
- 无浏览器运行时错误；渲染页中不存在旧 `.mc-toast` / `.mc-context` / `.mc-home-plus-menu` 类。

截图证据：

- `evidence/phase2-home-menu.png`
- `evidence/phase2-library-menu.png`
- `evidence/phase2-record-context-menu.png`

### 旧 `build/interaction-smoke.mjs`

基线已知失败（`Marks inspector tab missing`，来自工作树里未提交的金句改造）。本轮菜单改为 Radix 后，这个使用 `react-test-renderer` + 手写假 DOM 的旧夹具在更早处失败：

```
interaction smoke FAILED: Error: Cannot access document outside of the DOM
```

原因：Radix 在 effect 中读取 ownerDocument，而该夹具的 `globalThis.window` 没有 `document`；尝试补最小 shim 会把真实 `react-dom/client` 拉进来，在假 DOM 上继续失败。本轮没有把这条旧夹具改成通过，改由两套真实 Chrome 测试覆盖迁移面。Phase 3 迁移 modal/search 时应更新或退役该夹具。

## 6. 性能与包体

### 包体（生产构建）

| 文件 | Phase 0 基线 | Phase 1 | Phase 2 |
| --- | ---: | ---: | ---: |
| `client.js` raw | 776,861 B | 831,324 B | **951,395 B** |
| `client.js` gzip -9 | 200,380 B | 213,028 B | **254,476 B** |
| `client.settings.js` gzip | 42,427 B | 42,427 B | 42,427 B（未变） |

Phase 2 相比基线：主包 gzip **+54,096 B（+27.0%）**。主包增量主要来自：

- 统一菜单引入的 Radix menu / dropdown / context-menu / popper / floating-ui 依赖；
- Sonner 虽在主包里写成动态 `import('sonner')`，但当前 CJS IIFE 构建无法拆成独立网络 chunk，实际仍内联在主包中（约 35.8 KB minified）。

设置 chunk 未受影响。

### 同条件交互 benchmark

脚本：`build/interaction-benchmark.mjs`，1440×1000，CPU 4× throttle，11 个样本取中位数；Phase 2 当前预览已挂 `InteractionHost` 与 interaction CSS（与生产主入口一致）。结果文件：`evidence/phase2-performance.json` 与 `evidence/phase2-performance-rerun.json`。

| 场景 | 基线两轮（中位/p95） | Phase 2 两轮（中位/p95） |
| --- | --- | --- |
| 初始首页就绪 | 89/100、83/97 ms | **101/147、97/100 ms** |
| 搜索打开 | 34.7/35.7、34.9/54.4 ms | 37.5/54.9、34.9/42.6 ms |
| 搜索关闭 | 8.6/23.3、7.8/18.3 ms | 17.8/24.3、8.7/23.7 ms |
| 帮助打开 | 35.7/39.3、38.7/41.3 ms | 38.1/51.5、36.5/50.1 ms |
| 资料库切换 | 27.7/37.4、37.8/42.2 ms | 38.4/103.3、38.9/54.2 ms |
| 切回首页 | 37/49.9、34/42 ms | 35.2/38.2、34.5/36.7 ms |

结论：

- 搜索/帮助/视图切换基本在基线噪声内，没有可宣称的改善，也不能说全面退化。
- **初始首页加载的两轮中位数均高于基线**（97–101 ms vs 83–89 ms），Phase 2 结束时**不满足“性能至少不低于改造前”的最终门槛**。
- 当前仍有 17 处自研 modal、GlobalSearchDialog、筛选 Popover、旧样式和旧 `.mc-menu`/`.mc-context` 之类未完成清理；最终性能判定必须等 Phase 3–5 的迁移与旧实现删除后，按同一脚本复测。不能把本轮中间值当作最终性能结论，也不能声称已达标。

## 7. 剩余全局监听

Phase 2 后还剩：

| 归属 | 监听 | 处置建议 |
| --- | --- | --- |
| `components/Panel.jsx` | `window.keydown`：⌘K / ⇧⌘F 打开全局搜索 | Phase 3 接入 `SearchSurface` 时收进交互层快捷键表 |
| `components/GlobalSearchDialog.jsx` | `window.keydown`：Esc 关闭搜索 | Phase 3 换成 `SearchSurface`/`Dialog` 时删除 |
| `components/HelpDialog.jsx` | `window.keydown`：Esc 关闭帮助 | Phase 3 换 `Dialog` 时删除 |
| `components/NewCaptureDialog.jsx` | `window.keydown`：Esc 关闭新建 | Phase 3 换 `Dialog` 时删除 |
| `components/SettingsDialog.jsx` | `window.keydown`：Esc 关闭设置 | Phase 3 换 `Dialog` 时删除 |
| `components/capture/CaptureInline.jsx` | `window.keydown`：Esc 关闭内联采集 | Phase 3 改为统一 Popover 时删除 |
| `components/home/BatchOverlay.jsx` | `window.keydown`：Esc 关闭批次 | Phase 3 换成 `Dialog` 时删除 |
| `components/home/PackOverlay.jsx` | `window.keydown`：Esc 关闭卡包；窗口 pointercancel/blur 结束拖拽 | 弹层部分随 Phase 3；拖拽专用逻辑保留 |
| `components/RecordsBrowser.jsx` | `window.keydown`：列表焦点下 Delete/⌘C/Enter | 列表屏幕专用快捷键，保留到统一的 scope 快捷键方案 |
| `components/SessionDetail.jsx` | `window.keydown`：灯箱 Esc/←→/⌘C、查找 ⌘F/⌘G、播放空格、⌥⌘I | 播放器/灯箱专用逻辑，保留专用引擎 |
| `components/home/ScatterCanvas.jsx` | `window.keydown`：画布拖拽键盘操作 | 画布专用，保留 |
| `components/home/HomePage.jsx` | `window.paste`：图片/文字粘贴成卡片 | 首页专用粘贴流程，Phase 3 只处理弹层优先级判断 |

当前统计：**11 处 keydown + 1 处 paste**；HomePage 与 LibrarySwitcher 原有的菜单监听已删除。

## 8. 下一步（Phase 3）

1. 17 处自研 modal 迁到 `Dialog`/`ConfirmDialog`，同步删除各自的 `window.keydown` Esc 监听和旧 `.mc-modal-layer` 样式。
2. `GlobalSearchDialog` 接入 `SearchSurface`，Panel 的 ⌘K/⇧⌘F 与列表快捷键纳入统一快捷键方案。
3. 筛选/内联采集改用 `Popover`，补焦点与 Esc 优先级测试。
4. 统一交互层的浏览器验收扩到真实业务 modal；更新或退役旧 `interaction-smoke`。
5. 每个阶段后复跑 Node 测试、两套浏览器 smoke 与 benchmark；最终随旧实现清理复测并达到不低于基线的性能门槛。
