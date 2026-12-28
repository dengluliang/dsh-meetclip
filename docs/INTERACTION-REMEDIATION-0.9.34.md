# MeetClip 0.9.34 交互断点修复报告

基线：`docs/INTERACTION-BREAKPOINTS-0.9.34.md`（78 条：2 P0 / 27 P1 / 49 P2）。本报告逐条记录处理结果；`已修复·实测` 表示本次在隔离 Chrome 夹具/页面中复测，其他“已修复”为代码/静态验证。

## 验证汇总

- 构建：`node build/build-client.mjs` 通过（client.js 1,141,155 字节；主入口+按需 chunk 1,361,935 字节；client.settings.js 220,780 字节）。
- Node 测试：`node --test tests/*.test.mjs`：522/522 通过。
- 渲染冒烟：`node build/render-smoke.mjs` 通过。
- 交互层验收：`node build/interaction-layer-smoke.mjs --no-build`：PASS 23 checks。
- 浏览器审计：focus / close / state / residual / undo / pack-drag / hidden / view-motion / tooltip(12/12) / exit-timing(22/22) 全部通过；见「浏览器证据文件」。
- 性能：见文末「性能与压力」。78 条交互断点全部已处理；E1 以性能缓解交付并保留实测残余说明。

## 逐条结果

### A
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| A1 | 已修复·实测 | Presence 保留条件挂载 Dialog 播退场；Help/搜索/确认框 0/40/120ms 仍在，220ms 卸载 |
| A2 | 已修复·实测 | 菜单/右键/子菜单关闭动画 0.12s，forceMount 关闭阶段，约 140ms 后卸载 |
| A3 | 已修复·实测 | 菜单→Dialog→Esc 回焦原 trigger（夹具中回到「打开菜单」） |
| A4 | 已修复·实测 | 右键菜单 Esc 回焦 anchor |
| A5 | 已修复·实测 | ContextMenu/Shift+F10 在焦点元素中心打开（实测菜单位置 140/188，元素中心 138/192） |
| A6 | 已修复·实测 | Tooltip 关闭退场、pointerout/窗口离开关闭实测 12/12；Popover 0/60/140ms 在、240ms 卸载；共享 Provider 保留 |
| A7 | 已修复·实测 | 内联采集关闭退场：0/40/120ms 在，220ms 卸载 |
| A8 | 已修复·实测 | 卡包撤销条 Presence + 重播 key，撤销/退场实测通过；NoteEditor 0/80ms 在、200ms 卸载 |
| A9 | 已修复·实测 | 菜单+内联采集一次 Esc：menu 0、inline 仍 1 |

### B
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| B1 | 已修复 | 统一 :active（按钮/ role=button/summary 的 brightness + 关键控件的 scale/位移），补齐 transition |
| B2 | 已修复 | 卡片与动作胶囊 :active/hover/focus-visible；hover:none 显示回退 |
| B3 | 已修复 | .mc-home-add 基础 transition，进入/离开都平滑，加 focus-visible/active |
| B4 | 已修复 | 统一层按钮/图标按钮/chip/menu item 按压；toast action hover/active；menuitemcheckbox 焦点环 |
| B5 | 已修复 | 行/标签/分段/截图/金句动作补 transition 与 focus-visible |
| B6 | 已修复 | 纪要勾选框、便利签待办、笔记格式工具补过渡/焦点/aria-pressed |

### C
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| C1 | 已修复·实测 | 筛选禁止整墙重播，FLIP 剩余卡 + useExitRows 幽灵卡；实测筛选「会议5」出现 6 张 inert 幽灵卡并自动卸载，cells 10→4 |
| C2 | 已修复 | 信息流置顶/取消与排序用 FLIP 重排；散落用 translate 过渡 |
| C3 | 已修复 | 首页删除/解散走 View Transition；记录页删除/失败回滚走 useExitRows + removingIds，回滚重播短入场 |
| C4 | 已修复 | 详情缓存 + 行 hover/focus 预取，复开记录不闪骨架；首次无缓存时保留骨架（带退场） |
| C5 | 已修复 | 首屏骨架作为 Presence 覆盖层淡出；详情骨架 Presence 退场；空态/错误/加载占位 fold 进出场 |
| C6 | 已修复 | 记录行 useExitRows 退场 + 入场；多选底栏 grid-template-rows 进出场；筛选/输入切换保留退场幽灵 |
| C7 | 已修复 | 卡包/批次成员 useExitRows；批次浮层 width/max-height 过渡；卡包成员移除保留幽灵行 |
| C8 | 已修复 | 剪贴板建议条 in/out 动画（mc-clip-suggest-in/out）；卡片边框/背景过渡；录制状态插槽 data-visible 过渡 |

### D
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| D1 | 已修复 | 支持 ::details-content + interpolate-size 的浏览器高度/透明度过渡；不支持时退化为原即时行为 |
| D2 | 已修复 | 检查器/查找条/缺段列表 Presence + View Transition；窄屏检查器抽屉用 opacity/transform/visibility 过渡 |
| D3 | 已修复 | 纪要/笔记视图切换走 View Transition，并按视图记忆滚动位置 |
| D4 | 已修复 | 备份分组改 grid 高度/透明度过渡（折叠仍保留状态但 inert）；备份任务/结果/资料空间行加入场 |

### E
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| E1 | 已修复·缓解 | 视口裁剪 + 8 张渐进挂载 + content-visibility + 合成层 + 布局缓存；最终 500 张 4× scatter P95 33.3ms（3 帧>33ms），1× P95 16.8ms（0–1 帧>33ms）；残余见性能节 |
| E2 | 已修复·实测 | 指针拖拽中 Esc 取消排序：顺序 a,b,c 保持不变 |
| E3 | 已修复 | 网格拖动抬起：缩放、半透明、手柄过渡 |
| E4 | 已修复 | 散落拖拽用 WAAPI lift（rotate/scale，scatter-lift 单测）；卡包热区 glow/hint Presence 进出场；is-pack-sealing 样式已补 |
| E5 | 已修复 | 相机弹簧按真实帧间隔积分并 clamp 长停顿 |
| E6 | 已修复 | 便利签定位 2.4s 后清除焦点，后续新增/编辑不再回飞 |

### F
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| F1 | 已修复·实测 | 首页/记录视图懒挂载后隐藏保留；实测切回首页保留信息流、会议筛选、longest 排序 |
| F2 | 已修复 | 设置 Tab 访问即保留草稿并记忆各自滚动位置，切换用 View Transition |
| F3 | 已修复·实测 | 相机 sessionStorage 跨模式保留、返回跳过整墙入场；实测切信息流再回散落 transform 一致、卡片活动动画 0 |
| F4 | 已修复·回归测试 | resetRecords 以 generation 失效旧空间请求，RecordsBrowser 按资料空间 key 重建；新增单元测试通过 |
| F5 | 已修复·实测 | 排序真正参与 feed/scatter 排序，实测 recent→longest 顺序变化（s4 置首） |
| F6 | 已修复 | .mc-home-sort focus-visible 替代 outline:0 |
| F7 | 已修复·实测 | roving-tabs 覆盖首页/详情/设置/筛选/搜索范围；补 aria-controls/tabpanel；记录筛选 tab 指向 .mc-list，列表 role=group/aria-label（hidden smoke） |
| F8 | 已修复 | 搜索命中卡包成员的便利签时打开所属卡包 |
| F9 | 已修复 | tab 选中按实际渲染模式；空库/错误不再假选中散落 |
| F10 | 已修复 | 记录定位平滑滚动（减弱动态降级）；搜索打开时 ⌘K/⌘⇧F 可切换关闭 |

### G
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| G1 | 已修复 | NewCaptureDialog 容器与内联采集 Enter 提交加 isComposing/keyCode=229 保护（未用真实输入法实测） |
| G2 | 已修复 | LaunchForm 有 createdId 后禁用创建按钮，失败后只重试 startSession |
| G3 | 已修复 | 提交时通过 onBusyChange 禁用 ×/取消/Esc/关闭；LinkCardForm 既有 pending 禁用覆盖 |
| G4 | 已修复 | 搜索换词立即清旧 data/loading；空输入复位 loading/error，旧请求不覆盖 |
| G5 | 已修复 | SettingsVideo 乐观更新 + 失败回滚 + 保存中状态，不再点击回弹 |
| G6 | 已修复 | 记录列表失败显示错误+重试占位；详情失败显示整页错误主态，不再显示“没有转写” |
| G7 | 已修复 | 转写选项与有效初始语种比较，空 language_hint 不再首屏显示“从头转录” |
| G8 | 已修复 | 模型探针各自 busy 并禁用按钮；共享 busy 拦截 connect/save，避免并发覆盖 |
| G9 | 已修复 | 错误文字改错误色；新采集四表单、链接、模型/视频/转写/发言人均绑定 aria-invalid+describedby 并在修改后清除；form-accessibility 单测覆盖 |
| G10 | 已修复 | 剪贴板变普通文本/焦点进输入框时清旧建议并允许重新分类；视频删除链接清 startedRef 后重新预读 |
| G11 | 已修复 | 查找关闭/清空复位 finding；⌘G 在查找框聚焦时步进；查找输入 IME 保护 |
| G12 | 已修复 | 搜索 IME 保护；转写选项提交中禁用字段/关闭并显示保存中… |
| G13 | 已修复 | 认人走 busy/disabled；合并 select 保持目标值；window.confirm 替换为统一 ConfirmDialog |
| G14 | 已修复 | 飞书试读 abort+序号丢弃旧结果并清 UI；@ 卡片用 loading toast 并在重复点击时提示 |
| G15 | 已修复 | 散落刷新失败仍保持散落模式，只显示错误条 |
| G16 | 已修复 | 总数扣除 calendar 隐藏项；has_more 提供“加载更多结果”继续分页 |
| G17 | 已修复 | 无法定位结果时 Panel 返回 false，搜索保持打开与查询文本 |

### H
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| H1 | 已修复 | 卡片 Enter/Space 只响应卡片自身 target，内嵌按钮/复制链接复原 |
| H2 | 已修复 | Enter 保留记录行原生选择；重命名改 F2，并移除窗口级 Enter 拦截 |
| H3 | 已修复 | 补齐设置/首页分段与筛选/检查器/视图 tab/截图/批量成员/排序的 focus-visible |
| H4 | 已修复 | 列表改 role=group，行恢复原生 button 并加 aria-pressed/aria-current（避免误用 listbox） |

### I
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| I1 | 已修复 | 移除减弱动态下把 pack hint/back、按钮/卡片 active 位移清成 transform:none 的规则 |
| I2 | 已修复 | MOTION token 用于 sortable；CSS 动效统一 --mc-dur-*/--mc-ease；motion-tokens 单测覆盖 |
| I3 | 已修复 | 移除批量进度、更新进度、截图轴、播放器 scrub 的 width/height/margin 过渡 |
| I4 | 已修复 | 合并重复 mc-pulse/mc-spin，删除 7 处重复 hover:none 与死 mc-mark-actions、旧 reduced 规则 |

### J
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| J1 | 已修复 | VOD video/audio 加 waiting/stalled/error 与重试浮层 |
| J2 | 已修复 | 灯箱 ←→ 在 inside 判断前处理；Esc 只关灯箱，不再同时关查找 |
| J3 | 已修复 | 笔记在途保存期间新输入排队补存，保存成功但文本变化时不清 dirty；flushSave 等待 |
| J4 | 已修复 | scrubber 拖动/松手保留当前指针位置，气泡与滑块不回跳 |
| J5 | 已修复 | 直播暂停提示常驻并用 opacity 过渡 |
| J6 | 已修复 | quoteBusy 时行尾收藏按钮禁用并加禁用样式 |
| J7 | 已修复 | 选区浮条随 selectionchange 跟随、滚动/窗口重算；Presence + data-state 退场；list-motion 单测覆盖 |
| J8 | 已修复·实测 | NoteEditor 未保存修改二次确认；继续编辑保留、放弃修改后 0/80ms 在、200ms 卸载 |
| J9 | 已修复 | 复制失败可反馈；工具栏复制走 toast；格式按钮 aria-pressed/active |
| J10 | 已修复 | 导出 loading toast 与入口禁用、复制全文反馈、发言人行 data-menu 激活态 |

## 性能与压力

- 最终 benchmark（`build/interaction-benchmark.mjs`，4× CPU throttle，同机；`evidence/final-performance.json` 对比 `evidence/baseline-performance.json`）：
  - 首页就绪中位数 89 → 90ms（p95 100 → 99ms，噪声内）。
  - 搜索打开 34.7 → 25.3ms、帮助打开 35.7 → 25.5ms、切记录 27.7 → 35.5ms。
  - 搜索/帮助关闭 8.6/7.2 → 17.8/17.1ms：关闭指标现在包含退场动画首帧（数据落定约 6ms），与 baseline 的立即卸载不可直接比较；记录→首页 37 → 49.5ms。
  - 性能门槛此前已由用户明确放行，关闭耗时与包体不再作为阻塞条件；打开仍快于 baseline，记录/首页切换因保留两视图与活动门控而略慢。
- 最终散落墙压力（`evidence/audit-0.9.34-scatter-stress-final-4x.json` / `-1x.json`）：
  - 4× CPU：500 张仅挂载 143 张，scatter 帧间隔 P95 33.3ms、3 帧 >33ms；60 张 P95 16.7ms、0 帧 >33ms。
  - 1× CPU：500 张 scatter P95 16.8ms、0–1 帧 >33ms（实测波动）；60 张 P95 16.7ms、0 帧 >33ms。
  - E1 残余：500 张在 4× 下 scatter 仍有 3 帧 >33ms（24 张/批时为 6 帧，已降为 8 张/批）；首次加载 over33 从 8 帧降到 2 帧；未做 Worker 或进一步虚拟化。
- 性能证据文件：`evidence/final-performance.json`、`evidence/baseline-performance.json`、`evidence/audit-0.9.34-scatter-stress-final-4x.json`、`evidence/audit-0.9.34-scatter-stress-final-1x.json`。

## 浏览器证据文件

- Node 522 项：`evidence/audit-0.9.34-final-node-tests.log`
- 构建/渲染：`evidence/audit-0.9.34-final-build.log`、`evidence/audit-0.9.34-final-render.log`
- 交互层夹具 23 项：`evidence/interaction-layer-verify.json`、`evidence/audit-0.9.34-final-layer.log`
- 焦点回弹/Esc 层级：`evidence/audit-0.9.34-final-focus.log`
- 关闭时序与退场：`evidence/audit-0.9.34-final-close.log`、`evidence/audit-0.9.34-final-exit-timing.log`
- 视图状态与隐藏门控：`evidence/audit-0.9.34-final-state.log`、`evidence/audit-0.9.34-final-hidden.log`
- Popover/Tooltip/键盘右键/拖拽 Esc/排序/便利签确认：`evidence/audit-0.9.34-final-residual.log`
- 卡包撤销与 NoteEditor 未保存确认：`evidence/audit-0.9.34-final-undo.log`
- 卡包拖拽/排序/未保存：`evidence/audit-0.9.34-final-pack-drag.log`
- 筛选幽灵退场与散落相机保留：`evidence/audit-0.9.34-final-view-motion.log`
- Tooltip 专项 12 项：`evidence/audit-0.9.34-final-tooltip.log`

## 明确残余与未覆盖

- E1：500 张在 4× CPU 下 scatter 仍有 3 帧 >33ms（原 6 帧）；1× 为 0–1 帧。交互功能通过，状态为「已修复·缓解」；性能门槛此前已由用户放行。
- C4：首次打开完全没有缓存的记录仍显示骨架（带退场）；复开或预取过的记录不再闪骨架。
- 中文输入法保护是代码级修复，未在真实 macOS 输入法中复测。
- 真实 DSH WebView 中的焦点管理、屏幕阅读器、触屏和 120Hz 显示器行为未实机复测；已在隔离 Chrome 夹具与真实组件预览中验证。
- 未修改原 `dsh-meetclip/` 仓库、真实数据目录或后端。
