# 交互层重构 · Phase 4 排序、NumberFlow 与动效收口

日期：2026-12-28  
基线：`dde5b15`；Phase 0 `c47899f`；Phase 1 `6b5f994`；Phase 2 `a2232e8`；Phase 3 `d340e26`  
Phase 4 提交：本文件所在提交

## 1. 交付结果

- **卡包成员重排改用 `SortableStack`**：指针拖动（手柄）+ 键盘（Space 拾起、方向键移动、Space 放下、Esc 取消）两套路径；拖拽中/保存中禁用；保存失败回滚本地顺序。
- **保留三列卡片视觉**：`SortableStack` 新增 `layout="grid"`，使用 dnd-kit `rectSortingStrategy`；卡包仍是 3 列卡片（≤900px 2 列、≤640px 1 列），成员卡片的预览、右键菜单、移出/删除操作都保留。
- **删除自研指针重排实现**：去掉 ghost clone、drop marker、`pointermove/pointerup/pointercancel/blur` 监听、`body.mc-pack-reordering` 以及 `.mc-pack-drag-ghost` / `.mc-pack-drop-marker` 样式。
- **首页数字用 NumberFlow**：Hero 的「段现场」「小时」「本周新增」三个数字接入 `@number-flow/react`；减弱动态时 `animated={false}`。
- **统一动效 token**：新增 `--mc-dur-fast: 140ms`、`--mc-dur-base: 220ms`、`--mc-ease`，按钮、图标按钮、列表行、首页卡片、顶栏导航统一过渡；按下/悬停只做 120–220ms 的轻反馈。
- **减弱动态**：`useReducedMotion` 提到 `interaction/motion.js` 共用；全局 reduced-motion CSS 折叠 `.mc-root` 与交互层的动画/过渡，并关闭按钮/卡片按压位移；NumberFlow 停止动画。
- **专用引擎未动**：`SessionDetail`、`ScatterCanvas`、播放器/HLS、转写选区、笔记编辑器没有改代码路径。

## 2. 排序实现细节

`client-src/interaction/sortable.jsx`：

- 新增 `layout: 'list' | 'grid'`、`className`、`disabled`、`onDragStart/onDragEnd/onDragCancel`。
- 列表仍用 `verticalListSortingStrategy`，卡包网格用 `rectSortingStrategy`。
- `SortableRow` 支持禁用；拖拽手柄在网格模式下绝对定位在左上角，悬停/聚焦/拖拽时显现（触屏常显）。
- 键盘与读屏播报沿用统一中文 announcements。

`PackOverlay` 的持久化协议不变：`onReorder(next)` 返回 false 或抛错时回滚到拖动前的顺序；保存期间 `savingOrder` 置真并禁用后续拖动；标题保存/移出/删除仍沿用原路径。

## 3. 验证

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| `node --test tests/*.test.mjs` | **455 / 455** | `style.test.mjs` 更新为禁止旧 ghost/marker、检查网格行距 |
| `node build/build-client.mjs` | 通过 | 见第 4 节 |
| `node build/render-smoke.mjs` | 通过 | 4 个 slot + settings chunk |
| `node build/interaction-layer-smoke.mjs` | **23 / 23** | 列表 SortableStack 回归 |
| `node build/phase2-integration-smoke.mjs` | **32 / 32** | 通知/菜单回归 |
| `node build/phase3-integration-smoke.mjs` | **30 / 30** | 弹层/搜索回归；卡包场景改为 4 个可排序成员 |
| `node build/phase4-integration-smoke.mjs` | **16 / 16** | `evidence/phase4-integration-verify.json` |

Phase 4 业务验收覆盖：

- 首页 3 个 `number-flow-react` 的数值（12、7.2、3）与默认动画开启。
- 按钮过渡时长 0.14s/0.12s、首页卡片 0.22s，来自统一 token。
- 卡包 4 个成员均渲染拖拽手柄；指针拖动第一项到最后一项后顺序变化；聚焦手柄按 Space → ArrowDown → Space 后顺序再次变化。
- 键盘重排中按 Esc：只取消待定重排，卡包不关闭、顺序不变。
- DOM 中不再出现 `.mc-pack-drag-ghost` / `.mc-pack-drop-marker`。
- 先模拟 `prefers-reduced-motion: reduce` 再打开首页：按钮/卡片过渡折叠到 <0.01s，NumberFlow 的 `animated` 为 false。
- 无浏览器运行时错误。

图片证据：

- `evidence/phase4-home-numberflow.png`
- `evidence/phase4-pack-sortable.png`

旧 `build/interaction-smoke.mjs` 仍失败（与 Phase 2/3 相同的假 DOM 环境问题，Radix/Dialog 的 ownerDocument），本轮未修复；其覆盖路径由上面的真实 Chrome 测试承接。

## 4. 包体与性能

生产构建：

| 文件 | Phase 0 基线 | Phase 3 | Phase 4 |
| --- | ---: | ---: | ---: |
| `client.js` raw | 776,861 B | 1,002,036 B | **1,066,600 B** |
| `client.js` gzip -9 | 200,380 B | 274,682 B | **295,528 B** |
| `client.settings.js` gzip | 42,427 B | 59,249 B | **59,251 B** |

Phase 4 相比 Phase 3：主包 gzip **+20,846 B（+7.6%）**，来源是 `@number-flow/react` 与卡包引入的 dnd-kit 代码（Phase 1 已安装依赖，但此前未进主包）。相比基线主包 gzip +95,148 B（+47.5%）。

同条件 benchmark（`build/interaction-benchmark.mjs`，两轮）：

| 场景（中位数） | Phase 3 三轮 | Phase 4 两轮 |
| --- | --- | --- |
| 初始首页就绪 | 89、191（离群）、90 ms | 103、96 ms |
| 搜索打开/关闭 | 31.8–33.6 / 27.6–30.5 ms | 32.2–32.0 / 27.7–27.8 ms |
| 帮助打开/关闭 | 30.8–49.1 / 27.4–28.5 ms | 32.0–31.3 / 27.4–28.1 ms |
| 切资料库/回首页 | 38.7–39.1 / 34.2–34.8 ms | 39.7–38.5 / 33.7–34.3 ms |

结论：搜索/帮助/视图切换与 Phase 3 基本持平；首页初始就绪中位数从 Phase 3 正常轮次的 89–90ms 变为 96–103ms，随包体上涨。**性能门槛已由用户明确放行，不再作为本阶段阻塞条件**；数据仅作记录。画布/播放器/转写本轮未改代码路径、未新增监听或定时器，但未单独重跑其帧率/长任务专项。

## 5. 剩余项

- `CaptureInline` 仍是散落画布内的专用内嵌面板（保留自身 Esc 监听与几何计算）。
- 剩余 **5 处 keydown + 1 处 paste**：Panel 搜索快捷键、RecordsBrowser 列表快捷键、SessionDetail 播放器/灯箱/查找、CaptureInline Esc、ScatterCanvas 拖拽键盘、HomePage paste。
- 旧 `interaction-smoke` 未修复。
- Phase 5：加架构守卫测试（禁止业务文件直接写自研 modal、document Esc、第二份 Toaster、直接引原语库），全量回归与最终文档。
