# 交互层重构 · Phase 0 基线审计

日期：2026-12-28  
基线提交：`dde5b15`（tag `baseline-interaction`），从原 `dsh-meetclip` 当前工作树复制，包含未提交的金句开发与 27 项工作区改动；原目录未改。  
运行环境：macOS arm64、Node v24.19.0、Chrome 159.0.8154.113、DSH 0.4.0-rc.1、React（build dev）19.2.0。

## 1. 交互面盘点

| 项目 | 基线数量 | 说明 |
| --- | ---: | --- |
| `.mc-modal-layer` 使用 | **17 处 / 12 个文件** | 自研 modal；无统一焦点栈、回焦与滚动锁策略 |
| 含 toast / notice 状态的文件 | **14 个** | Panel、资料库、详情、首页、设置各段落各自维护 |
| 使用自研 ContextMenu 的文件 | **6 个** | 共用同一组件，但菜单交互仍自研 |
| document/window 级键盘或指针监听 | **18 处** | Escape、点击外部、全局快捷键分散 |
| 主入口 + 按需设置 chunk | 2 个 | settings 通过宿主 `require.async` 按需加载 |

## 2. 构建与宿主约束

- 生产构建当前只把 `react` 标为 external；DSH 共享模块表（`@deepseek-ai/dsh-client-ui-react`，`immediately` row）提供 `react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`。构建必须把这些一并外置，否则会把第二份 ReactDOM 打进插件。
- 包内 chunk 是独立打包的 IIFE，各自注册到 `window.__ModuleLoader__`。主面板、设置 chunk 若各自打包一份 Sonner/context/焦点栈，会得到不同实例。**Phase 0 决策：交互 runtime 做成插件级单例，由主包初始化，设置 chunk 通过带版本号的 `globalThis` bridge 取用同一对象。** 两个同包 chunk 在同一页面/iframe realm；有测试验证两个独立求值的 chunk 共享同一 runtime。
- DSH 的 `shell.overlay` 槽位已核实可用：框架级浮层、位于所有列之上、在滚动容器之外、默认 click-through；以新 id 注册即可，不覆盖宿主条目。Phase 1 会在该槽位注册 `meetclip.interaction`，承载唯一 Toaster 与全局焦点守卫；不创建第二个应用根节点。
- 后端、数据库、采集/转写/AI 管线不在重构范围内。散落画布、播放器/HLS、转写文本选区、笔记编辑器保留专用引擎。

## 3. 基线条目

- `client.js`：**776,861 B raw / 200,380 B gzip**
- `client.settings.js`：**170,540 B raw / 42,427 B gzip**
- 产品数据目录未接入；基准与测试使用隔离后的本地 fixture。
- 依赖只装在 `build/package.json`（devDependencies）；插件运行时不新增 npm 依赖，仍全部打入 client bundle。

## 4. 测试基线

- `node --test tests/*.test.mjs`：**451 / 451 通过**（加入 Phase 0 两个专项测试后 **453 / 453**）。
- `node build/render-smoke.mjs`：通过。
- `node build/interaction-smoke.mjs`：**基线已失败**，错误为 `Marks inspector tab missing`。这是工作树里未提交的金句改造与旧 smoke 的已知不一致，不是本轮引入；最终验收前需要随搜索/详情迁移一起更新或修复。
- 后端测试未纳入本轮（后端不改）；如果验收要求，可在安装后跑既有 `backend/tests/run-all.sh` 作为回归。

## 5. 性能基线

脚本：`build/interaction-benchmark.mjs`。加载真实的 Panel 与真实交互组件（`build/journey-preview.html?scene=home`，fetch 被固定 mock），headless Chrome、1440×1000、DSH 视图宽度、CPU 4× throttle；每次构建当前 `client-src` 生成预览。每个交互场景跑 12 次取后 11 次，`open`/`close` 从 DOM 点击（或 `document` 派发 Esc）算到目标节点出现/消失并再等两帧。

由于按帧取整，原始样本有明显 16.7ms 台阶与运行间噪声；下表记录两轮中位数（括号为各自 p95），用于“明显回退”的门槛，不用于宣称亚毫秒改进。

| 场景 | 第一轮 | 复跑 |
| --- | ---: | ---: |
| 初始首页就绪 | 83 ms (p95 97) | 89 ms (p95 100) |
| 搜索弹层打开 | 34.9 ms (54.4) | 34.7 ms (35.7) |
| 搜索弹层关闭 | 7.8 ms (18.3) | 8.6 ms (23.3) |
| 帮助弹层打开 | 38.7 ms (41.3) | 35.7 ms (39.3) |
| 帮助弹层关闭 | 19.3 ms (21.1) | 7.2 ms (21.1) |
| 切换到资料库 | 37.8 ms (42.2) | 27.7 ms (37.4) |
| 切回首页 | 34 ms (42.0) | 37 ms (49.9) |

原始数据见 `evidence/baseline-performance-run1.json`、`evidence/baseline-performance.json` 与对应日志。基线页错误为 0。

### Phase 0 构建探针

- `tests/interaction-build-external.test.mjs`：用真实 `sonner`、`cmdk`、`@floating-ui/react`、`@dnd-kit/core`、`motion` 入口构建 CJS bundle，断言库自身进入 bundle、`react`/`react-dom` 仍是 external，产物中出现 `require("react-dom")` 与 `require("react-dom/client")`，且 metafile 中不存在 `react`/`react-dom`/`scheduler` 输入。
- `tests/interaction-runtime-bridge.test.mjs`：同一个 runtime 模块以两个独立 URL 模块求值，验证拿到同一对象（模拟主包与设置 chunk）。
- 生产 `build/build-client.mjs` 已改为统一使用 `build/client-externals.js` 的外置清单；改变后重建产物大小不变（当前源码尚未使用 ReactDOM）。

## 6. 进入 Phase 1 前确认

1. runtime 使用 `globalThis` 版本化桥接，而非重复模块/上下文；主包负责初始化，Toaster 宿主通过 `shell.overlay` 单例渲染。
2. 共享 React/ReactDOM 由 DSH 模块表提供；构建与测试必须防止回退成打包副本。
3. 性能判定以同机复测的“初始首页 + 搜索/帮助弹层开关 + 视图切换”为固定基线，并要求最终引入统一层后不超过该基线的统计噪声；出现疑点再以增加场景/重复次数复核。
4. 基线中已有的 `interaction-smoke` 失败先带入后续迁移清单，不把它伪装成新回归。
