# 交互层重构 · Phase 5 收尾、架构守卫与 DSH 交付

日期：2026-12-28  
基线：`dde5b15`；Phase 0 `c47899f`；Phase 1 `6b5f994`；Phase 2 `a2232e8`；Phase 3 `d340e26`；Phase 4 `b13a8d6`  
Phase 5 提交：本文件所在提交  
版本：`@meetclip/dsh-meetclip@0.9.34`

## 1. 剩余项收口

- **快捷键注册表**：新增 `client-src/interaction/shortcuts.js` 的 `useShortcut`。只有一个 window keydown 分发器，业务以 `order` 排序、返回 `true` 消费事件；组件用 ref 拿到最新状态。
  - Panel ⌘K / ⇧⌘F（order 10）
  - RecordsBrowser Delete/Backspace、⌘C、Enter（order 20）
  - SessionDetail 灯箱/查找/播放器/⌘F/⌘G/⌥⌘I（order 30）
  - CaptureInline Esc（order 40）
  - ScatterCanvas 拖拽中 Esc（order 50，仅 `drag` 存在时启用）
- **NumberFlow 包进交互层**：新增 `interaction/AnimatedNumber.jsx`，业务 `HomePage` 不再直接 import `@number-flow/react`。
- **死代码清理**：删除未引用的 `components/shell/StatusPopover.jsx` 与 `.mc-status-*` 样式。
- **旧测试退役**：`build/interaction-smoke.mjs` 重命名为 `build/interaction-smoke.legacy.mjs`，文件头标注 RETIRED；它依赖的 `react-test-renderer` + 假 DOM 无法承载 Radix/Dialog。当前由真实 Chrome 的层/Phase 2–5 五套测试覆盖。
- **左侧栏入口**：`client-src/index.jsx` 注册 `sidebar.panellist` id `meetclip`（order 20，组件 `MeetClipIcon`）与 `main` key `meetclip`；架构守卫测试锁定这两处注册。

## 2. 架构守卫

新增 `tests/interaction-architecture.test.mjs`（5 项）：

1. `client-src` 除 `interaction/` 外不得直接 `addEventListener('keydown'|'keyup'|'keypress')`。
2. 业务代码不得直接 import `@radix-ui/*`、`@floating-ui/*`、`@dnd-kit/*`、`@number-flow/react`、`sonner`、`cmdk`。
3. 只有 `interaction/host.jsx` 可以出现 Sonner → 唯一 Toaster 属主。
4. 禁止 `mc-modal-layer`、`mc-context`、`mc-home-plus-menu`、`mc-search-modal`、`mc-lib-menu-head`、`mc-lib-item` 等旧外壳；`role="dialog"` 只允许 `CaptureInline`（专用内嵌面板）与 HomePage 的查询选择器。
5. `index.jsx` 必须同时注册 `sidebar.panellist` 的 `meetclip` 与 `main` 的 `meetclip`。

保留说明：Dialog 内的 `.mc-modal` / `.mc-modal-head` / `.mc-modal-actions` 仍是视觉布局类，由统一 Dialog 承载；它们已不承担焦点、滚动锁、Esc 或自研层职责。`HomePage` 仍有 1 处专用 `paste` 监听（图片/文字粘贴成卡片），不在 keydown 禁止范围内。

## 3. 验证（最终）

| 检查 | 结果 |
| --- | --- |
| `node --test tests/*.test.mjs` | **460 / 460** |
| `node build/build-client.mjs` | 通过 |
| `node build/render-smoke.mjs` | 通过（main / sidebar.panellist / settings.section / shell.overlay / settings chunk） |
| `node build/interaction-layer-smoke.mjs` | **23 / 23** |
| `node build/phase2-integration-smoke.mjs` | **32 / 32** |
| `node build/phase3-integration-smoke.mjs` | **30 / 30** |
| `node build/phase4-integration-smoke.mjs` | **16 / 16** |
| `node build/phase5-integration-smoke.mjs` | **12 / 12** |

Phase 5 浏览器验收（`evidence/phase5-integration-verify.json`）：

- ⌘K 通过注册表打开 SearchSurface，Esc 关闭。
- 记录列表聚焦行：Enter 进入内联重命名；Delete 打开 ConfirmDialog；⌘C 复制并弹唯一 Sonner 通知。
- SessionDetail：⌘F 打开查找条，Esc 关闭。
- HomePage 内联采集：Esc 关闭面板。
- UX 审查回归（B1/B2）：Enter 在关闭按钮/新建采集页签上执行按钮自身动作，不再被提交逻辑劫持；Help 初始焦点落到首个入口；NewCaptureDialog 打开时底层 CaptureInline 保持；Esc 只关上层弹窗，第二次 Esc 才关内联采集。

旧 `interaction-smoke` 已退役，不再作为失败项。

## 4. 最终包体与性能（已由用户放行）

生产构建：`client.js` **1,065,741 B raw / 296,868 B gzip**；`client.settings.js` **215,137 B raw / 59,357 B gzip**。  
Phase 5 最终 benchmark 两轮（`evidence/phase5-performance*.json`）：

| 场景 | 第一轮中位数 | 第二轮中位数 |
| --- | ---: | ---: |
| 初始首页就绪 | 88 ms | 86 ms |
| 搜索打开/关闭 | 45.9 / 29.8 ms | 44.6 / 31.1 ms |
| 帮助打开/关闭 | 43.8 / 30.0 ms | 45.1 / 30.9 ms |
| 切资料库/回首页 | 38.6 / 34.2 ms | 38.7 / 34.3 ms |

用户已明确“性能放行”，本轮不再为包体/关闭耗时做优化；build 与测试门均通过。

## 5. DSH 交付与安装

- 构建：`node build/release.mjs`（重建 client、跑 460 项 Node 测试、npm pack、检查产物、生成摘要）。
- 产物目录：`dist/release/0.9.34/`
  - `dsh-meetclip-0.9.34.tgz`（931,700 B）
  - `SHA256SUMS.txt`
  - `latest.json`
- tgz SHA-256：`1ac9346771a32f73eaed1a6a1f529d87212693244ccdfce08c9f9e9393cb2176`
- 安装：`plugin_manager install_bundle` 安装上述 tgz → `application: applied`、`enabled: true`、`version: 0.9.34`、`bundle: @meetclip/dsh-meetclip`；`warnings: []`。
- 安装后 profile 文件：`node_modules/@meetclip/dsh-meetclip/package.json` 为 `0.9.34`，其 `client.js` 含 `sidebar.panellist`。
- 安装后实时 Slot 检查：`sidebar.panellist` occupants 为 `plugins`(order 0)、`schedules`(order 10)、**`meetclip`(order 20, active)**；`main` occupants 含 **`meetclip` active**。
- 已连接的 DSH 桌面窗口只读目检：左侧栏可见「会摘」入口。

待人工/后续：真实 DSH 页面内的面板业务流未在本轮逐项点击验证（本环境以 Slot 注册、安装 application 状态、只读窗口截图和隔离预览的真实 Chrome 测试为准）。UX 审查的非阻塞建议仍有：通知语义全部走 `notify.info`、部分右键专属操作缺键盘入口、交互层辅助字号 9.5–10.5px 偏小；这些不影响交付，可在后续版本继续收口。

## 6. 交付文件

- 安装包：`/Users/dengluliang/Documents/直播摘录/DSH插件/dsh-meetclip-interaction-v2/dist/release/0.9.34/dsh-meetclip-0.9.34.tgz`
- 校验：同目录 `SHA256SUMS.txt` / `latest.json`
- 文档：`docs/INTERACTION-V2-PHASE0..5` 与 `docs/INTERACTION-V2-PHASE5.md`
- 浏览器证据：`evidence/interaction-layer-verify.json`、`evidence/phase2..5-integration-verify.json` 与对应截图
