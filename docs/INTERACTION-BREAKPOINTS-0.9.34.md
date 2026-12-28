# MeetClip 0.9.34 交互断点审计

日期：2026-12-28  
对象：已安装的 `@meetclip/dsh-meetclip@0.9.34`  
源码根：`/Users/dengluliang/Documents/直播摘录/DSH插件/dsh-meetclip-interaction-v2/client-src/`（下表路径均相对于此）

## 方法与范围

- 只读静态审计：6 个 subagent 并行覆盖浮层、按压反馈、内容动效、导航/搜索/拖拽、专用交互、全局动效系统；共检查 51 个组件、6 个 CSS 文件、交互层 10 个模块。
- 真实 Chrome 实测（隔离预览，未操作真实 DSH 数据）：
  - [关闭时序证据](../evidence/audit-0.9.34-close-timing.json)
  - [焦点与 Esc 层级证据](../evidence/audit-0.9.34-focus-layering.json)
- 未修改插件源码；本报告仅记录审计结论。

## 交互断点类别

| 类别 | 覆盖范围 | 典型断点 |
| --- | --- | --- |
| A 浮层与层级 | Dialog、Confirm、Menu、ContextMenu、Popover、Tooltip、内联浮层 | 有进场无退场、关闭即卸载、焦点丢失、Esc 层级错误 |
| B 按压/悬停/焦点反馈 | 按钮、卡片、图标按钮、菜单项、标签、勾选框 | 无 `:active`、hover 与按下同态、hover-out 瞬回、无焦点环 |
| C 卡片/列表出现与消失 | 摘录墙、记录列表、卡包/批次、空态/骨架/错误 | 只入场无退场、整墙重播、重排瞬移、骨架闪现 |
| D 展开/收起与布局 | details、检查器、查找条、纪要/笔记视图、备份分组 | 条件增删无高度/透明度过渡、grid 瞬跳 |
| E 拖拽/排序/画布 | 卡包排序、散落画布、拖拽取消、相机 | 无抬起反馈、Esc 不取消、left/top 性能风险、固定 dt |
| F 导航/视图/Tab | 首页⇄记录、设置 Tab、信息流⇄散落、搜索定位 | 卸载丢状态、死控件、无键盘 Tab 导航、无滚动连续性 |
| G 搜索/输入/表单/异步 | 搜索、查找、采集表单、设置保存、错误态 | 旧结果残留、IME Enter 误提交、取消不中止、错误与空态并存 |
| H 键盘/焦点/可达性 | 卡片内动作、记录行、ARIA、焦点样式 | Enter 被卡片/全局快捷键劫持、按钮语义被覆盖、焦点不可见 |
| I 减弱动态/动效系统 | `prefers-reduced-motion`、MOTION token、CSS 动画 | 减弱动态误伤布局/按压反馈、token 无消费者、重复关键帧 |
| J 专用交互 | 播放器、灯箱、转写选句、金句、笔记、导出、发言人 | 媒体无等待/错误反馈、灯箱方向键失效、自动保存竞态 |

## 严重度

- **P0**：核心高频路径系统性断裂，建议优先修。
- **P1**：高频或明显可感知，或导致状态丢失/误操作/可达性阻断。
- **P2**：局部一致性、低风险或需特定条件触发的瑕疵。

## 汇总

| 类别 | 条数 | P0 | P1 | P2 |
| --- | ---: | ---: | ---: | ---: |
| A 浮层与层级 | 9 | 1 | 4 | 4 |
| B 按压/悬停/焦点反馈 | 6 | 0 | 1 | 5 |
| C 卡片/列表出现与消失 | 8 | 0 | 4 | 4 |
| D 展开/收起与布局 | 4 | 0 | 0 | 4 |
| E 拖拽/排序/画布 | 6 | 0 | 2 | 4 |
| F 导航/视图/Tab | 10 | 1 | 5 | 4 |
| G 搜索/输入/表单/异步 | 17 | 0 | 7 | 10 |
| H 键盘/焦点/可达性 | 4 | 0 | 1 | 3 |
| I 减弱动态/动效系统 | 4 | 0 | 0 | 4 |
| J 专用交互 | 10 | 0 | 3 | 7 |
| **合计** | **78** | **2** | **27** | **49** |

## 实测结论（摘要）

1. **业务 Dialog 退场不可达**：Help、全局搜索、记录删除确认框关闭后 0ms，DOM 计数即从 1 变 0；交互层常驻对照 Dialog 在 120ms 仍为 1，220ms 才卸载。CSS `mcuiDialogOut`/`mcuiOverlayOut` 从未在业务弹窗执行。
2. **Menu 无退场**：首页加号菜单关闭后 0ms 即无 `[role=menu]`；CSS 只有 `mcuiMenuIn`。
3. **焦点丢失**：菜单打开弹窗、关闭后 `document.activeElement` 为 `BODY`；右键菜单关闭后同样为 `BODY`。
4. **Esc 层级错误**：内联采集面板打开时再右键卡片，按一次 Esc，菜单与采集面板同时消失（计数同时变 0）。

## 详细断点表

> 路径均相对于 `client-src/`；`[实测]` 表示已用隔离 Chrome 验证；其余为静态代码证据。

### A. 浮层与层级

| ID | 位置（源码行号） | 断点现象与证据 | 级别 |
| --- | --- | --- | --- |
| A1 | `components/Panel.jsx:386,408,432,465,478,487`；`components/home/HomePage.jsx:1945,1964,1974`；`components/SessionDetail.jsx:1962,1981,2001`；`components/RecordsBrowser.jsx:510`；`interaction/dialog.jsx:20-22,80-88,117`；`interaction/interaction.css:112-127,314-317` | **业务 Dialog 全部条件挂载**：`{state ? <Dialog open> : null}` 关闭时父级先卸载，`open` 从不翻为 false，`mounted/exitDuration` 退场逻辑永不执行。打开有 0.22s 入场，关闭瞬消；15 处调用点（帮助、搜索、设置、新建采集、资料空间、卡包、批次、导出、灯箱、转写、内录、确认框等）。**[实测]** Help/搜索/确认关闭后 0ms DOM=0；常驻对照 Dialog 120ms 仍在、220ms 才卸载。 | P0 |
| A2 | `interaction/menu.jsx:31-43,77-99`；`interaction/interaction.css:228,314-319` | **Menu / ContextMenu / 子菜单只有进入动画**：仅 `[data-state="open"]` 定义 `mcuiMenuIn .15s`，无退出关键帧；Radix 关闭即卸载。**[实测]** 首页加号菜单 Esc 后 0ms 计数为 0。 | P1 |
| A3 | `interaction/menu.jsx:83-95`；`interaction/dialog.jsx:36-42,44-55`；`components/shell/LibrarySwitcher.jsx:24-25`；`components/Panel.jsx:273-274,408-410` | **菜单打开 Dialog 后关闭，焦点落 body**：Menu 检测到 Dialog 后跳过回焦；Dialog 捕获的 opener 是即将卸载的菜单项。**[实测]** 夹具中 menu→dialog→Esc 后 `activeElement` 为 `BODY`。 | P1 |
| A4 | `interaction/menu.jsx:132-174`；`components/RecordsBrowser.jsx:508`；`components/home/HomePage.jsx:1943`；`components/SessionDetail.jsx:2057` | **右键菜单关闭后焦点落 body**：`onCloseAutoFocus` 直接 `preventDefault()`，触发器是 1px `aria-hidden` span，调用方未保存/恢复原焦点。**[实测]** 聚焦卡片右键→Esc 后 `activeElement` 为 `BODY`。 | P1 |
| A5 | `interaction/menu.jsx:104-114,120-145,153-161`；`components/home/HomePage.jsx:139-142` | **右键菜单无显式键盘入口**：Trigger 只绑定 `onContextMenu`/pointer；卡片 keydown 只处理 Enter/Space。Shift+F10/ContextMenu 键依赖 WebView 自行派发，且 `useContextMenu` 取 `clientX/Y`，键盘事件坐标可能为 0 使菜单落左上角。 | P1 |
| A6 | `interaction/index.jsx:24-55,62-78`；`interaction/interaction.css:245-256,257-272` | **Popover / Tooltip 原语无退场**：Popover 关闭直接 `open ? portal : null`；Tooltip 只有 open 状态淡入，关闭无 Out；每个 Tooltip 自建 Provider，连续扫过时 `skipDelay` 不共享。当前生产无调用点，属潜在缺陷。 | P2 |
| A7 | `components/capture/CaptureInline.jsx:132`；`styles.css:2474,2487-2488` | **内联采集面板只进不退**：`.mc-omnibox-pop` 有 `mc-pop-in .18s`，关闭由父级 `setCapture(null)` 直接卸载，无退场。**[实测]** Esc 关闭后 0ms 计数为 0。 | P2 |
| A8 | `components/home/HomePage.jsx:967-974,1924-1929,1930-1941`；`styles.css:1890-1913,2798` | **卡包撤销条 / NoteEditor 仅入场或无入场**：撤销条只有 `mc-pack-undo-in .24s`，5.2s 到点直接条件卸载；连续操作复用同一 DOM 节点不重播进场。便利签编辑器完全无进出场过渡。 | P2 |
| A9 | `components/capture/CaptureInline.jsx:122-127`；`interaction/shortcuts.js:12-17`；`interaction/menu.jsx:103-114`；`styles.css:2474` | **一次 Esc 同时关两层**：内联采集打开时再右键卡片，Radix 在 document capture 只 `preventDefault()` 不阻止冒泡；全局快捷键 dispatch 不检查 `defaultPrevented`，CaptureInline 无条件关闭。**[实测]** 一次 Esc 后菜单与采集面板计数同时为 0。 | P2 |

### B. 按压 / 悬停 / 焦点反馈

| ID | 位置（源码行号） | 断点现象与证据 | 级别 |
| --- | --- | --- | --- |
| B1 | `styles.css` 全量；对照 `styles.css:190-191,385-396,540-560,1493-1496` | **系统性缺少 `:active`**：全站仅约 9 个选择器有 `:active`；静态扫描 98 个 `cursor:pointer` 类没有 `:active`、33 个没有 `:hover`。缺按压反馈的典型：`.mc-topbar-new`（新建）、`.mc-search-trigger`、`.mc-status-chip`、`.mc-home-send`、`.mc-home-plus`、`.mc-home-card`、`.mc-batch-card`、`.mc-settings-tab`、`.mc-tab`、`.mc-inspector-tab`、`.mc-view-tab`、`.mc-ui-menu-item`、`.mc-ui-search-item`、`.mc-ui-chip`、`.mc-shot`、`.mc-tr`、`.mc-settings-details summary`。 | P1 |
| B2 | `styles.css:1539-1541,1624-1639,1644-1646,3475-3480,3624-3625` | **卡片与卡片动作**：首页/批次/文档卡只有 hover 上浮，没有 `:active`，按下与悬停同态；卡片右上角动作胶囊只有“删除”有 hover，“复制链接”无 hover/active/focus-visible；`.mc-home-card-actions` 无 `@media (hover:none)` 回退（`.mc-card-actions` 有），触屏上入口不可见但仍可命中。 | P2 |
| B3 | `styles.css:2097-2098` | **首页底部“＋”移出瞬回**：`transition: transform .25s ease` 只写在 `.mc-home-add:hover` 内，基础规则没有 transition；hover 进入旋转 90° 平滑，离开直接跳回；也无 `:active`/focus-visible。 | P2 |
| B4 | `interaction/interaction.css:50-54,74-99,168-170,230-244,273-299`；`interaction/menu.jsx:47-55` | **统一层控件**：`.mc-ui-button` 有 active `translateY(1px)` 但 transition 列表不含 transform（瞬跳）；`.mc-ui-chip`/`.mc-ui-icon-button`/`.mc-ui-menu-item` 无 `:active`，菜单项只有 `data-highlighted`，按下与悬停同态；Toast action 只有下划线，无 hover/active；菜单 `CheckboxItem` 的 `role="menuitemcheckbox"` 不匹配统一 focus-visible 选择器，已勾选项缺清晰焦点环。 | P2 |
| B5 | `styles.css:707-719,852-874,899-911,934-936,1405,2086-2093,2254-2258,3716-3728` | **行/标签/次级动作瞬变**：`.mc-tr`、菜单/搜索项高亮、首页分段、设置 Tab、检查器 Tab、`.mc-view-tab` 等选中/悬停背景无 transition，硬切；`.mc-shot` 无 hover/focus-visible/active/transition，仅选中 outline；`.mc-mark` 仅 hover；`.mc-file-remove`/`.mc-quote-remove` 无 focus-visible/active。 | P2 |
| B6 | `styles.css:1234-1237,2795-2797,3219-3223`；`components/MinutesView.jsx:232-233` | **勾选/工具按钮**：`.mc-minutes-box` 只有 hover 与选中背景，无 `:focus-visible`/`:active`/transition；`.mc-sticky-todo` 原生 checkbox 无过渡，完成文字/删除线瞬时切换；笔记格式工具按钮无 `:active`/`aria-pressed`。 | P2 |

### C. 卡片 / 列表出现与消失

| ID | 位置（源码行号） | 断点现象与证据 | 级别 |
| --- | --- | --- | --- |
| C1 | `components/home/HomePage.jsx:800-819,1836-1854`；`styles.css:1536-1538` | **筛选切换整墙重播、无退场**：不匹配卡片直接卸载；切回“全部”时整面墙重挂并同时执行 `mc-rise .55s both`，无 stagger、无退场；直接摇筛选即抖动。散落视图有 560ms 错峰入场作对照。 | P1 |
| C2 | `components/home/HomePage.jsx:789-799,1838-1853`；`styles.css:1536-1540,2858-2860,2178` | **信息流置顶/取消置顶无重排过渡**：仅按 `pins` 排前，key 稳定导致 React 复用移动 DOM；`.mc-home-cell` 无布局过渡，整面多列墙瞬移；图钉下沉动画只作用于 `.mc-scatter-card`，信息流仅图钉自身动。取消置顶只有突变。 | P1 |
| C3 | `components/home/HomePage.jsx:1423-1441,1527-1536`；`styles.css:1536-1540` | **删除/解散即时消失**：确认删除记录/便利签/图片/文档或解散卡包，成功即从 DOM 移除；CSS multicol 其余卡片瞬时重新分列，无退场/高度收起；失败回滚时卡片又突然弹回。 | P1 |
| C4 | `components/RecordsBrowser.jsx:490-505`；`components/SessionDetail.jsx:1648-1654`；`styles.css:721-722` | **切换记录每次闪骨架**：`<SessionDetail key={selected.id}>` 整块重建；新实例 `loading=true`，旧详情瞬消→三条骨架屏→新内容；列表滚动与详情状态无过渡。 | P1 |
| C5 | `components/home/HomePage.jsx:1508-1516,1796-1835`；`styles.css:2116-2128,307-344`；`styles.css:2123` | **骨架→内容、空态/错误块无过渡**：首屏骨架只有 shimmer，直接换真实页面；错误条/空态直接插入或移除，页头与列表被顶开；空态图标无动态引导。 | P2 |
| C6 | `components/RecordsBrowser.jsx:46,140-147,421-458`；`styles.css:540-560,1404` | **记录行与多选底栏**：筛选/输入/切换类型时行瞬时出现/消失；⌘ 多选底部“已选 N 项”直接插入/移除，侧栏底部跳一下；行无统一入场、无退场。 | P2 |
| C7 | `components/home/PackOverlay.jsx:84-95,236-278`；`components/home/BatchOverlay.jsx:29,51-58,90-92`；`styles.css:1935-1981`；`interaction/interaction.css:140-141` | **卡包成员/批次表单增删瞬跳**：卡包移出/拖入成员直接增删，最后一张移出时网格瞬切空卡包；批次浮层“加入新链接”宽度 680px→900px、最大高度同步跳变，均无尺寸/高度过渡。 | P2 |
| C8 | `components/home/HomePage.jsx:147-153,1897-1923`；`styles.css:1539,1553-1565,1588-1594,2101-2108` | **状态结束与剪贴板提示**：录制中→完成/失败时脉冲徽标、红边、渐变瞬消；卡片 transition 不含 border/background。剪贴板建议条出现/消失完全无动画。 | P2 |

### D. 展开 / 收起与布局

| ID | 位置（源码行号） | 断点现象与证据 | 级别 |
| --- | --- | --- | --- |
| D1 | `components/SettingsModels.jsx:216,268`；`components/SetupWizard.jsx:695`；`components/login/LoginRequiredNotice.jsx:85`；`styles.css:2889-2892,3605-3607,3672-3674` | **原生 `<details>` 无展开/收起动画**：设置→自定义 API（高级）、首次设置→连接账号、登录技术详情均直接显隐内容，无高度/透明度过渡；[open] summary 仅改变 margin。 | P2 |
| D2 | `components/SessionDetail.jsx:88-89,1536-1537,1565-1582,1633-1658,1787,1793-1796`；`styles.css:724-729,1306,1409,1435,2302-2305` | **检查器、缺段列表、查找条直接增删**：显示/隐藏检查器把 grid 从 `1fr 300px` 瞬切 `1fr`，播放器/转写宽度整体跳；窄屏抽屉瞬现瞬消。缺段“展开/收起”、`.mc-findbar` 打开/关闭直接插入，正文被瞬推。 | P2 |
| D3 | `components/MinutesNotesPanel.jsx:99,191,747-755,911-1037`；`styles.css:2987-3005,3022-3046` | **纪要/笔记视图整块替换**：纪要结构化↔原文、笔记预览↔编辑、点击正文进入编辑均由条件分支直接换 DOM，无淡入/尺寸过渡；共享 `.mc-jottings-body` 滚动容器不重置，切视图可能停在旧 scrollTop。 | P2 |
| D4 | `components/backup/parts.jsx:31-52`；`components/backup/ExportPanel.jsx:47-63`；`backup/ExportPanel.jsx`；`backup.css:68-79,165-200`；`libraries.css:64-79` | **备份/资料空间无入场反馈**：备份分组展开/收起直接增删行，无高度/透明度过渡；备份任务、检查结果、结果卡、资料空间行新增时无入场动画；`backup.css` 全文无 animation/transition。 | P2 |

### E. 拖拽 / 排序 / 画布

| ID | 位置（源码行号） | 断点现象与证据 | 级别 |
| --- | --- | --- | --- |
| E1 | `styles.css:2178`；`components/home/ScatterCanvas.jsx:204-205,891-896`；`components/home/HomePage.jsx:757-761` | **散落画布性能风险**：每张 `.mc-scatter-card` 用 `transition:left .55s, top .55s` 做落位/重排，并给每卡 `will-change:left,top`（非合成属性）；scatter 渲染全部分页数据、无虚拟化。大资料库落位/入场可能成片掉帧；需 200/500 条实机 profiling 定量。 | P1 |
| E2 | `components/home/PackOverlay.jsx:105-113,252-254`；`interaction/sortable.jsx:58-61,66-80` | **卡包指针拖动时 Esc 无效**：拖拽中 Dialog Esc 分支因 `draggingRef.current` 直接返回；DndContext 只装 PointerSensor/KeyboardSensor，dnd-kit 指针拖拽不监听 Escape；松手仍按落点保存，与读屏播报“按 Esc 取消”矛盾。 | P1 |
| E3 | `interaction/interaction.css:193-213`；`interaction/sortable.jsx:21-49` | **卡包网格拖动无抬起反馈**：网格规则 `[data-dragging="true"]{box-shadow:none}` 覆盖列表拖拽阴影，被拖卡片无 lift/缩放/半透明；拖拽手柄仅 hover-display，显隐无 transition。 | P2 |
| E4 | `components/home/ScatterCanvas.jsx:443-533,585-603,885`；`styles.css:2178-2183,1846-1885` | **散落起手瞬跳、卡包热区无进出**：`.is-dragging` 把 transition 限定为 box-shadow，scale/rotate 起手即跳；拖动进入卡包时的 glow/hint 是条件挂载，无进出场；`is-pack-sealing` 类在 JSX 输出但 CSS 无对应规则。 | P2 |
| E5 | `components/home/useScatterCamera.js:36-39,81-92,112-129` | **相机速度随刷新率变化**：弹簧积分使用固定 `dt = 1/60`，120Hz 下每秒推进约 2×、30Hz 下约半速；飞入/惯性落定时间在不同显示器不一致。`reducedMotion()` 分支正常。 | P2 |
| E6 | `components/home/HomePage.jsx:593,889-900,1811`；`components/home/ScatterCanvas.jsx:330-337` | **定位便利签后反复飞回**：`focusedNoteId` 只设置从不 `set ''`；`focusKey` 优先使用它，ScatterCanvas 的 effect 依赖 `entriesSig`，之后每次新增/编辑卡片都会再次把相机飞回旧便利签。 | P2 |

### F. 导航 / 视图 / Tab / 状态保持

| ID | 位置（源码行号） | 断点现象与证据 | 级别 |
| --- | --- | --- | --- |
| F1 | `components/Panel.jsx:26,268,354-391`；`components/home/HomePage.jsx:573-576`；`components/RecordsBrowser.jsx:43-45,384-391`；`styles.css:1494-1496` | **首页⇄记录切换丢全部状态**：`view === 'home' ? <HomePage/> : null` 条件挂载，两视图卸载重建；首页回到默认“散落/全部”，筛选、排序、信息流模式、滚动位置全丢；记录页搜索词、列表滚动也丢；无视图过渡，无 URL 历史可返回。TopBar 仅选中色有过渡。 | P0 |
| F2 | `components/Settings.jsx:31-34,62-83`；`components/SettingsModels.jsx:18-19`；`components/SettingsBackup.jsx:23-34`；`styles.css:3573` | **设置 Tab 切走丢草稿**：模型自定义 Base URL/模型 ID/API Key、备份勾选与目标目录均为子组件本地 state，切 Tab 条件卸载即丢；只持久化 tab 名。共享滚动容器不重置，新 Tab 可能沿用旧 scrollTop。 | P1 |
| F3 | `components/home/HomePage.jsx:1797-1820,1866-1870`；`components/home/ScatterCanvas.jsx:340-363`；`styles.css:1537,2178` | **信息流⇄散落整树互换**：切回散落重新创建 ScatterCanvas、清空 `enteredRef`，全部卡片重播 560ms 错峰入场；切回信息流整墙同时上浮；无视图级交叉淡入/保留旧视图；切换中无过渡。 | P1 |
| F4 | `components/Panel.jsx:112-137`；`components/RecordsBrowser.jsx:62-63`；`lib/records-bus.js:21,49-55` | **切资料空间后记录页旧数据滞留**：TopBar 显示新空间名，但 RecordsBrowser 列表与已选记录仍显示旧空间且可点击；切换只 `clearFocus` + 递增 revision，列表订阅不依赖 revision，最快等约 3s 轮询（引擎重启期间更久）。 | P1 |
| F5 | `components/home/HomePage.jsx:575,789-799,1889-1893`；`styles.css:2095-2098` | **排序下拉死控件**：`sort` 只绑定 `<select value>`，`allEntries` 的排序与依赖数组都没读取它；选“最近/最长/金句最多”只改变下拉文字，卡片顺序与散落布局完全不变，也无 toast。 | P1 |
| F6 | `components/home/HomePage.jsx:1889-1893`；`styles.css:2095` | **排序下拉键盘焦点不可见**：`.mc-home-sort` 显式 `outline: 0`，全 CSS 无 `.mc-home-sort:focus*` 替代样式；Tab 到该控件看不到焦点位置。 | P1 |
| F7 | `components/home/HomePage.jsx:1866-1888`；`components/SessionDetail.jsx:1625-1629,1793-1796`；`components/Settings.jsx:62-69`；`components/RecordsBrowser.jsx:392-406`；`interaction/search.jsx:59-71`；`styles.css:707-719,900-911,2254-2258` | **标签组键盘导航缺失**：首页展示/筛选、详情内容/纪要、检查器、设置、新建采集、资料库筛选、搜索范围均无 ←/→/Home/End 处理、无 roving tabindex、无 `aria-controls`/tabpanel；所有 `role="tab"` 都是独立 Tab 停留点；搜索 chip 无 `aria-pressed`。 | P2 |
| F8 | `components/Panel.jsx:191-197`；`components/home/HomePage.jsx:883-900,1801-1803`；`components/home/pack-model.js:54-61`；`components/home/ScatterCanvas.jsx:330-337` | **搜索打开卡包内便利签无动作**：`applyPacks` 把成员从顶层 entries 过滤；HomePage 信息流按 `[data-note-id]` 查不到成员，散落 `layout.positions[note-id]` 也不存在，effect 静默 return；不打开卡包、不滚动、相机不居中、无 toast。 | P2 |
| F9 | `components/home/HomePage.jsx:1797-1828,1866-1870`；`styles.css:2123,2166-2167` | **空库/加载失败时“散落”假选中**：散落分支条件含 `allEntries.length > 0 && !error`，不满足就走信息流/空态，但分段 `data-active` 仍只由 `mode` 决定，显示“散落”选中却渲染信息流；错误时还被强制从散落切到信息流。 | P2 |
| F10 | `components/RecordsBrowser.jsx:107-117`；`styles.css:512-517`；`components/GlobalSearchDialog.jsx:23-42,44-59`；`components/Panel.jsx:139-153` | **定位滚动与搜索开关不连续**：首页搜索定位用 `scrollIntoView` smooth（含 reduced-motion 降级），记录页只用 `{ block: 'nearest' }`，直接跳位；记录列表 `.mc-list` 无平滑行为。搜索已打开时再按 ⌘K 被 Portal/typing guard 拦截，不能 toggle 关闭。 | P2 |

### G. 搜索 / 输入 / 表单 / 异步反馈

| ID | 位置（源码行号） | 断点现象与证据 | 级别 |
| --- | --- | --- | --- |
| G1 | `components/NewCaptureDialog.jsx:82-91`；`components/capture/CaptureInline.jsx:134-141`；对照 `components/home/HomePage.jsx:392-395` | **中文输入法 Enter 误提交**：容器只判断 `key === 'Enter'`，未检查 `event.isComposing/keyCode === 229`；会议标题、链接卡片标题等输入框用中文输入法选词回车上屏会找到 `[data-new-submit]` 并 `.click()`。Hero 输入框已有正确保护。 | P1 |
| G2 | `components/NewCaptureDialog.jsx:175-195,231-237` | **直播启动失败重试重复建记录**：`createdId` 未纳入 `canSubmit`；建记录成功、启动采集失败后，旧预检 `result.ok` 仍在、`submitting` 复位，`canSubmit` 重新为真，再点“开始采集”会再次 `createSession` 产生第二条记录。 | P1 |
| G3 | `components/NewCaptureDialog.jsx:93-106,234,496,834`；`components/capture/LinkCardForm.jsx:184-194`；`components/capture/CaptureInline.jsx:122-127`；`components/Panel.jsx:487-506` | **提交中关闭不取消请求**：取消/×/Esc 仅卸载界面，不 abort 请求；异步完成仍调用 `onCreated`，Panel 随后关闭弹窗并跳新记录；链接卡 `mounted` 只挡 UI 回调，`addLinkCard` 仍会写入；用户以为取消、实际已创建/启动。 | P1 |
| G4 | `components/GlobalSearchDialog.jsx:23-42,44-59,81-82`；`interaction/search.jsx:74-95` | **搜索旧结果残留/状态卡死**：换词后旧 `data` 不先清，260ms 防抖 + 请求耗时期间旧结果仍可点、无 loading 骨架，结果返回瞬间整列替换；清空输入只 `setData(null)`，不复位 `loading/error`，旧请求 cleanup 的 `finally` 因 cancelled 跳过 `setLoading(false)`，footer 可停在“正在搜索…/搜索失败”。 | P1 |
| G5 | `components/SettingsVideo.jsx:22-31,42-59` | **设置-视频保存回弹**：复选框/下拉值完全受服务端 `settings` 控制，点击后无乐观更新；await 期间值回弹旧值并整体 disabled，卡片没有任何“保存中…”提示，慢网像点击无效；成功后值才突然翻转。 | P1 |
| G6 | `components/RecordsBrowser.jsx:409-419,471-476`；`components/SessionDetail.jsx:1648-1654,1725-1729`；`styles.css:519-529,589,677-688` | **加载失败时空态与错误并存**：列表空态只看 `loading`/`sessions.length`，不排除 `error`，显示“还没有记录”同时侧栏底部挂错误；详情失败后仍渲染主体“没有转写”，无 error 主态样式，易误判为真无数据。 | P1 |
| G7 | `components/RetranscribeDialog.jsx:10,16,18-23,40,58`；`lib/language.js:5-9` | **旧记录默认误判“从头转录”**：`language_hint` 为空时 `initialLanguage` 取默认 `Chinese`，与空 hint 比较导致 `restartRequired` 首屏为 true；界面立即显示“从头转录”，实际发送 `resume:false`，可能清已有片段/发言人信息。 | P1 |
| G8 | `components/SettingsModels.jsx:81-108,206-210,258-262`；`components/settings/ModelConnection.jsx:96-116,159-162,188-194` | **模型探测/保存可重复竞态**：两组探针只改 `asrProbe/textProbe`，不写共享 `busy`；显示“测试中…”的按钮仍可点，重复请求互相覆盖；`ModelConnection` 的“重新获取模型”只禁 `busy === 'connect'`，保存/测试中仍可点，共享 `busy` 可能被先完成请求提前清空。 | P2 |
| G9 | `styles.css:315,1056`；`components/NewCaptureDialog.jsx:206-210,471,818-820`；`components/capture/LinkCardForm.jsx:237-240`；`components/SettingsModels.jsx:113-115,221-235` | **错误反馈弱/不可达**：`.mc-error-text` 用 secondary 文字色而非错误色；输入框不切 `.mc-invalid`，无 `aria-invalid`/`aria-describedby`（仅字幕轨道下拉例外）；SettingsModels 的校验错误在输入变化时不清除，改正后仍残留到下次提交。 | P2 |
| G10 | `components/home/useClipboardLink.js:87-102`；`components/NewCaptureDialog.jsx:267-282,332-352` | **剪贴板/链接预读状态失真**：剪贴板改成普通文本、焦点进输入框或打开便利签编辑器时，旧 `link/batch` 不清空，旧建议长期挂首页直到接受/忽略；视频表单编辑链接删除再贴回同一 URL，`startedRef` 去重导致不重新预读，卡片停在裸 URL，无重试。 | P2 |
| G11 | `components/SessionDetail.jsx:509-529,537-557,590-599,1635-1641,1646`；`components/MinutesNotesPanel.jsx:1004-1009` | **查找状态/快捷键断裂**：请求中清空或关闭查找，旧请求 `finally` 因 cancelled 不执行 `setFinding(false)`，空 query 分支也不重置，计数可长期停在“…”；查找框聚焦时 ⌘G/⇧⌘G 被 typing 守卫拦截；查找输入（详情与纪要）IME 回车缺 `isComposing`。 | P2 |
| G12 | `components/GlobalSearchDialog.jsx:23-42`；`components/RetranscribeDialog.jsx:29-48,54,64-93` | **搜索 IME 与转写保存反馈**：搜索无 `isComposing` 保护，拼音中间值触发 260ms 防抖请求；转写选项 `busy==='save'` 时主按钮仍显示“保存并开始转录”，无“保存中…”，表单 select/热词/关闭按钮未在提交中禁用。 | P2 |
| G13 | `components/SpeakersPanel.jsx:51-63,88-98,107-110,181-194` | **发言人操作无进行中/待处理态**：`guess()` 不走 `run()`，不禁用按钮，AI 识别期间仍可重复发起；合并目标 `select value={merging === speaker.key ? merging : ''}` 对源行永远为假，选择后立即回弹“合并到…”，忙碌时仍可重复提交。 | P2 |
| G14 | `components/login/FeishuDocProbe.jsx:12-30,38-46`；`components/home/HomePage.jsx:1263-1284`；`lib/agent.js:95-115` | **异步结果陈旧/无加载反馈**：飞书试读成功后改链接不清旧 `result`，无请求序号/abort，旧请求晚到可覆盖新状态；右键“基于此卡片/卡包提问”同步到 Agent 期间无 loading/disabled，重复触发被 `askingCardRef` 静默拦截。 | P2 |
| G15 | `components/home/HomePage.jsx:1797-1828`；`styles.css:2123,2166-2167` | **散落刷新失败强制切视图**：任一刷新失败（笔记/图片/重命名/轮询）使 `error` 非空，原 `mode='scatter'` 被强制渲染成信息流 + 错误条；重试成功回散落并重播全部卡片入场。 | P2 |
| G16 | `components/GlobalSearchDialog.jsx:31,44-45,81`；`backend/app/search_service.py:177-243,248` | **搜索口径/分页**：前端过滤 `kind === 'calendar'` 不显示，但 `total` 与 counts 仍计入，可能“没有匹配结果”同时 footer 显示 N 条；固定取前 50 条，不读 `has_more`/offset，无加载更多入口。 | P2 |
| G17 | `components/Panel.jsx:191-200`；`components/GlobalSearchDialog.jsx:60-63` | **无法定位结果时搜索已关闭**：`GlobalSearchDialog.open()` 先 `onOpenResult(result)` 再 `onClose()`；Panel 找不到 `session_id` 时只 `showNotice('无法定位该结果。')`。搜索输入与结果已清空，用户不能直接重试原查询。 | P2 |

### H. 键盘 / 焦点 / 可达性

| ID | 位置（源码行号） | 断点现象与证据 | 级别 |
| --- | --- | --- | --- |
| H1 | `components/home/HomePage.jsx:133-141,192-199,219-228,443-448`；`styles.css:1624-1639` | **卡片内嵌按钮被卡片键盘处理器劫持**：Tab 到记录卡/链接卡内的“删除、复制链接、删除链接卡片”后按 Enter/Space，卡片 `role=button` 的 `onKeyDown` 捕获冒泡并 `preventDefault()` 执行 `onOpen`，内层动作不执行；BatchCard/PackCard 已正确 `stopPropagation`作对照。 | P1 |
| H2 | `components/RecordsBrowser.jsx:340-361,583-606`；`styles.css:560` | **记录行 Enter 语义被覆盖**：记录行是原生 `<button>`（onClick 选中），但聚焦行按 Enter 被 window 级快捷键抢去打开重命名；只检查焦点在 `.mc-item` 内，不排除 button，就 `preventDefault()`。Space 正常。项目文档把 Enter 重命名列为快捷键，但覆盖原生按钮语义需产品确认。 | P2 |
| H3 | `components/Settings.jsx:62-69`；`components/home/HomePage.jsx:1866-1888`；`components/SessionDetail.jsx:1625-1630,1894-1908`；`components/NewCaptureDialog.jsx:98-104`；`components/RecordsBrowser.jsx:392-405` | **焦点样式依赖浏览器默认**：设置 Tab、首页分段/筛选、检查器 Tab、`.mc-shot`、`.mc-batch-member` 等未显式声明 `:focus-visible`；暗色主题与宿主 WebView 默认焦点环对比度需实机确认；`.mc-home-sort` 则完全 `outline:0`（见 F6）。 | P2 |
| H4 | `components/RecordsBrowser.jsx:409,584-592,160-186`；`styles.css:1404` | **多选语义缺失**：记录行原生 `<button>` 被 `role="listitem"` 覆盖按钮语义；容器 `role="list"` 无 `aria-multiselectable`，行无 `aria-selected`/`aria-current`，多选只靠 `data-multi` 背景色；读屏无法知道可点击与已选。 | P2 |

### I. 减弱动态 / 动效系统 / 一致性

| ID | 位置（源码行号） | 断点现象与证据 | 级别 |
| --- | --- | --- | --- |
| I1 | `styles.css:1738-1743,1880,2069-2077,3862-3864` | **reduced-motion 误伤静态状态**：媒体查询把 `.mc-pack-hint` 的 `translateX(-50%)` 清成 `transform:none`，提示条失去居中；`.mc-pack-back` 的静态偏移/悬停目标被清空，悬停卡包时底片弹回重合；按钮/图标/行/顶栏 tab 的 active 位移/缩放也被清空，减弱动态下按压反馈消失。应只停动画时长/平滑，不清除布局或状态位移。 | P2 |
| I2 | `interaction/motion.js:6-17`；`interaction/sortable.jsx:27`；`styles.css:65-70`；`interaction/interaction.css:112-127`；`components/home/ScatterCanvas.jsx:350-357`；`components/home/useScatterCamera.js:56` | **动效 token 无消费者**：`MOTION` 只被定义/导出，无运行时消费者；全 CSS 有 23 种非零时长、仅 5 条 transition 使用 `--mc-dur-fast/--mc-dur-base/--mc-ease`；sortable 硬编码 220ms + `cubic-bezier(0.2,0,0,1)`，WAAPI 560ms + `.2,1.1,.3,1`，Dialog 160ms 在 JS/CSS 双份硬编码。 | P2 |
| I3 | `styles.css:1656,2552,2591,2776`；`update.css:128-135`；`styles.css:2178` | **布局属性过渡**：`.mc-batch-progress span`、`.mc-shot-axis-fill`、`.mc-update-bar span` 过渡 width；`.mc-player-scrub-track` 过渡 height；`.mc-player-scrub-thumb` 过渡 width/height/margin；每帧触发布局，与 transform 动效混用；散落卡 left/top 见 E1。 | P2 |
| I4 | `styles.css:341-344,1461-1462,399-401,777-783,1385,2057,2136,2223,2307,2420,2967,3056`；`interaction/interaction.css:4,42,47,50`；`styles.css:1198-1199` | **重复/死动效**：同名 `@keyframes mc-pulse` 两处波幅不同（0.55 与 0.35），后者覆盖使 `.mc-skeleton` 脉动更深；`mc-spin` 完整重复；8 份逐字相同的 `@media (hover:none){.mc-pack-row-tools…}`；`.mc-ui-layer`、`.mc-mark-actions` 在 JSX 无引用；旧 `.mc-button,.mc-skeleton` reduced 规则被全局规则覆盖。 | P2 |

### J. 专用交互（播放器 / 灯箱 / 转写 / 笔记 / 导出）

| ID | 位置（源码行号） | 断点现象与证据 | 级别 |
| --- | --- | --- | --- |
| J1 | `components/SessionDetail.jsx:3016-3033`；对照 `components/SessionDetail.jsx:2933-2956`；`styles.css:767-782` | **VOD 媒体无等待/缓冲/错误反馈**：本地视频/音频只渲染裸 `<video>`/`<audio>` 并只接 `timeupdate`；没有 waiting、stalled、error 或重试提示。网络慢或文件失败时只有黑屏/冻结时间，与正常播放无区别；直播路径有完整 `onWaiting/onStalled/onError`。 | P1 |
| J2 | `components/SessionDetail.jsx:536-566`；`interaction/dialog.jsx:135`；`styles.css:1202-1211` | **灯箱 ←/→ 切换失效**：弹层挂到 `document.body`，焦点在 Dialog 内，但方向键分支放在 `inside = .mc-root.contains(target)` 判定之后；正常打开后按 ←/→ 不切换，只能点按钮；Escape/⌘C 在判定前所以仍可用。 | P1 |
| J3 | `components/MinutesNotesPanel.jsx:204-240,1016-1018`；`styles.css:1238-1241` | **笔记自动保存竞态丢修改**：`save()` 遇到 `savingRef` 直接 return，不记待补存；旧请求完成却无条件 `dirty=false`、状态“已保存”、清本地草稿并刷新；保存耗时 >600ms 时最新输入未发送，可能被服务端旧版本回显覆盖。 | P1 |
| J4 | `components/SessionDetail.jsx:2352-2358,2370-2391`；`styles.css:2598-2609` | **时间轴拖动松手预览回退**：`preview = draft ?? hover`；拖动时 hover 不再更新，`finishDrag` 清空 draft 后预览时间立即回到拖动前旧 hover；指针仍悬在轨道上时气泡/滑块先跳一下，直到下次 pointermove。 | P2 |
| J5 | `components/SessionDetail.jsx:2957-2959`；`styles.css:769-776` | **直播暂停提示瞬闪**：CSS 写了 opacity 过渡，但 JSX 在播放时直接不渲染、暂停时整块重新插入，没有可动画旧状态；▶ 提示生硬闪现/消失。 | P2 |
| J6 | `components/SessionDetail.jsx:1000-1001,1064-1068,2046,2139-2142`；`styles.css:3716-3728,3766` | **收藏繁忙时行尾书签无效**：全局 `quoteBusy` 时只禁用顶部按钮和选区浮条，行尾 `.mc-quote-btn` 未禁用且仍 hover 可点；`addQuoteDraft` 开头静默 return，用户看到有效却无请求/无反馈。 | P2 |
| J7 | `components/SessionDetail.jsx:487-498,933-968,1731-1734,2041-2055`；`styles.css:3740-3768` | **选区浮条位置不连续**：坐标只在 `mouseup/keyup` 计算；`selectionchange` 仅在选区为空时清除，已有浮条在下一轮拖选时停在旧位置，松手才跳新位置；fixed 坐标不随滚动/窗口重算（仅 wheel 直接隐藏）；无出现/退出过渡。 | P2 |
| J8 | `components/home/NoteEditor.jsx:29-36,49-50`；`components/home/HomePage.jsx:1938-1940`；`styles.css:2798-2805` | **便利签编辑器无未保存保护**：不维护 dirty 状态，Esc/取消直接 `onCancel → setNoteEditor(null)`，已修改内容蒸发，无二次确认或草稿；与主笔记的未保存保护不一致。 | P2 |
| J9 | `components/MinutesNotesPanel.jsx:19-30,730-743`；`styles.css:1234-1237` | **笔记工具栏/复制无反馈**：格式按钮只有 hover/focus-visible，无 `:active`、无 bold/italic 启用态或 `aria-pressed`；点击只改文本无按压；末尾“复制全部笔记”无 toast，`copyText` 错误被吞。 | P2 |
| J10 | `components/SessionDetail.jsx:1270-1280,1412,1981-1990`；`styles.css:956-960,175-205`；`components/SpeakersPanel.jsx:124-136`；`styles.css:1407` | **导出/复制/发言人上下文反馈缺失**：打开导出菜单先关闭，请求期间无 loading 或禁用入口，慢网像没点到；“复制全文”直接 `.catch(()=>{})`，成功无提示、失败被吞；发言人行从未设置 `data-menu`，CSS 右键激活描边永不生效。 | P2 |

## 需实机验证（不计入上述确认条目）

1. **散落卡片松手落位**：`styles.css:2178` 的 transform `.25s` 与 left/top `.55s` 时长不同，`ScatterCanvas.jsx:615-625` 松手先清行内 transform 再写 manual；可能两段式滑动/回弹。
2. **散落拖拽 Esc 取消后松手**：`cancelCardDrag`（`ScatterCanvas.jsx:628-634`）与取消快捷键（365-373）未设 `suppressRef`，松手可能误触打开卡片。
3. **卡包排序保存期间**：保存/失败回滚后服务端顺序回来会再次 `setOrder`（`PackOverlay.jsx:90-95,124-131`），可能闪跳；现有 Phase 4 只覆盖成功落位与键盘 Esc。
4. **VOD 时间轴拖动**：原生 range `onChange` 与容器 `onPointerMove` 都调 `onSeek`（`SessionDetail.jsx:2361-2368,2378-2386`），`applyMediaSeek` 最后无条件 `play()`（756-761）；暂停态拖动可能被拖成播放/双 seek。
5. **灯箱切图无占位/预加载**：`<img src>` 直接替换，快速切未缓存截图可能白屏/闪烁（`SessionDetail.jsx:2001-2009`，`styles.css:1209`）。
6. **搜索快速 Enter**：换词期间旧结果已确认残留；快速回车是否真的打开旧行需真实 WebView 复测。
7. **中文输入法**：IME 保护缺失是代码事实，但是否触发取决于 macOS/WebView 的 keydown 序列；需在会议标题、链接卡片标题、查找框、搜索框实机验证。
8. **触屏 hover-only**：iPad/iPhone 或 DevTools `hover:none` 下，记录卡右上角删除/复制入口不可见且仍可命中（`styles.css:1624-1625`）。
9. **120Hz 相机速度**：ProMotion 内屏与外接 60Hz 屏对比散落飞入/惯性落定时间，代码预测约 2× 差异。
10. **设置 Tab 滚动位置**：共享 `.mc-settings-dialog-body`（`styles.css:3573`）切 Tab 不重置 scrollTop，确认新面板是否停在半空。
11. **弹层内滚轮/触摸锁**：Dialog 用 FloatingOverlay `lockScroll`，首页/记录是内部滚动容器；确认弹层打开时下层滚动容器不被滚轮/触摸带动。
12. **菜单/Dialog 焦点在真实 DSH WebView**：已用夹具实测 body；真实宿主若有全局焦点管理，结果可能不同；需再走一遍“资料空间菜单→管理资料空间→Esc”和“记录右键→Esc”。
13. **@ 引用卡片**：插件只通过 `shell.setDraft({ text, references })` 写入，引用 chip 的出现/退场由 DSH 宿主决定，插件内无法验证。
14. **慢响应体感**：人为延迟 `saveAppSettings`、模型探测、`createSession/startSession`，确认保存回弹、按钮可重复点、取消仍创建等时序。

## 已检查但未发现独立问题

- **Dialog 内部契约**：`useReducedMotion` 下退场 0ms、`mounted/160ms` 定时器一致、overlay/dialog closed CSS 成对、Esc/遮罩、焦点陷阱、`closeOnOutside=false`、滚动锁、嵌套只关最上层（夹具验证通过）；问题只在业务卸载绕过退场。
- **Menu 基本键盘/禁用/子菜单**：Radix 的 ↑↓/Enter/Esc/子菜单层级/disabled/danger/highlight 正常；菜单项统一 focus-visible；仅缺退场、按压与回焦。
- **单一 Toaster**：只有 `host.jsx` 一个 Toaster；runtime 全局单例桥接并队列回放；Sonner 自带 spring 进退场、手势/焦点暂停、action 回调；无重复 Toaster。
- **基础按钮/行**：`.mc-button`（hover/active/focus/disabled/transition 全）、`.mc-icon-button`、`.mc-item`、`.mc-topbar-nav button` 状态齐全；`.mc-tr` 有 hover/focus-visible。
- **卡片子动作防冒泡对照**：`BatchCard.jsx:46-50`、`PackCard.jsx:52-56` 对子按钮 Enter/Space 正确 `stopPropagation`。
- **正向防重复保护**：采集主按钮在 submitting/previewing/pending 时禁用；LinkCardForm 用 sequence + AbortController 丢弃过期预读；Hero 发送有 `capture/sending` guard 与 IME 保护；VideoForm 自动预读限并发 3。
- **自定义搜索骨架**：cmdk ↑↓ 选择、Enter 打开、Esc 关闭、loop、打开 60ms 聚焦输入框、范围 chip 回焦正常；260ms 防抖存在。
- **SortableStack 基本能力**：键盘 Space 拾起/方向键/空格放下/Esc 取消、Pointer 4px 阈值、rect/vertical strategy、220ms 让位动画、中文读屏播报、reduced-motion 关闭 transition；无跨列表排序。
- **ScatterCanvas 相机**：平移惯性、按钮弹簧缩放、滚轮平移/缩放、聚焦自动移入、新卡 WAAPI 错峰、reduced-motion 分支；rAF/observer 均有清理。
- **减弱动态 JS 守卫**：AnimatedNumber→NumberFlow `animated={!reduced}`；Sortable `transition:null`；Scatter WAAPI 直接 return；useScatterCamera instant；HomePage/Settings scrollIntoView 用 `prefersReducedMotion()` 选 auto；CSS 全覆盖（CSS 误伤布局见 I1）。
- **备份/模型部分**：SettingsLive 有“保存中…”文案；SettingsFeishu 有等待授权/安装中/退出中文案；备份失败重试 loading/成员行状态基本完整。
- **转写/金句**：跨行选区只取 `.mc-tr-text`；点击 vs 拖拽位移阈值；收藏/取消有 filled 图标与 `aria-pressed`；原文失配提示、乐观更新、失败回滚、跳转闪烁与 reduced-motion 处理完整。
- **专用面板**：Help 首入口自动聚焦；ConfirmDialog danger 样式；ScreenCapture 阶段与清理；Settings 多处 busy/disabled/notice；FeishuJobPanel 运行日志/取消/授权链接可用。

## 建议修复顺序

1. **A1 + F1**：业务 Dialog 改为常驻挂载仅切 `open`（或封装层等退场结束再卸载）；HomePage/RecordsBrowser 状态提升或保留旧视图到退场结束。两端都能立即恢复已写好的动效与上下文。
2. **A2/A3/A4/A5**：菜单补 closed 过渡，并显式保存/恢复触发元素；右键菜单加 Shift+F10/Menu 键入口与坐标兜底。
3. **C1/C2/C3/C4 + F3**：用 View Transitions 或最小 FLIP/退出层处理摘录墙、置顶/删除、记录详情切换和信息流⇄散落；避免无条件重播 `mc-rise`。
4. **B1/B4/B5**：先补高频主控件按压态（新建、搜索、发送、卡片、Tab、菜单/搜索项），再统一 focus-visible 与 hover-out。
5. **G1/G2/G3/G4/G5/G7**：IME 保护、提交取消/去重、搜索旧结果与 loading 状态、设置保存乐观态、转写默认重启判断。
6. **E1/E2/E5 + J2/J3**：散落性能与指针 Esc 取消失效、相机固定 dt、灯箱方向键、笔记自动保存并发。
7. **I1/I2/I3/I4**：reduced-motion 恢复布局与按压状态、收拢 MOTION token、进度条改 transform、清重复 keyframes/死 CSS。
8. **A6/A7/A8 + D1–D4 + 其余 P2**：原语退场、details/检查器/查找条/备份展开、各次级控件的过渡补齐。
