# 交互层重构 · Phase 1 交互底座

日期：2026-12-28  
基线：`dde5b15` / Phase 0：`c47899f`  
Phase 1 提交：本文件所在提交

## 1. 交付范围

统一交互层已落在 `client-src/interaction/`，目前是**可被业务组件使用的完整底座**；业务界面尚未迁移（按计划从 Phase 2 开始）。

| 文件 | 职责 |
| --- | --- |
| `runtime.js` | 插件级单例：通知队列、待安装缓冲、`notify` API；`globalThis.__meetclip_interaction_runtime_v1__` 跨 chunk 共享 |
| `host.jsx` | 仅主包加载 Sonner；动态 import 后安装唯一 notifier，并在 `shell.overlay` 注册唯一 Toaster；SSR/smoke 返回隐藏占位 |
| `index.jsx` | `Dialog` / `ConfirmDialog` / `Popover` / `Menu` / `ContextMenuArea` / `Tooltip`；`notify` 与 `MOTION` 的统一出口 |
| `search.jsx` | `SearchSurface`：cmdk 作为键盘/输入壳，放在自己的 `Dialog` 里；结果由调用方提供，服务端搜索逻辑不变 |
| `sortable.jsx` | `SortableStack`：dnd-kit 指针 + 键盘排序、中文读屏播报 |
| `motion.js` | 时长/缓动/弹簧 token |
| `interaction.css` | 只作用于 `.mc-ui-*` / 浮层根的样式与 DSH token 映射，不污染宿主和其他插件 |

`client-src/index.jsx` 现在把交互层样式加入 `installStyles`，并在 `shell.overlay` 槽位注册 `meetclip.interaction`（新 id，不覆盖宿主条目）。`InteractionHost` 在浏览器挂载后懒加载 Sonner；Node/SSR smoke 不会执行浏览器 CSS 注入。

## 2. 关键设计决定

- **一个 Toaster，跨主包与设置 chunk。** 通知的运行时状态放在 globalThis 单例；设置等懒 chunk 只调用 `notify`，不打包 Sonner。主包 `InteractionHost` 加载后安装 notifier，之前的调用进入待发队列并回放。
- **Toaster 宿主在 `shell.overlay`。** 与主面板、设置面板的生命周期解耦，不依赖 `.mc-root` 或某个 slot 的 React 上下文。
- **弹层使用一套 Floating UI 实现**，包括焦点捕获、初始焦点、焦点陷阱、退场后回焦与 `body` 滚动锁。修复了一个嵌套弹层的真实边界：退场动画期间焦点仍在旧弹层里，回焦需要等旧弹层真正卸载后再执行。
- **Radix 菜单只做非模态菜单**（`modal={false}`）；菜单项打开弹层时阻止 Radix 的延迟回焦，避免把焦点从新弹层拉回触发器。菜单退场不依赖动画结束，避免卸载被挂起。
- **原语不使用全局 React Context。** 各 slot/chunk 可直接使用原语；唯一有状态的 Toaster 走 runtime bridge。后续跨 chunk 扩展只允许往这个单例加状态服务，不允许再起第二个 Toaster/焦点栈。
- **React/ReactDOM 不打包。** `build/client-externals.js` 统一外置 `react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`；loader harness 同步支持这些模块。
- **交互层不碰业务状态。** `Dialog` 等只接收受控 props；通知的 action 回调由业务提供，不引入新的全局 store。

## 3. 验收结果

### 浏览器交互夹具

`node build/interaction-layer-smoke.mjs`（真实 Chrome + CDP，真实鼠标/键盘）→ **19 项通过**，无浏览器运行时错误：

- 弹窗初始焦点进入指定输入框，Tab 焦点不逃逸，Esc 关闭并回到打开按钮；
- 嵌套确认只关闭最上层，回焦到下层弹窗内的触发按钮，第二次 Esc 关闭下层并回焦；
- 根级确认的取消按钮获得初始焦点并回焦；
- 菜单动作打开弹窗后焦点落在弹窗内；
- Popover 内容可交互，Esc 关闭并回焦；右键菜单打开与 Esc 关闭；
- `SearchSurface`：输入框聚焦，方向键 + Enter 选中结果；
- 通知从 runtime 到唯一 Sonner host，通知内 action 回调执行；
- `SortableStack` 空格 / 方向键 / 空格完成重排；
- `prefers-reduced-motion` 下弹层动画时长收敛；
- 浏览器控制台无错误。

夹具入口：`build/interaction-layer-preview.html` / `.jsx`；结果：`evidence/interaction-layer-verify.json`。

### 单元与构建

- `node --test tests/*.test.mjs`：**454 / 454 通过**（Phase 0 的 451 项 + 3 项新增）。
- 新增 `tests/interaction-runtime.test.mjs`：通知早于 host 时排队，安装后回放，卸载后重新排队。
- `node build/render-smoke.mjs`：通过；新 slot `shell.overlay` 在 SSR smoke 中输出占位，不执行 Sonner。
- `node build/build-client.mjs`：通过。

### 体积变化（Phase 1 状态，不是最终结果）

- `client.js`：776,861 B raw → **831,324 B raw**；200,380 B gzip → **213,028 B gzip**（+54,463 B raw / +12,648 B gzip）。
- `client.settings.js`：未变化（170,540 B / 42,427 B gzip）。
- 增量来自交互层 CSS、runtime 与内联的懒加载 Sonner 代码。业务界面尚未迁移，旧通知实现也尚未删除；**Phase 2/5 迁移完成后必须删除旧实现并复测性能，不能把这个中间值当成最终包体。**

## 4. 已知边界

- 当前只搭好底座，没有任何业务按钮/弹窗/通知使用新原语；因此 Phase 0 的交互基线（搜索/帮助弹层/视图切换）在 Phase 1 不受影响，但生产构建的主包已因底座增量变大。
- 真实 DSH 页面里的 `shell.overlay` 渲染、Toaster 视觉与宿主主题适配需要在 Phase 2 迁移第一条通知/弹层时一并实机核对；Phase 1 已在 `render-smoke` 的 slot 替身与真实 Chrome 夹具中验证了原语和注册路径。
- 尚未实现的 Phase 2+ 项目：迁移 14 处通知状态、6 个菜单使用方、18 处全局监听、17 处自研 modal、GlobalSearchDialog 与 SearchSurface 接入、卡包排序迁移、旧 CSS 删除、性能复测。
- 交互层 CSS 从已验证的 Demo 原语区复制后改名前缀；包含搜索/弹层/菜单/排序基础样式，尚未清理从未使用的 Demo 选择器（如 `mc-ui-kicker`、`mc-ui-dialog-foot` 等）。这是 Phase 2 迁移前可顺手清理的低风险项。

## 5. 下一步（Phase 2）

1. 迁移通知：14 个文件里的 toast/notice 统一调用 `notify`，保留各自撤销/失败语义；删除自研 toast 和通知 DOM。
2. 迁移菜单：6 个使用方改用 `Menu` / `ContextMenuArea`；把 document 级键盘/指针监听收回交互层或快捷键注册表。
3. 同步更新 `build/loader-harness.mjs` 的预览/测试用法与旧 `interaction-smoke` 基线失败。
4. 每迁移一类就运行全量 Node 测试 + 浏览器 smoke；迁移完成后复跑 Phase 0 的 benchmark，并与基线比较。
