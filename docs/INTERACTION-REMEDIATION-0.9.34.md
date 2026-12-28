# MeetClip 0.9.34 交互断点修复报告

基线：`docs/INTERACTION-BREAKPOINTS-0.9.34.md`（78 条：2 P0 / 27 P1 / 49 P2）。本报告逐条记录处理结果；`已修复·实测` 表示本次在隔离 Chrome 夹具/页面中复测，其他“已修复”为代码/静态验证。

## 验证汇总

- 构建：`node build/build-client.mjs` 通过（主入口+chunk 1,319,970 字节）。
- Node 测试：`node --test tests/*.test.mjs`：461/461 通过（含新增 records-bus 空间切换竞态测试）。
- 渲染冒烟：`node build/render-smoke.mjs` 通过。
- 交互层验收：`node build/interaction-layer-smoke.mjs --no-build`：PASS 23 checks。
- 浏览器审计：焦点回弹、Esc 层级、Dialog/菜单/内联退场、视图状态保持、Popover 退场、Shift+F10 菜单、拖拽 Esc 取消、排序、便利签未保存确认，全部通过。
- 性能：见文末「性能与压力」。

## 逐条结果

### A
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| A1 | 已修复·实测 | Presence 保留条件挂载 Dialog 播退场；Help/搜索/确认框 0/40/120ms 仍在，220ms 卸载 |
| A2 | 已修复·实测 | 菜单/右键/子菜单关闭动画 0.12s，forceMount 关闭阶段，约 140ms 后卸载 |
| A3 | 已修复·实测 | 菜单→Dialog→Esc 回焦原 trigger（夹具中回到「打开菜单」） |
| A4 | 已修复·实测 | 右键菜单 Esc 回焦 anchor |
| A5 | 已修复·实测 | ContextMenu/Shift+F10 在焦点元素中心打开（实测菜单位置 140/188，元素中心 138/192） |
| A6 | 部分 | Popover 退场实测（0/60/140ms 在，240ms 卸载）；Tooltip 补 closed 动画与共享 Provider；无头环境未复现 hover 离开关闭 |
| A7 | 已修复·实测 | 内联采集关闭退场：0/40/120ms 在，220ms 卸载 |
| A8 | 部分 | NoteEditor 进/退场实测；卡包撤销条加 Presence 与重播 key（未单独浏览器实测） |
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
| C1 | 部分 | 禁止筛选整墙重播（仅首屏入场）；FLIP 剩余卡片滑动、新卡淡入；被移除卡片仍无退出动画 |
| C2 | 已修复 | 信息流置顶/取消与排序用 FLIP 重排；散落用 translate 过渡 |
| C3 | 部分 | HomePage 删除记录/便利签/图片/文档/卡包走 View Transition；RecordsBrowser 内删除与失败回滚仍瞬时 |
| C4 | 部分 | SessionDetail 详情缓存 + 行 hover/focus 预取，复开记录不闪骨架；首次打开仍有骨架 |
| C5 | 部分 | 空态/错误/加载占位入场动画、feed 淡入；骨架退出没有交叉过渡 |
| C6 | 部分 | 记录行入场动画 + 平滑滚动；筛选输入无逐条退场，多选底栏仍瞬时 |
| C7 | 部分 | 批量浮层宽度/最大高度过渡；卡包成员行入场；成员移除仍无退出 |
| C8 | 部分 | 卡片边框/背景过渡、剪贴板建议条入场；状态结束与建议条退出仍瞬时 |

### D
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| D1 | 已修复 | 支持 ::details-content + interpolate-size 的浏览器高度/透明度过渡；不支持时退化为原即时行为 |
| D2 | 部分 | 检查器/查找条/缺段列表切换走 View Transition；窄屏抽屉等局部未逐一加动画 |
| D3 | 已修复 | 纪要/笔记视图切换走 View Transition，并按视图记忆滚动位置 |
| D4 | 已修复 | 备份分组改 grid 高度/透明度过渡（折叠仍保留状态但 inert）；备份任务/结果/资料空间行加入场 |

### E
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| E1 | 部分 | 散落卡改独立 translate（合成层）+ 去掉全卡 will-change + content-visibility + 视口裁剪 + 24 张渐进挂载 + 布局缓存；500 张冷启动布局仍约 233ms@1x 单帧（Node 计时），返回散落已稳定 16.8ms 帧 |
| E2 | 已修复·实测 | 指针拖拽中 Esc 取消排序：顺序 a,b,c 保持不变 |
| E3 | 已修复 | 网格拖动抬起：缩放、半透明、手柄过渡 |
| E4 | 部分 | 热区 glow/hint 加进出场、补 is-pack-sealing 样式；拖拽起手 lift 动画未加 |
| E5 | 已修复 | 相机弹簧按真实帧间隔积分并 clamp 长停顿 |
| E6 | 已修复 | 便利签定位 2.4s 后清除焦点，后续新增/编辑不再回飞 |

### F
| ID | 状态 | 处理与证据 |
| --- | --- | --- |
| F1 | 已修复·实测 | 首页/记录视图懒挂载后隐藏保留；实测切回首页保留信息流、会议筛选、longest 排序 |
| F2 | 已修复 | 设置 Tab 访问即保留草稿并记忆各自滚动位置，切换用 View Transition |
| F3 | 部分 | 模式切换交叉淡化，散落返回跳过入场重播；ScatterCanvas 仍重挂并重置相机 |
| F4 | 已修复·回归测试 | resetRecords 以 generation 失效旧空间请求，RecordsBrowser 按资料空间 key 重建；新增单元测试通过 |
| F5 | 已修复·实测 | 排序真正参与 feed/scatter 排序，实测 recent→longest 顺序变化（s4 置首） |
| F6 | 已修复 | .mc-home-sort focus-visible 替代 outline:0 |
| F7 | 部分 | 新增全局 roving-tabs：←→/Home/End + roving tabindex 覆盖设置/首页/详情/筛选/搜索范围；搜索 chip 加 aria-pressed；未补 aria-controls/tabpanel |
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
| G9 | 部分 | 错误文字改错误色；新采集/链接卡片 aria-invalid+describedby；模型自定义输入清除错误；未覆盖所有表单 |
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
| I2 | 部分 | MOTION token 用于 sortable，CSS 侧已用 --mc-dur-*/--mc-ease；仍存在未收拢的硬编码时长 |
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
| J7 | 部分 | 选区工具条随 selectionchange 跟随、随滚动/窗口重算并加入场动画；退出仍瞬时 |
| J8 | 已修复·实测 | NoteEditor 未保存修改二次确认；继续编辑保留、放弃修改后 0/80ms 在、200ms 卸载 |
| J9 | 已修复 | 复制失败可反馈；工具栏复制走 toast；格式按钮 aria-pressed/active |
| J10 | 已修复 | 导出 loading toast 与入口禁用、复制全文反馈、发言人行 data-menu 激活态 |

## 性能与压力

- 性能基准（`build/interaction-benchmark.mjs`，4× CPU throttle，与 baseline 同机）：
  - 首页就绪中位数 89ms → 75ms（p95 100 → 88）。
  - 首页↔记录切换：记录 27.7 → 23.3ms，首页 37 → 33.3ms。
  - 搜索/帮助打开中位数保持同量级（搜索 34.7 → 35ms，帮助 35.7 → 17.6ms）；打开 p95 有波动（搜索 42.9ms、帮助 55.1ms）。
  - 关闭指标改为测「进入退场（data-state=closed）」而非旧代码的「立即卸载」，因此与 baseline 的 7–9ms 不可直接比较（新 25–26ms 是动画启动延迟）。
- 散落墙压力（隔离夹具注入 60/500 条，4× CPU throttle；脚本测量 rAF 间隔）：
  - 500 张：渲染裁剪后挂载 175 张；ready 1493ms → 约 1035ms（不含测试脚本的 500ms 等待）；返回散落重挂帧间隔 max 16.8ms。
  - 1× CPU：500 张 ready 约 287ms（含首屏布局求解约 233ms 单帧）；60 张 ready 约 139ms；返回散落 max 16.8ms。
  - 已知残留：500 张首次冷启动的布局求解仍约 233ms@1x 单帧（`buildLayout` O(n²) 分离求解；本次未做空间哈希/Worker），仅做了视口裁剪、渐进挂载、布局缓存、合成层与 content-visibility 优化。
- 性能证据文件：`evidence/phase2-final-performance.json`、`evidence/audit-0.9.34-scatter-stress-1x.json`、`evidence/audit-0.9.34-scatter-stress-4x.json`。

## 浏览器证据文件

- 焦点回弹/菜单→弹窗/Esc 层级：`evidence/audit-0.9.34-focus-layering-phase2.json`
- 关闭时序（Help/搜索/确认/菜单/内联/常驻对照）：`evidence/audit-0.9.34-close-timing-phase2.json`
- 视图状态保持：`evidence/audit-0.9.34-view-state-phase2.log`
- Popover 退场/Shift+F10/拖拽 Esc/排序/便利签确认：`evidence/audit-0.9.34-overlay-drag-form-phase2.json`
- 交互层夹具：`evidence/interaction-layer-verify.json`

## 明确残余与未覆盖

- 上表标为「部分」的动画/语义项为未完全达到审计理想的项，主要集中在移除类动画（卡片/列表项/建议条）、F7 的 aria-controls/tabpanel、G9 的全表单 aria-invalid、I2 的时长收拢、E1 的冷启动布局求解、E4 的拖拽起手 lift。
- 中文输入法保护是代码级修复，未在真实 macOS 输入法中复测。
- 真实 DSH WebView 中的焦点管理、屏幕阅读器、触屏和 120Hz 显示器行为未实机复测。
- 未修改原 `dsh-meetclip/` 仓库、真实数据目录或后端。
