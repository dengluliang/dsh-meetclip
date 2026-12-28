# 交互层重构 · Phase 3 弹窗、搜索与焦点迁移

日期：2026-12-28  
基线：`dde5b15`；Phase 0：`c47899f`；Phase 1：`6b5f994`；Phase 2：`a2232e8`  
Phase 3 提交：本文件所在提交

## 1. 结果

- **16 处真实自研 modal 宿主全部迁移**到统一 `Dialog` / `ConfirmDialog`（基线统计的 17 是 grep 行数，其中 HomePage 的 `pasteBusy` 查询串也被计入；实际 DOM 宿主为 16 处 / 12 文件）。
- **GlobalSearchDialog 迁移到 `SearchSurface`**：cmdk 负责输入与键盘选择，Dialog 负责焦点/Esc，服务端搜索/防抖/范围/摘要不变。
- **旧 modal/search 外壳删除**：源码中已无 `.mc-modal-layer`、`.mc-search-modal` / `.mc-search-*`，并删除对应 CSS；`.mc-modal` 只作为新 Dialog 内部的视觉布局类保留。
- **剩余监听大幅收口**：keydown 从 Phase 2 的 11 处降到 **5 处**；HomePage paste 仍保留 1 处。
- **真实缺陷修复与回归检查**：见第 4 节。

未迁移（有意保留）：

- `CaptureInline` 是贴在首页采集框下方、位于散落画布 transform 内的内嵌编辑面板（非 modal 宿主，原 17 处 grep 未计入）。它仍保留自己的 Esc 监听和高度换算；不强行改成 Portal Dialog 以免破坏散落画布的几何。
- 旧 `.mc-modal` / `.mc-modal-head` / `.mc-modal-actions` 等视觉类仍被 Dialog 内容复用；它们现在只是样式，不再承担焦点、滚动锁或 Esc 逻辑。最终样式折叠留到后续清理阶段。
- 旧 `build/interaction-smoke.mjs` 仍失败（原因见第 5 节）。

## 2. 弹窗迁移清单

| 组件 | 原实现 | 现实现 |
| --- | --- | --- |
| `HelpDialog` | `.mc-modal-layer` + Ghost 风格 + window Esc | `Dialog`，标题/Esc/回焦/外部点击统一 |
| `SettingsDialog` | 自研层 + window Esc | `Dialog`；Panel 加载时支持 `embedded`，Deferred 前后共用同一个 Dialog |
| `Panel` 切换资料空间确认 | `.mc-modal-layer` | `Dialog`，保留 busy 禁用与“正在收尾并切换…”文案 |
| `Panel` 资料空间管理 | `.mc-modal-layer` | `Dialog`，保留宽 620 与内部滚动 |
| `Panel` 设置加载占位 | 第二个 `.mc-modal-layer` | 与 SettingsDialog 共用外层 `Dialog`，不再换壳 |
| `RecordsBrowser` 删除确认 | 自研 modal | `ConfirmDialog`，danger 样式 |
| `SessionDetail` 导出 | 自研 modal | `Dialog`（`.mc-modal` 内容壳），保留所有导出按钮 |
| `SessionDetail` 灯箱 | 自研层 + 点击外部关闭 | `Dialog` + `.mc-lightbox`，保留 ←/→、⌘C、跳转与下载 |
| `SessionDetail` 确认 | 自研 modal | `ConfirmDialog`，保留 danger 映射 |
| `HomePage` 删除确认 | 自研 modal | `ConfirmDialog`，删除类确认补 `danger` |
| `NewCaptureDialog` | 自研层 + window Esc/Enter | `Dialog`；Enter 提交改为 Dialog 内容区 `onKeyDown` |
| `RetranscribeDialog` | 自研层 | `Dialog`，关闭不改已有保存逻辑 |
| `ScreenCaptureDialog` | 自研层 | `Dialog`；Esc/关闭走 `cancel()`，保留屏幕录制清理 |
| `PackOverlay` | 自研层 + window Esc（输入/菜单/排序分支） | `Dialog` + `onOpenChange` 分支；拖拽幽灵改挂 `document.body`，drop marker 与 ghost 的 z-index 抬高到 1100 |
| `BatchOverlay` | 自研层 + window Esc（追加表单分支） | `Dialog`；第一次 Esc 先退出追加表单，第二次关闭整张批次 |
| `GlobalSearchDialog` | 自研层 + window Esc/↑↓/Enter | `SearchSurface`（Dialog + cmdk），保留服务端 total/范围计数/高亮 |

## 3. Dialog / SearchSurface 的通用增强

`client-src/interaction/dialog.jsx` 从 `index.jsx` 拆出，业务只引 Dialog，避免把 Tooltip 整套拖进主包（虽然 `@floating-ui/react` 仍随 Dialog 进入主包和设置 chunk）。

`Dialog` 新增/修正：

- `dismissOnEscape`：特殊浮层可关闭默认 Esc 行为；本阶段 Pack/Batch 仍使用默认并由 `onOpenChange` 执行业务分支。
- `contentProps`：透传 `onKeyDown` / `data-*`，让 NewCapture 的 Enter 提交与 Pack 的 `data-pack-id` 不再依赖全局监听。
- 条件挂载 `open=true` 时也会捕获触发元素；卸载时若尚无新焦点则回焦，解决业务弹窗“关闭即卸载”无法走开→关状态变化的问题。

`SearchSurface` 新增 `statusText`，GlobalSearchDialog 得以继续显示后端 `total`，而不是只显示当前 50 条。

`ConfirmDialog` 的样式是 Phase 1 漏掉的：本轮补齐 `.mc-ui-dialog--confirm`、`.mc-ui-confirm-*`、`.mc-ui-dialog-actions` 的完整样式，并加计算样式断言。

## 4. 发现并修复的缺陷

1. **ConfirmDialog 缺样式**：图标/标题/正文/按钮没有任何 CSS，实际渲染贴边且图标被裁。补齐样式并加层夹具检查（padding 22px、36px 图标、圆角）。
2. **Settings 经 Deferred 加载时出现两个 Dialog**：加载骨架 Dialog 被卸载、SettingsDialog 再挂一个新 Dialog，开/关焦点链路不一致。改为 Panel 只挂一个 Dialog，SettingsDialog `embedded` 只渲染内容；已验证加载后 Dialog 数为 1 且 Esc 回焦到设置按钮。
3. **拆分 dialog.jsx 后 Popover 缺 `FloatingFocusManager` import**：层夹具的 Popover 用例立刻报错，已补回；说明拆分时不能只靠生产构建成功。
4. **Pack 拖拽幽灵/drop marker 被新 Dialog 遮住**：新层 z-index 1000 高于旧 `mc-z-modal`，ghost 改挂 body 并把两者抬到 1100。
5. **粘贴/剪贴板提示判断旧 `.mc-modal-layer`**：HomePage 与 `useClipboardLink` 改查 `.mc-ui-dialog`，否则新弹窗打开时仍会触发首页粘贴。

## 5. 验证

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| `node --test tests/*.test.mjs` | **455 / 455** | 含 CSS 花括号配平 |
| `node build/build-client.mjs` | 通过 | 见第 6 节 |
| `node build/render-smoke.mjs` | 通过 | 4 个 slot + settings chunk |
| `node build/interaction-layer-smoke.mjs` | **23 / 23** | 新增 ConfirmDialog 样式断言 |
| `node build/phase2-integration-smoke.mjs` | **32 / 32** | 回归通知/菜单 |
| `node build/phase3-integration-smoke.mjs` | **30 / 30** | `evidence/phase3-integration-verify.json` |

Phase 3 业务 smoke 实际覆盖：

- Help：打开内容、无旧 modal layer、Esc 关闭并回焦顶栏帮助按钮；点击 Help 中的「发布会直播」→ 打开 4-tab NewCaptureDialog 且焦点进入，Esc 关闭。
- 设置：真实 Panel 的 Deferred→SettingsDialog 路径（预览注入 `require.async` 替身），加载后仅 1 个 Dialog、占位消失、Esc 回焦「设置」。
- 搜索：真实输入（Input.insertText）→ 服务端结果 2 条、范围 chips、总数文案、Esc 回焦；重新打开后 ArrowDown+Enter 选中结果，关闭搜索并进入资料库视图。
- 记录列表右键「删除…」→ ConfirmDialog、danger 按钮、Esc 取消。
- SessionDetail：更多菜单 → 导出 Dialog 渲染 Markdown；Esc 关闭；「转写选项」打开 Dialog 并 Esc 关闭。
- PackOverlay：空卡包内容、宽布局（≥900px）、Esc 关闭并回焦。
- BatchOverlay：宽布局、点击「批量加入新链接」后第一次 Esc 只退追加表单、第二次 Esc 关闭并回焦。
- 全程无浏览器运行时错误；页面无 `.mc-modal-layer` / `.mc-search-modal`。

截图证据（1440×1000）：

- `evidence/phase3-help-dialog.png`
- `evidence/phase3-new-capture-dialog.png`
- `evidence/phase3-settings-dialog.png`
- `evidence/phase3-search-dialog.png`
- `evidence/phase3-confirm-dialog.png`
- `evidence/phase3-pack-dialog.png`

旧 `build/interaction-smoke.mjs` 仍失败，原因与 Phase 2 相同：它用 `react-test-renderer` + 无 `window.document` 的手工 DOM 假环境，Radix/Dialog 在 effect 中读取 ownerDocument 即报 `Cannot access document outside of the DOM`。本轮没有修这条旧夹具，继续由三套真实 Chrome 测试覆盖。

## 6. 性能与包体

生产构建：

| 文件 | Phase 0 基线 | Phase 2 | Phase 3 |
| --- | ---: | ---: | ---: |
| `client.js` raw | 776,861 B | 951,395 B | **1,002,036 B** |
| `client.js` gzip -9 | 200,380 B | 254,476 B | **274,682 B** |
| `client.settings.js` raw | 170,540 B | 170,540 B | **214,862 B** |
| `client.settings.js` gzip | 42,427 B | 42,427 B | **59,249 B** |

Phase 3 相比 Phase 2：主包 gzip **+20,206 B**（+7.9%），设置 chunk gzip **+16,822 B**（+39.6%）。相比 Phase 0 基线：主包 gzip **+74,302 B（+37.1%）**，设置 chunk gzip **+16,822 B（+39.6%）**。来源是 Dialog 把 `@floating-ui/react` 等焦点/定位栈带入主包与设置 chunk；删掉的旧 modal/search CSS 只抵消了一小部分。

Benchmark（`build/interaction-benchmark.mjs`；脚本已把等待旧 `.mc-modal-layer` 的选择器更新为 `.mc-ui-dialog`；结果 `evidence/phase3-performance*.json`）：

| 场景（中位数） | 基线两轮 | Phase 3 三轮 |
| --- | --- | --- |
| 初始首页就绪 | 89、83 ms | 89、191、90 ms（191 为明显离群，未复现） |
| 搜索打开 | 34.7、34.9 ms | 31.8、33.6、32.0 ms |
| 搜索关闭 | 8.6、7.8 ms | 28.1、30.5、27.6 ms |
| 帮助打开 | 35.7、38.7 ms | 30.8、49.1、32.3 ms |
| 帮助关闭 | 7.2、19.3 ms | 28.5、28.1、27.4 ms |
| 切到资料库 | 27.7、37.8 ms | 38.7、39.0、39.1 ms |
| 切回首页 | 37、34 ms | 34.3、34.2、34.8 ms |

结论：

- 打开搜索/帮助的中位数 31–34 ms，略优于基线的 35–39 ms；但**关闭中位数稳定在 27–30 ms**，高于基线的 7–19 ms，这是本轮 Dialog 关闭路径的新成本，不能当作噪声忽略。
- 初始首页除一次 191 ms 离群外为 89–90 ms，与基线 83–89 ms 接近；切回首页基本持平。
- **Phase 3 结束时最终性能门槛仍未达到**；包体比 Phase 2 进一步增大。最终必须在后续阶段继续做旧样式/旧实现清理，并评估 Dialog/Sonner/Floating UI 的拆包或按需加载（例如把通知库和弹窗定位栈移出首屏主包）。

## 7. 剩余全局监听

本轮删除：Help/Settings/GlobalSearch/NewCapture/Batch/Pack 的 window keydown（6 处）。

当前剩余 **5 处 keydown + 1 处 paste**：

| 归属 | 监听 | 说明 |
| --- | --- | --- |
| `Panel.jsx` | ⌘K / ⇧⌘F | 应用级搜索快捷键；下阶段接入统一快捷键表 |
| `RecordsBrowser.jsx` | Delete/⌘C/Enter | 列表聚焦专用快捷键 |
| `SessionDetail.jsx` | 灯箱/查找/空格/⌥⌘I/⌘C | 播放器/灯箱专用快捷键 |
| `CaptureInline.jsx` | Escape | 散落画布内的内嵌采集面板；保留专用几何与监听 |
| `ScatterCanvas.jsx` | 拖拽键盘操作 | 画布专用 |
| `HomePage.jsx` | paste | 首页粘贴成卡片流程 |

## 8. 下一步

1. 整理 Dialog 内容样式，收拢仍复用的 `.mc-modal` / `.mc-modal-head` / `.mc-modal-actions` 视觉类；清理死代码（如未被引用的 `StatusPopover`）。
2. 评估交互栈性能：Dialog 的 `@floating-ui/react` 与主包的 Sonner/菜单依赖是否需要进一步按需拆包；用 benchmark 复测搜索/帮助**关闭**耗时（当前 27–30 ms）能否回到基线水平。
3. 更新或退役 `interaction-smoke`（至少让它使用真实 DOM 或改为浏览器测试）。
4. 收口剩余 5 处按键监听与 CaptureInline 的取舍；最后在真实 DSH 宿主里验证 shell.overlay 的 Toaster 与各弹层主题。
