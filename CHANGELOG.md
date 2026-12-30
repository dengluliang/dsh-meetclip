# 会摘 MeetClip · 变更记录

项目主页与安装说明见 [README.md](README.md)，历史细节按版本从新到旧排列。

- 插件包：`@meetclip/dsh-meetclip`
- 侧栏入口：**会摘**（主面板）
- 设置：**设置 → 会摘**
- 后端是原 macOS 会摘的 fork，基线与改动见 [backend/UPSTREAM.md](backend/UPSTREAM.md)

## 0.9.35 链接视频磁盘空间提示与下载门槛修复

发布日期：2026-12-30。

- 修复链接视频在磁盘不足时被归为通用 `extractor_error`、界面只显示“这条链接暂时无法读取”的问题：新增 `insufficient_disk` 分类，主文案明确提示清理磁盘后重试，顶部「处理失败」提示同步显示具体原因。
- 链接下载前的空间预检从 `free > max(10GB, 全盘 10%)` 改为 `free > max(1GB, min(10GB, 全盘 10%))`：在 460GB 磁盘上从要求约 46GB 空闲降为 10GB，避免两分钟短视频因 10% 余量规则无法开始下载。
- 验证：后端 36 个测试文件全 PASS（`platform_errors` 9、`link_video` 59，含 460GB 磁盘 19GB 空闲门槛用例）；Node **522/522**；构建与 render smoke 通过。

## 0.9.34 交互层重构与左侧栏入口

发布日期：2026-12-28。

- 交互层重构（Phase 0–5）：统一 Dialog / ConfirmDialog / Popover / Menu / ContextMenu / Tooltip / notify / SearchSurface / SortableStack 与 motion token；通知、菜单、弹窗、全局搜索、卡包重排全部迁入统一层，旧 `.mc-modal-layer`、自研 toast/菜单/搜索壳删除。
- 左侧栏入口：`sidebar.panellist` 注册「会摘 MeetClip」图标入口（order 20），与 `main` 的 `meetclip` 面板对应；设置页仍在 `settings.section`。
- 交互收口：卡包成员支持指针拖动与键盘重排，首页数字使用 NumberFlow，减弱动态下停止动画/位移；剩余业务快捷键统一收进交互层 `useShortcut` 注册表；架构守卫测试禁止业务文件直接写 modal、window keydown、第二份 Toaster 或直接引原语库。
- UX 审查修复：Enter 不再劫持按钮/页签/关闭按钮触发提交；Dialog 的 Esc 不再穿透到底层内联采集；弹窗 opener 捕获提前，首焦点与关闭回焦可同时成立；减弱动态下的 JS 平滑滚动也改为即时。
- 验证：Node 测试、四套真实 Chrome 验收与 render smoke 通过；详见 `docs/INTERACTION-V2-PHASE5.md`。
- 交互断点审计修复：0.9.34 审计的 78 条（2 P0 / 27 P1 / 49 P2）全部处理，弹窗/菜单/Popover/Tooltip/内联采集/卡包撤销条可播退场，菜单、右键与弹窗关闭后焦点回弹，Esc 逐层关闭，视图/筛选/排序/滚动状态保留，散落相机跨模式保留；E1 采用 8 张/批渐进挂载并保留性能残余说明。
- 最终复测：`node --test tests/*.test.mjs` **522/522**；交互层夹具 23/23；真实 Chrome 专项 focus / close / state / residual / undo / pack-drag / hidden / view-motion 全部通过，Tooltip 12/12、退场时序 22/22；详见 `docs/INTERACTION-REMEDIATION-0.9.34.md`。

### 金句收藏

- 转写里可以收藏整句或拖选片段（支持跨行）；右键菜单、行尾书签和选区浮条三种入口。金句页签按时间列出，可点回原句，取消收藏可撤销；旧「标记」在同一页签只读保留。
- 新增 `quotes` 表和 `/api/sessions/{id}/quotes`、`/api/quotes` 接口；金句存原文快照 + 时间，不存 `transcripts.id`，转写重写后按空白/标点/bigram/最近时间重锚。首页金句流、搜索（「金句」字段）、记录 @ 卡片、AI 纪要 prompt 与笔记投影、备份 zip 都带上金句；新增只读 Agent 工具 `meetclip_quotes`。
- 验证：`node --test tests/*.test.mjs` **451/451**；`backend/tests/run-all.sh` **36 个文件全 PASS**；无头 Chrome 用真实 `SessionDetail` 验过整句、片段、跨行收藏、取消撤销和纪要金句栏。

## 0.9.32 手机端抖音直播分享文案

发布日期：2026-12-24。

- 手机端「正在直播」分享文案现在可以直接预检：从整段文案里取第一条链接，`/api/precheck`、建直播记录、开始预检都复用同一提取，记录里仍存 canonical 直播间 URL。
- 剪贴板识别同样支持「正在直播 / 直播中」+ 唯一 `v.douyin.com` 短链的整段分享文案，提示「抖音直播」；普通抖音视频分享仍走视频入口。
- 验证：用户给的「掌上优衣库」分享文案预检成功 → `room_id 700315426881`、标题「圣诞缤纷绮遇」；Node **437/437**、后端 **35 个文件全 PASS**。
- **发布**：已发布 GitHub Release [v0.9.32](https://github.com/dengluliang/dsh-meetclip/releases/tag/v0.9.32)（release id **495698242**、tag 指向提交 `e726e31`、3 个资产；安装包 808,484 B、sha256 `33633cf0…9e7f`，feed 校验一致）。

## 0.9.31 抖音直播接入

发布日期：2026-12-24。

- 直播入口新增抖音普通单路直播：支持 `live.douyin.com/<web_rid>` 与能跳转到直播间的 `v.douyin.com` 短链。预检、元数据、`FULL_HD1` 原画取流、实时转写、截图、纪要、断流续录和回放复用 B 站同一条管线；会员 / 语音 / VR / PK 连麦不保证。
- 新增 `backend/app/douyin_live.py`（房间接口、ttwid 最小 Cookie、匿名 ttwid、a_bogus 签名与回退、`expire` 与 `wsTime + keeptime` 过期时间）。`a_bogus` 来自 MIT 许可的 DouyinLiveRecorder，已补 `THIRD_PARTY.md` 与许可证。
- `capture.py` 直播入口按平台分派，ffmpeg 的 Referer / UA 也按平台切换；新增记录写入 `platform=douyin`，默认标题「抖音直播」，短链存 canonical URL；链接视频预读遇到抖音直播会提示去「发布会直播」入口。
- 修复续录时云端转写整表替换导致旧转写丢失（`cloud_transcription.begin(..., append=True)` 保留旧转写、只追加新片段），并修复 `meetclip_records get` 在 `transcript_has_more=false` 时返回 `next: undefined` 导致工具输出无效的问题。
- 验证：`node --test tests/*.test.mjs` 435/435；`backend/tests/run-all.sh` 35 个文件全 PASS；真实在播抖音直播间完成预检 → 录制 221.5s → 转写 19 段 / 截图 49 张 → stop → `media.mp4` 可播放；续录复验旧转写保留并追加。
- **发布**：已发布 GitHub Release [v0.9.31](https://github.com/dengluliang/dsh-meetclip/releases/tag/v0.9.31)（release id **495687799**、tag 指向提交 `9c12b3f`、3 个资产；安装包 808,107 B、sha256 `7b899534…41c5`，feed 校验一致）。

## 0.9.30 直播播放健康分离、看门狗自愈与 DSH 0.3 准入兼容

发布日期：2026-12-14。

- **现象 1**：升级到 DeepSeek Harness 0.3.0-rc.1 后，会摘面板显示「无法连接插件 Host / 请求来源不被信任」。根因是 DSH 0.2.2-rc.2 起移除了 `connection.requestRejection`，改由 WebServer 在进入路由前按 `auth` 准入并把 Peer 传给 handler；旧守卫调用已删除的 API，抛错后统一回 403。
- **准入兼容**：`requireBrowser` 改为「收到 Peer 直接放行，旧 Host 才走 `requestRejection`」；全部 Host 路由显式 `auth: 'required'`；`/meetclip/api` 代理抽成可测试的 `makeBackendProxy`。新增 `tests/host-browser-trust.test.mjs` 7 条（现代/旧版 Host、无 connection、代理转发与拒绝），并实测现代 Host 下守卫由 403 回到 null。
- **现象 2**：直播还在采集时，暂停、卡住或落后十几分钟，播放条一直显示 LIVE。
- **播放健康**：新增 `client-src/lib/liveStatus.js` 纯函数（落后秒数 = 后端已录进度 − 播放位置；超过 12 秒判落后）与角标：直播中 / 落后 mm:ss / 已暂停 · 落后 / 正在连接 / 画面卡住 / 播放出错；「最新」在落后时变成「回到直播」，只跳播放位置，不重启采集。
- **看门狗自愈**：前台播放中画面连续 8 秒不前进就重建 hls.js 并续播；30 秒冷却、60 秒窗口最多 2 次，两次仍救不回来交给错误层处理；后台标签页与用户暂停不计入，分片边界的 `playing` 事件不再清零计时。
- **采集健康分开**：后端快照与每秒 `progress` 事件新增 `health.stalled_seconds` / `stalled_seconds`（最近一帧的墙钟年龄）；连续 15 秒没新画面提示，30 秒才出现「重连采集」，只修录制，不动播放器与已保存内容；原「立即重连」改名「重连采集」。
- **续录清单身份**：`append_list` 模式 `-start_number` 固定传 0，修复 ffmpeg 二次叠加导致分片编号 0,1,2 → 0,1,2,6、`MEDIA-SEQUENCE` 从 0 跳 3（播放器正在读的清单原地变身份、容易卡在分片边界）。
- **验证**：`node --test tests/*.test.mjs` **432/432**；`backend/tests/run-all.sh` **34 个文件全 PASS**（`test_live_reconnect` 20 条，含帧龄健康与续录清单连续性）；`build/live-player-e2e.mjs` 真 Chrome + 真 HLS **29/29**（1 项 SKIP：HeadlessChrome 不支持 `requestFullscreen`）。
- **发布**：已发布 GitHub Release [v0.9.30](https://github.com/dengluliang/dsh-meetclip/releases/tag/v0.9.30)（release id **481020901**、tag 指向提交 `ff93d5d`、3 个资产；安装包 796,346 B、sha256 `58d0659e…a89c8`，feed 校验一致）。

## 0.9.29 直播首帧提速、兜底探活与播放器静音

发布日期：2026-12-11。

- **现象**：开始采集直播后，详情页长时间停在「正在连接直播流…」；画面出现后，中央转圈一直不消失，看起来像一直在缓冲。
- **首帧提速**：后端在 `live/index.m3u8` / `preview.jpg` 首次落盘时推一次 `live_media` SSE 事件（带相对路径，`capture.log` 记 `live_media_ready`）；前端收到后只补 `live_hls_path` / `live_preview_path`，不再等 25 秒一次的整份详情快照。实测「事件 → 播放器」167–235 ms，等待期约 1 秒就能垫出上一次画面。
- **兜底探活**：新增轻量 `GET /api/sessions/{sid}/live-media`，只回 `{recording, hls, preview}`，实测 45 B / 3 ms（同一条记录的详情快照 243 KB / 13 ms）。前端在「采集中且还没有 HLS 路径」时每 1.2 秒探一次，事件丢失或后端未升级时不再干等 25 秒；老后端 404 只试一次就退回快照兜底。
- **转圈修复**：`buffering` 改为按播放进度清——`currentTime` 前进就清，不再只依赖配对的 `playing`；`busy` 只在真正没画面（或重连中）时显示，暂停时不再压着圈。
- **nativeHls 守卫**：Chromium 对 HLS MIME 也返回 `"maybe"`，旧逻辑因此永远不加载 hls.js、直接走原生 `<video src="…m3u8">`。现在先按 `MediaSource` 加载 hls.js，只有没有 MSE / 模块加载失败或不支持时才退回原生；`hlsError` 的错误层与「重试」按钮恢复可达（保留 video，重试不用重新挂载）。
- **播放器音量**：喇叭改成独立按钮，点一下静音、再点恢复上一次音量；静音时滑杆归零，滑杆拖到 0 也算静音；静音只翻转 `muted`，不改元素音量，也不会暂停播放。
- **验证**：`node build/live-player-e2e.mjs` **21/21** 项通过（另有 1 项 SKIP：HeadlessChrome 158 的 `requestFullscreen()` 抛 `TypeError`，全屏断言在有头 Chrome 才执行）；`node build/player-mute-e2e.mjs` **8/8**；`node --test tests/*.test.mjs` **418/418**；后端 `test_backend_reliability` **21 OK**、`test_live_reconnect` **17 OK**。
- **部署**：`client.js`、`backend/app/capture.py`、`backend/app/routes/sessions.py` 已同步到安装副本（备份 `*.bak-20261210-192909` / `*.bak-20261211-092259`），本地引擎已重启（pid `3960 → 80068`），新路由实测在线。
- **观察项**：e2e 用例 D 在直播播了几十秒后自动跟读会把 00:06 滚出转写视口导致点击落空，现已改为先暂停 + `scrollIntoView` 再点；强制走 hls.js 的 e2e 环境同时补了 `/meetclip/app/client-hls.js` 静态路由。
- **发布**：已发布 GitHub Release [v0.9.29](https://github.com/dengluliang/dsh-meetclip/releases/tag/v0.9.29)（release id **477558877**、tag 指向提交 `ea9c2f9`、3 个资产；安装包 793,664 B、sha256 `d88ac49b…9e976`，包内 `client.js` sha256 `e5147b38…c9174` 与工作区一致，`latest.json` feed 已核对）。

## 0.9.28 批量加入链接自动去重：预读即标记，提交兜底跳过

发布日期：2026-12-09。

- **现象**：批次浮层「批量加入新链接」或视频表单一次贴一批链接时，已经加过的链接要等提交后才逐条报「已有相同链接」；如果整批都重复，还得点「仍然加入重复链接」二次确认，重复行一直留在输入框里，看起来像没提交成功。预读阶段还会为这些链接白发请求。
- **一个判定**：新增 `database.find_link_duplicate(normalized_url)`，预览和入队共用；同一条链接视频按平台归一化后只保留最早记录，任意状态都算「已添加过」（记录物理删除后可重新加入）。
- **预读即标记**：`POST /api/link-videos/preview` 返回 `existing`（原记录 `id/title/status`），视频表单把卡片改成虚线并标注「已在库中，自动跳过」，从提交列表排除；底部提示「已在库中 N 条」，整批都重复时主按钮禁用、提示「无需再加入」。
- **提交兜底跳过**：`POST /api/link-videos/batch` 对并发期间才出现的重复回 `{duplicate:true,skipped:true,existing}`，不再回 400，也不再接受 `allow_duplicate`（参数与「仍然加入重复链接」入口一起删除）；全部重复同样回 200 + `summary {added,skipped,failed,queue_full}`，重复行从输入框清掉，不占队列也不占批次号。Agent `meetclip_capture action=add_links` 同步返回 `summary` 和自动跳过说明。
- **验证**：`node --test tests/*.test.mjs` **413/413**（新增 `tests/link-batch.test.mjs` 3 条：计数口径、提交后留框行、预读排除）；`backend/tests/run-all.sh` **34 个文件全 PASS**（`test_link_video` 新增全重复/混合批次与预览 `existing` 两条）；`build/interaction-smoke.mjs`、`build/render-smoke.mjs`、`build/setup-smoke.mjs`、`build/config-journey-smoke.mjs`、`build/feishu-smoke.mjs` 均 PASS；无头 Chrome 核对 `build/batch-dedupe-preview-{mixed,all}.png`。
- **真机接口**：队列空闲后重启 8321 后端（pid 26234 → 37064），对库里已有的微博链接再提交 → **HTTP 200**、`results[0]` 带 `duplicate/skipped` 与 `existing.id=bc53823326d7`、`summary.skipped=1`，`/api/home` 记录总数保持 **70**（不再 400，也不新建记录、不占批次号）；同一 URL 调 `/api/link-videos/preview` → `existing.status=done`（0.8s）；带 `batch_id` 往已有批次追加同一链接同样 200/`skipped`，批次成员数保持 6、`total` 不变。
- **部署**：`client.js`、`client.settings.js`、`backend/app/database.py`、`backend/app/routes/link_videos.py`、`src/host/tools.js` 已同步到 `~/.dsh/profiles/desktop/node_modules/@meetclip/dsh-meetclip`，逐文件 SHA-256 一致；改前备份 `~/.dsh/meetclip/backups/dsh-meetclip-pre-dedupe-20261209-104923.tgz`。刷新 DSH 页面即加载新前端；Agent 工具结果里的 `summary` 随 DSH 重启生效。
- **发布**：已发布 GitHub Release [v0.9.28](https://github.com/dengluliang/dsh-meetclip/releases/tag/v0.9.28)（release id **474687526**、tag 指向提交 `91eb24e`、3 个资产；安装包 791,542 B、sha256 `e217a46f…92e51`，包内 `client.js` sha256 `e9cdea9a…a898` 与工作区一致，`latest.json` feed 已核对）。

## 0.9.27 前端尺度收口：字号/间距/层级 token 化、界面只留中文、设置面板按需加载

发布日期：2026-12-09。

- **现象**：同一套界面上「卡片正文」有的地方 11px、有的 11.5px、有的 12.5px，看起来忽大忽小；`z-index` 全站 30 个裸数字，没有名字也没有顺序，`toast` 盖住按钮、撤销条压住提示条这类层级 bug 只能靠记数字来躲；`i18n` 里备着 zh/en 两套字典，但 `localStorage['meetclip.locale']` 全仓没有写入点，`settings.language` 也没有读者——英文只会出现在手动改 localStorage 的情况下。
- **字号**：26 个取值 481 处 → **7 档 token**（`--mc-fs-2xs…2xl` = 10/11/12/13/15/18/24，中文正文 12px 起）；装饰性大数字 34/44/58/74 不参与归并，保留裸值。
- **间距**：`margin/padding/gap` 24 个数值 1204 处 → **6 个 token**（`--mc-sp-hair/1…5` = 2/4/8/12/16/24）；负间距（叠压、收紧）与 40px 以上的结构性偏移刻意保留，它们表达的是相对关系而不是尺度。
- **层级**：53 处 `z-index` 声明 → **6 层**（`base 0 / dock 30 / toast 40 / popover 50 / modal 60 / critical 70`），同层压盖用 `calc(var(--mc-z-*) + n)`；首页散落与卡包那套取值按约定**不动**。
- **界面只留中文**：删掉 en 字典（`i18n.js` 991 → 504 行，字典 465 键零重复），`translator()` 恒定返回中文；`locale.register` 仍注册 zh 到 `zh-CN/zh/en/en-US` 四个 id，宿主切英文时面板也是中文，而不会一半英文一半中文。首屏 -16.8 KiB。
- **records store**：新增 `client-src/lib/records-bus.js` 作为记录列表唯一事实来源——订阅数驱动轮询启停（无人看就停）、并发 `refreshRecords()` 合并成一次请求、「打开哪条记录」的意图落库而不是靠 Panel→RecordsBrowser 逐层传 prop；`RecordsBrowser` 不再自己 3 秒轮询，`Panel` 也不再持 `focus` 状态与 `nonce` 对账。
- **按需加载**：设置页 / 首次配置向导 / 备份（合计 166 KiB）拆成 `client.settings.js`，走 DSH 宿主的 package-local chunk 契约（`require.async('./client.settings.js')`，产物与 `client.js` 同目录，**不需要新增 Host 路由**）；首次打开设置才下载，顶栏「设置」指针一搭上就开始预取。首屏 `client.js` 849,747 → **734,775 B**（gzip 213 → 188 KiB），`client.settings.js` 170,488 B（gzip 42 KiB，其中 56.8 KiB 是与主入口重复的共享组件）。chunk 没到时弹层仍保留标题栏与「关闭设置」按钮，加载失败给可点的「重试」。
- **验证**：`node --test tests/*.test.mjs` **404/404**（新增 `client-chunks` 4 条：文件名符合宿主 `CLIENT_CHUNK` 正则、构建脚本/`package.json`/更新完整性检查四处清单不走散、产物注册头带 `chunk` 字段、无 `require.async` 时只 reject 不崩）；`render / interaction / setup / config-journey / feishu` 五个 smoke 全通过；遮挡几何校验 3/3；真实 E2E（真 Chrome + 真剪贴板 + 真后端 8321）**13/13**，新增场景「首屏 resource timeline 里 0 条 `client.settings.js` → 点设置后 1 条」。
- **部署**：本次只改 client（Host 仅 `update.js` 加了一行完整性检查），把 `client.js` + `client.settings.js` 同步到已安装副本后重载面板即可；若设置点开显示「界面没加载出来」，说明该副本缺 `client.settings.js`。

## 0.9.26 性能优化：SSE 增量渲染、首屏拆包与音频分片回收

发布日期：2026-12-08。

- **详情页增量渲染**：采集中的 `transcript_partial`、`transcript_chunk_done`、本地 `transcript`、进度、阶段、截图事件直接更新浏览器本地状态；稳定转写行复用对象引用，断线重连按事件游标续接，详情快照只保留 25 秒兜底刷新。
- **音频分片回收**：转写完成后删除对应的 done WAV；错误、取消和未完成分片继续保留，便于补转录。历史工作区中的 253 个 done 分片已清理，约释放 112 MiB；保留的 5 个 error 与 1 个 cancelled 分片不动。
- **首屏体积**：`client.js` 开启压缩；HLS 与二维码生成器拆为按需模块 `client-hls.js` / `client-qrcode.js`。首屏构建产物约从 2,307 KiB 降到 819 KiB，gzip 从 492 KiB 降到 213 KiB。
- **后端低成本优化**：复用 httpx 连接、缓存钥匙串读取、卡片同步改为写入防抖并保留 10 分钟兜底周期；卡片正文按需读取笔记，减少无效扫描。
- **验证**：Node 完整回归 373/373；Python 后端 33 个测试文件全部通过；云转写核心 33/33 通过；发布包包含三个客户端文件。

## 0.9.25 关于页升级改成显式确认：检查完不会一步安装，点「暂不升级」就不更新

发布日期：2026-11-26。

- **现象**：设置 → 会摘 → 关于里点「检查更新」查到新版本后，主按钮在同一位置从「检查更新」变成「点击升级」，没有「暂不升级」这个出口；用户没注意按钮变了、在原地再点一次就会下载安装，容易以为「检查完就直接更新了」。如果之前查过、页面打开时就带着已知更新，主按钮本身就是「点击升级」，也容易误触；页脚「自动更新会替换…」同样容易被读成自动更新。
- **检查与安装仍然彻底分开**：`POST /meetclip/app/update` 的 `check` 只有显式 `auto_install: true` 才顺带安装，`UpdateManager.startCheck()` 默认 `autoInstall: false`，客户端「检查更新」固定发 `auto_install: false`；下载安装必须走独立的 `install` 动作，本次没有放宽这条边界。
- **升级确认**（`client-src/lib/update.js` 新增 `upgradePrompt()`，`SettingsAbout.jsx` 渲染确认条）：查到新版本后状态行只写 **发现新版本 vX · 确认后才会下载安装**，下面出现一条确认：**发现新版本 vX，是否现在升级？** 两个按钮——**立即升级** / **暂不升级**。只有「立即升级」才开始下载；「暂不升级」不安装，状态行改成「已暂不升级 vX」，之后点「点击升级」会重新打开确认条，而不是直接安装。源码运行、更新任务进行中不弹确认。
- **文案**：页脚「自动更新会替换 DSH 里已安装的插件副本」改成「应用内升级会替换…」；README 与 `docs/UPDATE.md` 同步成确认条流程。
- **验证**：`node --test tests/*.test.mjs` **362/362**（新增 `upgradePrompt` 用例与确认条/源码断言）；用模拟 Host 驱动构建产物：检查 1 次、安装 0 次 → 点「暂不升级」安装 0 次 → 点「点击升级」只重开确认 → 点「立即升级」安装 1 次；`build/render-smoke.mjs`、`build/interaction-smoke.mjs` PASS；无头 Chrome 核对 `build/about-preview-upgrade-confirm.png`。
- **部署**：本次只改 client（以及文档/测试），Host 与后端未改；把 `client.js` 同步到本机 DSH 桌面 profile 的安装副本后刷新页面即可生效，不需要重启 DSH。已发布 GitHub Release [v0.9.25](https://github.com/dengluliang/dsh-meetclip/releases/tag/v0.9.25)（release id 458899371，tag 指向提交 `edfe745`，三个资产与 `latest.json` feed 均已核对；安装包 sha256 `df9d2268…430e`，包内 `client.js` sha256 `e5143a13…4a77`）。

## 0.9.24 直播断流自动续录：60 分钟取流地址过期、卡死、掉线都不再需要手动停/重录

发布日期：2026-11-25。

- **现象**：录小鹏科技日时直播流反复中断，一条 2.5 小时的发布会被切成 6 条记录（多段 1 小时以内），只能手动停止再重录，重启间隙丢了约 207 秒。
- **原因**：① B站取流地址带签名 `expires`，实测**约 60 分钟过期**，而代码只在开录时取一次地址；② ffmpeg 的 `-reconnect/-reconnect_streamed` 只在读错误时生效，半开连接/对端不推数据时进程既不退出也不报错，现有「20 秒未收到新数据」只提示不重启；③ CDN 踢连接、主播重推流会让流正常 EOF，同样被当成「直播结束」收尾；④ ffmpeg 进程内重连会留下时间戳毛刺（6e343a4ecec7 那段音频内容 1127 秒被压进 1019 秒容器）。
- **分段采集**（`backend/app/capture.py`）：每段写 `media.ts` / `media.partNN.ts`（续录为 `media.resumeNN.ts`），视频 ts 与音频采样都按 `_seg_base` 顺延，截图/转写时间轴连续；每段结束用 ffprobe 取真实容器时长作为下一段偏移，收尾 `-f concat -c copy` 无损拼成一个 `media.mp4`。拼接失败、分段损坏一律保留原始分段，不删数据；画质/编码中途变化时先转码对齐再拼。
- **四类中断**：
  - 到期前换段：解析取流 URL 的 `expires`，提前 3 分钟（最长 40 分钟）主动结束当前段、重新取流，录制不中断。
  - 卡死：保留 20 秒提示，**45 秒无新字节就主动结束该段并重连**（`live_stall_seconds` 可调），不再干等 ffmpeg。
  - 掉线/EOF：先 `check_bilibili_live` 确认还开播，再按 2/4/8/15/30 秒退避重连，连续 8 次失败才放弃并保留内容。
  - 手动：录制中点「立即重连」（`POST /api/sessions/{id}/reconnect`）不等退避马上换流；停止/出错后在详情页菜单点「继续录制」（`POST /api/sessions/{id}/resume`），新段接在已有媒体后面，结束自动拼接，不新建记录，断档时间写进笔记。
- **HLS**：重连时用 `append_list+discont_start+start_number` 接着写同一个 `live/index.m3u8`，边看边播的预览不断流；只有第一次才清空目录。
- **诊断**：每条记录写 `capture.log`（JSONL：分段起止、退出码、ffmpeg stderr 尾部、重连原因），下次断流可直接看原因，不再靠猜。
- **设置**：设置 → 会摘 → 发布会直播新增「断流自动续录」开关（默认开）；`live_stall_seconds`、`live_refresh_minutes` 可通过 `/api/settings` 调整，关掉即回到旧行为。
- **崩溃恢复**：`recover_interrupted()` 会把残留的 `media.ts` / `media.part*.ts` / `media.resume*.ts` 先拼再转 mp4。
- **历史碎片合并**：新增一次性脚本 `backend/tools/merge_live_records.py`（先 `--dry-run` 看方案，`--apply` 才写库并自动备份 `zhibo.db`）：按容器时长拼媒体、转写/截图/标记顺延，画质不一致的分段先转码；产出「完整版」记录，原始碎片保留并收进卡包。
- **顺带修好截图复制**：录发布会时右键截图选「复制图片」一直弹 `Failed to execute 'write' on 'Clipboard': Type image/jpeg not supported on write.`，图片进不了剪贴板；灯箱里的「复制图片」按钮同样失效。原因是截图按 JPEG 落盘（`shots/*.jpg`，`/api/files` 也按 `image/jpeg` 返回），而 Chromium 的异步剪贴板只收 `image/png`，旧代码把 `blob.type || 'image/png'` 原样塞进 `ClipboardItem`——`Content-Type` 缺失时更糟，会把声明成 PNG 的 JPEG 字节写进一张坏图。新增 `client-src/lib/clipboard-image.js`：写入前解码成位图（`createImageBitmap`，不支持时退回 `<img>` + objectURL）再用 canvas 重编码成 PNG，`ClipboardItem` 固定 `image/png`；本来就是 PNG 的原样写入，分辨率保持 1920×1080 原图。失败文案不再把 DOMException 原文弹给用户：格式不支持/转码失败都指向「下载图片」，权限或焦点问题提示先点一下页面。顺带两处：灯箱里 ⌘C 直接复制当前截图（现场「空格放大 → ⌘C → 粘进文档」），多选时右键原本写「复制 N 张图片」而实际复制的是链接，改成「复制 N 张截图的链接」。
- **验证**：新增 `backend/tests/test_live_reconnect.py` 15 项（取流地址过期解析、开播判断、两段续录偏移、关闭开关走旧行为、卡死阈值、URL 到期换段、拼接成功/缺段/坏段回退、续录拼接、force_reconnect）；`backend/tests/run-all.sh` **34 个文件全 PASS**；`node --test tests/*.test.mjs` **360/360**。截图复制另有一套：`tests/clipboard-image.test.mjs` 13 项（MIME 判定、PNG 直通、JPEG 转码与位图释放、写入条目、缺 API、三种失败文案、读取失败与空 URL）、`build/interaction-smoke.mjs` 用真渲染核对「右键复制 → 剪贴板条目是 `image/png` + 提示已复制截图」、`build/clipboard-check.mjs`（真 Chrome + CDP）确认旧写法报 `Type image/jpeg not supported on write.` 而新写法写入成功、回读系统剪贴板得到 `image/png`、PNG 签名与 1920×1080。
- **顺带修好链接视频「只下到预览图」转写失败**：竖屏微博视频配上设置里的「最高清晰度 720」时，`-f "bv*[height<=720]+ba/b[height<=720]"` 会因 height 是长边（1080×1920）把 540×960 / 720×1280 / 1080×1920 三档真视频全部过滤掉，唯一「height≤720」的候选是平台预览拼图 `scrubber_hd`（元数据 180×320，实为 540×9600 的 JPEG 雪碧图）；下载器随后用 `ffmpeg -c copy` 把这张图包成 mjpeg 的 `media.mp4`（0.04 秒、无音轨），转写抽音轨直接报 `Output file does not contain any stream`，而 meta 里 `has_audio` 写死为 true，界面只显示「部分完成」，坏文件还留在缓存里让「重试」永远跳过下载。修复：`_download_attempt` 改成先横屏按 height、再竖屏按 width 各兜一档并给 `b` 加 `[vcodec!=none]`（`b[height<=N]` 本身会匹配到图片格式），末尾再兜底一次真实清晰度；`_make_playable` 拒绝非视频容器；新增 `playable_media()` 在复用缓存和下载后校验音轨，坏缓存自动删除重下；`platform_errors` 增加 `preview_only` 分类给出「只下到平台预览图」的可执行文案。测试：`test_link_video.py` 新增 3 项（短边兜底选择器、预览图不被包成视频、无音轨缓存重下），56 项全过；`backend/tests/run-all.sh` 34 个文件仍全 PASS。
- **部署**：同步 `backend/app/`、`client.js` 到本机 DSH 桌面 profile 的安装副本并重启本地引擎；`client.js` 需刷新页面后生效。

## 0.9.23 链接卡片：首页「＋」不再只认飞书文档，公众号/网页也能读成卡片

发布日期：2026-11-19。

- **需求**：首页「＋ → 飞书文档」只能登记飞书文档；想存一篇公众号文章或普通网页时没有入口，只能把链接丢给 Agent，也拿不到标题、站点和正文快照。
- **入口**：「＋ → 飞书文档」升级成「＋ → 链接卡片」，提示「公众号文章、网页、飞书文档都能存成卡片」。表单仍是 650ms 防抖预读，预览卡显示类型、站点、作者、发布时间、正文长度与摘要，标题自动回填且可改；读不到正文时主按钮变成「生成链接卡片」，只存链接。
- **读取**（新增 `src/host/link-cards.js`）：Host 侧分类并读取，飞书文档仍复用 `doc-cards.js`（MCP → Open API → 仅链接）；公众号和普通网页直接抓 HTML（跟随跳转，15 秒超时、4 MB 上限、只允许 http(s) 且拦住 localhost/内网字面地址与带账号密码的链接、URL 最长 2000 字符）。
  - 解码按 `Content-Type` 的 charset，缺失时嗅探 `<meta charset>`，兼容 GBK/GB18030 老站点。
  - 元数据优先 og/twitter/meta author/description/article:published_time；公众号额外读 `#activity-name`、`#js_name`、`#publish_time` 和 `var ct` 里的发布时间。
  - 正文按 `#js_content`、`.rich_media_content`、`.mw-parser-output`、`article`、`main`、常见 article/post 容器依次找，用「文本长度 × (1 − 链接文字占比)」打分，避免选中导航；去掉脚本、样式、导航、页头页脚，`<h1>` 标题与前置作者块不重复进正文。
  - 小红书（`xiaohongshu.com` / `xhslink.com`）单独走移动 UA：桌面 UA 会被重定向到登录页；标题只取 `<title>` 第一段（`og:title` 会把整篇笔记拼进来），正文优先 `meta description`。粘贴分享文案时只保留其中的链接，不让整段文案占满输入框。
- **失败与降级**：401/403、429、5xx、超时、非 HTML、微信「环境异常」验证页都算环境性失败，自动落一张「仅链接」卡片并把原因写进预览与卡片；404/410、非法链接、内网地址直接报错，不落卡。公众号文章实测可读到标题、公众号名、发布时间和正文。旧 Host 还没重载时新前端会收到 405，表单直接提示「退出并重新打开 DSH」，不再显示含糊的「请求失败（HTTP 405）」。
- **飞书不变**：飞书文档仍走现有登录与 MCP 读取；只有 URL 是飞书文档时才显示「安装/登录飞书」面板，普通网页不再被飞书登录状态挡住。
- **卡片与数据**：`doc_cards` 新增 `meta TEXT`（站点/作者/发布时间/摘要，启动时自动迁移）；公众号记 `wechat`、网页记 `web`，token 是去掉 `#` 片段后 URL 的 sha1 前 16 位，同一链接重复添加只刷新同一张卡。卡片 Markdown 的「怎么用」按链接类型分支：飞书卡仍指向 `mcp__feishu__doc_read`，网页卡说明快照可能过期、需要最新内容时重新添加或打开原链接。首页墙/散落卡显示 `公众号 · 差评`、`网页 · example.com` 和摘要；`/api/home`、`/api/cards`、卡包成员、备份导出导入都带上 `site`/`excerpt`/`meta`，旧数据（无 meta）自动按空值显示。
- **Agent 工具**：`meetclip_capture` 新增 `add_link`（`add_doc` 保留为别名），描述改成任意链接；`link_only` 时工具会明确说明「只登记了链接，没有读到正文」；视频链接会额外提示用 `add_links`/`start_live` 才能转写。系统提示词同步改成「贴任意链接 → add_link」。
- **验证**：`node --test tests/*.test.mjs` **340/340**（新增 `tests/link-cards.test.mjs` 17 项：URL/内网拦截、分类、公众号与通用网页抽取、charset、跳转、体积上限、状态码降级、飞书委托、后端错误映射；`tests/host.test.mjs` 新增链接路由 1 项；`build/interaction-smoke.mjs` 的「＋ → 链接卡片」入口/预读/回填断言更新；`pack-member-menu` 文案改为「打开链接」）；`build/render-smoke.mjs` PASS。后端 `backend/tests/run-all.sh` **33 个文件全 PASS**（`test_cards_doc` 17 项，新增公众号/网页 meta、路由、私有地址、飞书会议纪要按网页登记）。真实页面抽查：两篇公众号文章（标题/公众号名/发布时间/正文均正确）、两篇真实小红书笔记（移动 UA 读到干净标题与正文；桌面 UA 会跳登录页）、少数派、维基百科、Apple、example.com；知乎 403 与未登录飞书纪要约降级成仅链接，伪造的小红书 404 链接直接报不存在。另用无头 Chrome 核对 `build/link-preview.png`（墙面三种链接卡）与 `build/link-form-preview.png`（公众号预读表单）。
- **部署**：`npm pack` + `rsync --checksum` 同步到本机 DSH 桌面 profile 的安装副本（版本 `0.9.23`，`client.js` sha256 `08b23de1…210f`），同步前旧版本备份为 `~/.dsh/meetclip/backups/dsh-meetclip-pre-0.9.23-20261119-093035.tgz`，旧 bundle 留 `client.js.bak-20261119-094415`；最终安装包 `dist/meetclip-dsh-meetclip-0.9.23.tgz`（sha256 `669c28ed…36c6a`）；解包后与安装副本逐文件核对一致。已发布 GitHub Release [v0.9.23](https://github.com/dengluliang/dsh-meetclip/releases/tag/v0.9.23)（release id 450775772，tag 指向提交 `cec69b3`，三个资产与 `latest.json` feed 均已核对）。本次 Host、`index.js` 与后端都有改动，**需要退出并重新打开 DSH**（只刷新页面会加载新前端但 Host 还没有 `/meetclip/app/link/*` 路由）；后端首次启动会自动给 `doc_cards` 加 `meta` 列，现有 3 张飞书卡不受影响。

## 0.9.22 卡包浮层里右键卡片也能「基于此卡片提问」

发布日期：2026-11-18。

- **现象**：卡包展开后，成员卡上的右键被浮层统一吞掉（`onContextMenuCapture` 只 `preventDefault`/`stopPropagation`），从卡包里看到一张想问 Agent 的卡，只能先关掉卡包、回墙面再右键。
- **右键菜单**：卡包浮层的成员行把右键交给首页同一套 `ContextMenu` 渲染（新增 `onOpenMenu` 透传），菜单项由纯函数 `client-src/components/home/pack-member-menu.js` 生成：
  - **基于此卡片提问**：和首页一样新开 Agent 会话，只把结构化 @ 引用放进输入框，不自动发送；
  - **打开记录 / 打开批次 / 打开文档**：只有可打开的成员类型才有，文案随类型变化；
  - **移出卡包**：排在最后，提示「不删除记录」。
- **保存顺序**：从菜单提问/打开/移出前，先提交正在编辑的卡包名（复用标题提交逻辑），不会把刚改的名字丢掉；正在移出成员或保存排序时只锁住会改动卡包的两项，仍然可以提问。
- **Esc 行为**：右键菜单是最顶层，按 Esc 时 `ContextMenu` 自己 `stopPropagation`，卡包浮层再按 `menuOpen` 守一道——只收起菜单，不会把整个卡包一起关掉。
- **兜底**：卡包成员如果还没出现在当前信息流分页里（浮层里显示的是 `FallbackCard`），右键照样能提问——提问只依赖成员的 `type`/`id`，不要求首页已经加载到那条记录。
- **验证**：`node --test tests/*.test.mjs` **317/317**（新增 `tests/pack-member-menu.test.mjs` 5 项：首项提问、按类型给打开文案、移出提示、保存中只锁改动项、空成员）；`node build/interaction-smoke.mjs` PASS（新增一段真渲染：右键卡包成员 → 菜单出现 → 点「基于此卡片提问」→ Agent 草稿带 @ 引用、不自动发送、卡包浮层保持打开）；另用无头 Chrome（CDP）在散落预览页真按右键：菜单贴着光标、位于浮层之上、三项齐全；Esc 后菜单消失而浮层还在；再点「移出卡包」后成员 4→3、浮层不关。
- **部署**：`client.js` 已重新构建并同步到本机 DSH 桌面 profile 的安装副本（同步件 sha256 `cb5a7244…370a`，同步前旧 bundle 备份为 `client.js.bak-20261118-140156`）；刷新 DSH 页面即可生效，Host 与后端本次无改动。

### 同一版：卡包正面改成封面（2026-11-18）

- **问题**：卡包外壳是「最上面一张真实成员卡 + 底部一枚 10.5px 玻璃胶囊」。包名比卡内的成员标题（12.5px）还小，胶囊又压在成员摘要上；几张卡包并排时第一眼读到的是卡名，找包只能逐个点开看。
- **新正面**：`PackCard.jsx` 删掉 7 套成员卡正面（会话 / 便利签 / 标记 / 文档 / 图片 / 批次 / 兜底），改成 `CoverFace`；纯逻辑抽到 `client-src/components/home/pack-cover-model.js`，和 `pack-model.js` 一样不碰 React。
  - 包名 **17.5px / 600、最多两行**，是正面上唯一的大字；左上「卡包」胶囊（标题本身以「卡包」开头时不重复）、右上张数、含进行中卡片时补一个橙点。
  - 第二行 **类型构成**：`2 视频 · 1 会议 · 1 直播`（按数量取前三类），第三行 `11/16 更新`。
  - 底部 **38px 满幅底片条**：≤4 张一格一人，会话卡用真实封面，标记/便利签/待办/文档/批次用类型色块 + 引号/横线/行纹理；>4 张时留前三格 + `+N`。底片条 `aria-hidden`，不干扰读屏。
  - **主题色**取第一个成员的类型（直播红 / 视频橙 / 会议紫 / 标记紫 / 便签黄 / 待办蓝）：封面右上角一抹同色洗、「卡包」胶囊同色，深色主题换深色渐变并提亮胶囊文字。
- **没动的**：卡包仍是 272×208、仍作为一张顶层卡参与散落避让；背后两张成员卡继续错位露边；空卡包保留虚线「把卡片拖到这里」；点击打开、右键菜单、拖卡入包、浮层、改名、排序的交互与接口完全未改。
- **验证**：`node --test tests/*.test.mjs` **322/322**（新增 `tests/pack-cover-model.test.mjs` 5 项：成员标签、主题色、构成排序取前三、更新时间、底片条 4 格/+N 与张数不一致；`tests/style.test.mjs` 的卡包断言从玻璃胶囊换成封面：17.5px 标题、38px 底片条、封面用主题抬升层、深色底片渐变）；`node build/interaction-smoke.mjs` PASS（计数、拖卡入包、浮层、右键菜单全照旧；`packText` 改成按渲染实例取文本，因为正面已经是组件）；`build/scatter-preview.jsx` 的 mock 增加 6 张混合包与空卡包，`--packs / --packs-feed / --packs-dark` 分别产出 `build/pack-preview.png`、`build/pack-preview-feed.png`、`build/pack-preview-dark.png`，核对散落、信息流、深色三种形态。
- **部署**：`client.js` 重新构建（sha256 `d5ebf4c4…8884b`）并整包同步到本机 DSH 桌面 profile 的安装副本，把 0.9.22 的右键提问与这次的封面一起带上；同步前旧 bundle 备份为 `client.js.bak-20261118-140947`。Host 与后端本次无改动，刷新 DSH 页面即可生效。

## 0.9.21 飞书 MCP 改本地安装：不需要 npx，也不需要装 Node.js

发布日期：2026-11-18。

- **现象/根因**：全新 Mac 上「设置 → 飞书 → 安装并连接」要求机器上已有 Node.js 20+ 与 npx——安装、版本探测、登录全都拼 `npx -y --registry=… <包>@<版本>`，而 DSH 自带的 node 运行时（`Resources/runtime/bin/node`，实际是 `ELECTRON_RUN_AS_NODE` 的 Electron 24）与自带 pnpm 11.28.5 完全没被用上。新电脑没有 Node，界面只能显示「需要 Node.js 20+」，用户得自己跑 nodejs.org 下载安装。
- **本地安装**（新增 `src/host/feishu-local.js`）：安装链改成「node 运行时（系统 node → DSH 自带 Electron 当 node 用）→ 包管理器（config `feishuPnpm` → DSH 自带 pnpm → PATH 上的 pnpm/npm）→ 把 `<feishuPackage>@<版本>` 连同依赖装进 `~/.dsh/meetclip/feishu-mcp/` → 生成 `run.sh`（固化 node 路径、入口 JS、`ELECTRON_RUN_AS_NODE=1`）→ 用 `run.sh` 当 MCP 的 `command`、`args: []`」。全程不调用 npx、不写 `~/.npmrc`、不要求机器上有 Node。
- **版本解析也不再用 npx**：本地模式直接读 registry 的 packument（`dist-tags.latest`，scoped 包名按 `%2F` 编码），拿不到才退回 npx；启动入口从装好的 `package.json` 的 `bin`（字符串 / 对象 / 兜底 `main`）解析。
- **登录/退出/检测同源**：`login`、`logout`、`setup`、`probe` 在本地模式走 `node <入口> <子命令>`，与 npx 模式共用原有的日志、授权链接与取消逻辑；连接测试直接跑 `run.sh`，与 DSH 之后拉起的完全同一条路径。
- **降级与兼容**：config `feishuMode: npx` 保留旧行为；本地安装失败且机器上确有 npx 时自动降级，并在日志里说明原因。`feishuNode` / `feishuPnpm` 可指定绝对路径。
- **界面**：设置页、首次引导第 3 步、登录账号卡片的「需要 Node.js 20+ / 没有找到 npx」判断统一换成后端给的 `runtime.ready`；本地模式显示「内置运行时 24.x · 本地副本 vX · 不需要 npx」，装不上时只提示「运行环境不可用」并给重试。
- **验证**：真机两条链路都跑通——①系统 npm 接管：`npm install --prefix …` 14 秒装完，探测 52 个工具；②DSH 自带 pnpm（`/Applications/DeepSeek Harness.app/…/pnpm.cjs`）+ Electron 当 node：装出 71 MB 依赖树，`run.sh` 探测 52 个工具。`node --test tests/*.test.mjs` **312/312**（新增 `tests/feishu-local.test.mjs` 9 项：包名编码、版本挑选、`bin` 三种写法、启动器内容、resources 反推、包管理器优先级、缺包管理器时降级、假 pnpm 端到端 + 真连 MCP、manager 本地安装全流程）。
- **部署**：`client.js`、Host 已同步安装副本（同步前留 `~/.dsh/meetclip/backups/dsh-meetclip-pre-0.9.21-*.tgz`）。已有 npx 条目可在「设置 → 飞书 → 更多 → 重新安装」换成本地启动器，写入前照例备份 `cordis.patch.yml`。

## 0.9.20 新电脑一键装好：不再需要 Python / Homebrew，也不依赖 GitHub

发布日期：2026-11-18。

- **现象**（同事新 Mac 截图）：首次「一键安装并配置」直接红框失败——`=== 2026-11-17T10:58:06Z create-env ===` / `❌ 未找到 Python 3.10+，也没有 uv。请安装 uv 或 Homebrew python@3.12 后重试`。按提示去补 Homebrew 后，采集组件又在终端里自己弹 Homebrew 安装脚本，卡在 `Error in the HTTP2 framing layer` / `Failed to connect to github.com port 443 after 75004 ms`，并且提示 macOS 14.7 已不受 Homebrew 支持。新机器的特点是：没有 Python、没有 uv、没有 brew、连不上 GitHub——旧流程的三个前提同时不成立。
- **根因**：① `src/host/setup.js` 只在系统上找 ≥3.10 的 Python 或 uv，找不到就直接抛错，把「下载运行环境」这件事推给用户；② `backend/app/deps.py` 只会 `brew install yt-dlp ffmpeg`，没有 brew 就 `osascript` 弹一个终端去装 Homebrew，失败面全暴露给用户。
- **运行环境自举**（新增 `src/host/bootstrap.js`，`setup.js` 改为调用它）：create-env 变成三级自洽链路——系统 uv → 从 PyPI 镜像取 `uv` 的 wheel 并解出二进制（~17 MB，不需要先有 Python）→ npmmirror 的 `python-build-standalone` 下独立 CPython 3.12（~16 MB）→ 系统 ≥3.10 的 Python。venv 与后端依赖按「清华 PyPI → 阿里云 → 官方 PyPI」依次重试。全程不需要用户开终端、不需要管理员密码、不写系统目录；下载有百分比进度（引导页日志逐行可见），子进程带超时，取消会杀掉子进程并清理半成品。
- **采集组件直下**（`backend/app/deps.py` 重写）：`yt-dlp` 直接复用 requirements 已装进独立环境的 console script，软链到 `~/.dsh/meetclip/bin/`（零下载；该目录是后端 `PATH` 第一位、也是 `ZHIBO_BIN_DIR`）；`ffmpeg`/`ffprobe` 从静态构建镜像下（osxexperts → GitHub 代理 → PyPI 的 imageio-ffmpeg wheel 兜底），装完跑 `-version` 自检并逐个源降级。Homebrew 只在机器上**已经**装了 brew 时才兜底，不再弹终端替用户装 Homebrew。
- **镜像可配**：新增 meetclip config `pypiMirror` / `pythonMirror` / `ffmpegMirror`（或同名 `MEETCLIP_*_MIRROR` 环境变量），主机侧自举与后端安装读同一份；内网部署不用改代码。后端原先自建 env，镜像变量由 `backend.js` 显式透传。
- **文案**：首次引导第 2 步改成「自动下载运行环境与采集组件（不需要预装 Python、Homebrew）」，安装说明页注明走清华 PyPI / npmmirror；首页「采集组件缺失」卡片写明「一键下载（国内镜像，无需 Homebrew）」。
- **验证**：真机端到端模拟全新 Mac（临时 `HOME` + 精简 `PATH`，看不到 `~/bin/uv` 与 Homebrew）：`uv 0.13.9` 由清华镜像取得、`CPython 3.12.16` 由 npmmirror 取得、依赖装完 **145.7 s**、`import fastapi, yt_dlp` 通过；随后按真实线程流程跑 `deps.start()`，`ffmpeg 7.0` / `ffprobe 7.0` / `yt-dlp 2026.08.19` 落到 `bin/` 并能跑出版本号。前端 `node --test tests/*.test.mjs` **303/303**（新增 `tests/bootstrap.test.mjs` 8 项：wheel 挑选与相对链接解析、架构过滤、版本比较、standalone 资产挑选、release 排序、镜像覆盖、wheel 内二进制定位）；后端 `backend/tests/run-all.sh` **33 个文件全 PASS**（新增 `backend/tests/test_deps_install.py` 13 项：源顺序与架构、环境变量覆盖、zip/gz 解包、版本自检、yt-dlp 软链、逐源降级、全失败报错）。
- **部署**：0.9.20 的 `client.js`、Host 与后端已同步进本机 DSH 桌面 profile 的安装副本（`npm pack` + `rsync -a --delete --checksum`，`diff -r` 一致），同步前留 `~/.dsh/meetclip/backups/dsh-meetclip-pre-0.9.20-20261118-105055.tgz`。Host 与 `client.js` 需重启 DSH 生效，新的 `deps.py` 随引擎重启加载。

## 0.9.19 转写默认用中文，不再把中文听成外文

发布日期：2026-11-16。

- **现象**（用户截图）：B 站视频「小米澎湃OS 4---脱胎换骨」明明是中文口播，转写出来整篇是阿拉伯文；重新添加同类中文视频也经常落到外文轨。会议/链接没有单独选语种时，云端 ASR 也会按「自动识别」判成外语。
- **根因**：① B 站把 `ai-zh` 和它的机器翻译 `ai-en / ai-ja / ai-ar / …` 全部塞进 `subtitles`，却不告诉哪条是原声；多轨且没有默认轨时，任务按候选排序取第一条，字母序正好是 `ar`，于是把阿拉伯语翻译当成了转写。② 链接视频入队时完全没有语种提示，转写参数为空，云端 ASR 走 `auto`；片头几十秒的自动检测很容易判错。③ 云端转写完成后不回写 `language`，字幕残留的 `ar` 会一直挂在记录信息里。
- **默认语种**：新增应用设置 `asr_language`，默认 **中文**。设置 → 模型 →「语音转文字」里新增「默认语种」（自动识别 / 中文 / 英文…，只列当前引擎支持的项），保存后新任务立即生效。没有单独选语种的链接视频、批量导入和直播都按它转写；会议导入表单、补转录弹窗的初始值也改成它，单条仍可改。
- **明确区分「自动」**：语种列表里的「自动识别」改用 `auto` 标识（历史空值仍兼容），只有显式选 `auto` 才会自动检测；空值/缺省一律跟随默认语种，不再被自动检测悄悄改写成外语。`meetclip_capture.import_meeting` 的 `language` 参数同步更新说明（空 = 默认语种，`auto` = 自动识别）。
- **字幕轨兜底**：原始语种未知且多轨并存时，优先选默认语种对应的轨（默认中文，例如 B 站 `ai-zh`），选不到对应语种才交回界面让用户选择；能确定原声语种时仍以原声为准。
- **信息一致性**：云端/local 转写完成后用实际语种覆盖记录里的 `language`，并清掉从字幕模式遗留的 `subtitle_language / subtitle_source_language / subtitle_track_id`，不再出现「中文转写 + 语种 ar」。
- **验证**：后端 `backend/tests/run-all.sh` **32 个文件全 PASS**（新增 `test_asr_language.py` 10 项：默认值/短代码归一、设置改默认与非法值、空提示跟随默认、`auto` 保留、会议入队参数、链接记录语种、B 站多轨优先中文、外语轨仍要求选择、云端任务回写语种并清残留）；前端 `node --test tests/*.test.mjs` **295/295**（新增 `language.test.mjs` 2 项）；用资料库里 3 条真实的 B 站 `metadata.json` 复核，默认轨都从 `ar:automatic` 变成 `zh:automatic`。
- **部署**：0.9.19 的 `client.js`、Host 与后端已同步进本机 DSH 桌面 profile 的安装副本，本地引擎已重启；页面脚本需刷新 DSH 页面生效。

## 0.9.18 备份与迁移：按卡片选择导出，导入给另一份资料库

发布日期：2026-11-16。

- **新功能：设置 → 备份**。把选中的卡片打包成一个 zip，交给另一台电脑（或另一个人）导入。按卡片选择：记录、卡包（卡片组）、便利签、标记、图片、飞书文档、批次视频都能单独勾选，也能全选、按类型全选、按标题搜索；卡包行会展开成员。选中卡包/批次/标记时，依赖的记录与卡片自动带全。
- **导出**：默认不含视频/音频（体积小），勾选后连同 `media_path`、封面、截图、图片一起带走；正在采集/排队中的记录导出当前内容并跳过媒体，清单里留 warning。导出目录默认 `<资料库>/备份/`，可更改；后台线程打包、流式写 zip、显示阶段/百分比/已写字节、可取消，完成后显示路径、大小与 SHA-256，可「在 Finder 中显示」。`asr_chunks/`、`source/`、`export/` 等中间产物不进包；不含账号 Cookie、模型 Key、`settings.json` 与本机路径。
- **导入**：先「读取」备份清单（来源资料空间、时间、版本、各类型数量、媒体体积、已导入数量、warning），确认后才写库。记录、便利签、图片、卡包一律分配新标识；mark 是自增 id，建立旧→新映射，卡包成员、批次 id、标记引用同步重映射；文档卡按 `doc_type:token` 去重，已存在时保留现有正文快照。未完成状态归一为终态（有转写 `done`、没有 `cancelled`），不会卡在「处理中」。导入后调用幂等的 `cards.sync_cards()` 重建 @ 卡片，并通过 `status-bus` 让首页立即刷新。
- **去重**：新增 `backup_import_items(archive_id,item_type,item_id,target_id)` 表。同一份备份重复导入默认全部跳过；取消「跳过已导入的卡片」可再存一份。跨资料空间导入只写当前激活空间。
- **一致性**：先落文件、再单事务写库；失败/取消删除本次新建的目录与图片，数据库不留半条记录；启动时清理上次异常中断留下的导入目录（只删带 `.backup-import` 标记且库里没有记录的目录）。有备份任务在跑时切换资料空间会像采集一样要求确认，确认后先取消任务再切。
- **安全**：zip 条目 ≤ 50,000、单条目解压 ≤ 20 GB、总解压 ≤ 100 GB、压缩比异常拒绝；条目名拒绝绝对路径 / `..` / 反斜杠 / 控制字符；`format_version > 1` 明确提示先升级；导入只用数据库派生的安全文件名取文件，不把 zip 条目名拼到磁盘路径。
- **预览与文档**：新增 `build/backup-preview.*`（真实 `SettingsBackup` + mock 后端，深/浅色与导出中/导入中/完成四态），截图见 `docs/assets/backup-preview.png`；新增 [docs/BACKUP.md](docs/BACKUP.md)，README、架构与功能对照同步更新。
- **部署**：0.9.18 的 `client.js`、Host 与后端已同步进本机 DSH 桌面 profile 的安装副本（同步前留 `~/.dsh/meetclip/backups/dsh-meetclip-pre-0.9.18-*.tgz`）；本地引擎已重启并在真实资料库上完成一次导出/读取冒烟。Host 改动与页面脚本需重启 DSH / 刷新页面生效。
- **验证**：后端 `backend/tests/run-all.sh` **31 个文件全 PASS**（新增 `test_backup.py` 13 项：目录/往返 id 重映射/卡包与批次/文档去重/媒体选项/二次导入跳过/状态归一/坏包与 zip-slip 拒绝/失败回滚）；前端 `node --test tests/*.test.mjs` **293/293**（新增 `backup-client.test.mjs` 7 项、Host 备份选择框与 `revealPath` 2 项、备份任务切库保护 1 项）；`render-smoke`、`interaction-smoke` PASS。真实资料库冒烟：从 18 条记录里导出一个卡包（3 条记录 / 736 行转写 / 2 篇文档，169 KB），导入空资料库后首页得到 3 条记录 + 1 个卡包（成员 3 记录 + 2 文档）+ 文档卡正文；再次导入显示 3 条记录/2 篇文档/1 个卡包全部跳过。

## 0.9.17 解压安装的副本也能在应用内升级

发布日期：2026-11-16。

- **现象**（同事截图）：检查更新能查到 v0.9.16，但主按钮仍然是「检查更新」，右下角只有一行「当前从源码目录运行，自动更新已停用；请用 git pull 更新后重启」，`可回退版本`也写着「源码运行时没有升级备份」。他的安装位置是 `/Users/kael/Downloads/package`——把发布包解压到任意目录再指给 DSH 的那种装法。
- **根因**：`UpdateManager.targetInfo()` 只把路径以 `/node_modules/@meetclip/dsh-meetclip` 结尾的目录当成「安装副本」，其余一律当「源码运行」，于是解压安装的副本被当成 git 工作区：不显示「点击升级」、`startInstall` 直接 409 `target-source`、回退也被拒。
- **修复**：改成看目录形状——除 node_modules 安装路径外，目录里带 `client-src/`、`build/`、`.git/` 之一才算源码工作区（这三样都不在发布包的 `files` 里），其余只要能写就按安装副本处理。解压安装的副本因此重新拿到「点击升级」、能回退，升级时照旧把旧目录改名成 `package.update-bak-<版本>-<时间戳>-<序号>` 留在原地。
- **升级路径**：真正的源码工作区行为不变（仍然提示 `git pull`，不覆盖工作区）；`~/.dsh/profiles/.../node_modules/@meetclip/dsh-meetclip` 照旧。
- **验证**：`tests/update-host.test.mjs` 新增「解压安装目录是安装目标」用例（`kind=installed`、可回退、走真实下载+校验+替换把 0.9.14 换成 0.9.15 并留下 `package.update-bak-0.9.14`），并把两条源码用例改成带 `client-src/` 的真实工作区形状；`tests/update-host.test.mjs` **23/23**、前端 `node --test tests/*.test.mjs` **283/283**、`render-smoke`/`interaction-smoke` 通过。

## 0.9.16 队列满时先把能加的加进去，其余留在输入框

发布日期：2026-11-16。

- **现象**（同事截图）：墙上已经有一批在下载时，再在视频面板里贴一批新链接点「加入队列」，只出现一行灰色的「队列还可添加 32 条链接」，一条都进不了等待队列；再点还是同一句，看起来像按钮点不动。
- **根因**：`POST /api/link-videos/batch` 在写库前先算 `remaining = 50 − 活跃链接任务数`，只要这一批比剩余名额多就整批 `raise HTTPException(409)`；前端把 409 原文当普通错误显示，既没说贴了几条，也没说哪些能进。
- **修复**：容量判断改成逐条——能加的照常建记录、进等待队列、聚成批次卡；加不下的按行返回 `queue_full` 与「队列已满（上限 50 条），这条先没加入；等前面的处理完再贴一次」，输入框保留这些链接，处理完直接再提交。整批都加不下时仍回 400 + 逐行结果，界面照常按行说明，不会把整批退回去。
- **前端**：结果汇总多一句「队列已满的链接留在输入框里，等前面的处理完再提交一次」（`new.queueFullHint`，中英双语）。
- **验证**：`backend/tests/test_link_video.py` 新增两条（上限压到 3 条：先排 2 条、再贴 2 条 → 1 条入队 + 1 条 `queue_full`，且不留孤儿会话；队列全满 → 400 + 逐行原因、一条都不建），`test_link_video` 53/53、后端 30 个测试文件全 PASS；`build/interaction-smoke.mjs` 新增「1 条成功 + 1 条队列满」断言（汇总「已加入 1 条」、逐行「队列已满」、提示语、失败链接留在输入框），前端 282/282、`render-smoke` 通过。

## 0.9.15 配置与登录旅程：模型不再死锁，账号集中到面板设置

发布日期：2026-11-16。

- **模型配置死锁**：设置 → 模型原先「API Key 在最上面、地址在下面」；全新环境拉清单要求先保存地址，保存地址又要求先有模型 ID，而模型下拉依赖地址和 Key。现在三处（设置页、首页配置进度、首次引导）统一为「地址 + Key → 连接并获取模型 → 选语音/文字 → 一次保存并测试」，保存时同时写入地址、模型和 Key，不再有先后依赖；自定义 API 仍收在高级里。
- **设置入口与账号中心**：顶栏新增「设置」和「？」。设置以覆盖层打开，底层采集表单不卸载；新增「账号」页，B 站扫码、抖音三步登录、飞书状态集中一处。直播/视频设置页只保留画质、灵敏度和通用 Cookie 开关。
- **登录闭环**：B 站扫码得到的 Cookie 现在也进入视频链接的 yt-dlp 尝试链（匿名 → B 站 Cookie → 浏览器登录态），只对 bilibili 生效；视频失败时就地展开二维码/抖音登录卡，登录完成自动重试。
- **错误可执行**：链接预览和任务失败返回 `status/code/message/action/detail`；B 站会员/风控、抖音 Cookie、浏览器权限、链接无效和网络问题都有中文建议，原始错误折叠到「技术详情」。`link_jobs.error_code` 新增 `login_required`，记录详情也能直接登录后重试。
- **飞书说真话**：区分「登录会话有效」与「access token 当前可用」；access 过期且 MCP 未载入时显示「登录待刷新」。新增「验证读取一篇文档」；账号卡和 DocCardForm 登录成功后自动重试一次。Host 在成功读文档后记录 `lastDocReadAt`；`feishu_token_expired` 不再误报「未登录」。Agent 的 `meetclip_capture` 新增 `add_doc`，首页对话框保持现状也能把飞书链接登记成卡片。
- **首次引导**：装到一半刷新会接回后台任务；第 2 步可返回/取消安装，存储不可写可一键打开完全磁盘访问；完成页列四项就绪状态和修复入口、可选账号、四条「现在试一次」。
- **权限与恢复**：新增 macOS 完全磁盘访问跳转；设置 → 关于（仅面板内设置）可重新运行配置向导。
- **修复**：`CaptureInline` 在展开时按「面板顶端 → 首页底部（再避开底部工具条）」实测可用高度并写进 `maxHeight`（200–660px，`transform` 缩放会换算回 CSS 像素），面板内部照旧滚动，操作行恒在可视区内；`resize` 与 `ResizeObserver` 重算，窄屏贴底浮层不受影响。信息流模式同样受益——面板不再压到底部工具条上。
- **不只是续加**：已经有一张正在下载的批次卡时，在同一个面板里直接新开一批同样会卡在「加入队列」（新链接进不了等待队列），同一处裁切导致的；修复后两轮都能提交，新批次照旧排队、正在下载的那张不受影响。
- **验证**：前端单测 282/282；后端 30 个测试文件全部 PASS（含新增 `test_platform_errors`）；`interaction-smoke`、重写的 `setup-smoke`/`feishu-smoke`、新增 `config-journey-smoke` 全 PASS。新增 `build/journey-preview.*` 与 `build/journey-shots.mjs`，输出 17 组前后对比图到 `build/journey-shots/`。内联面板裁切另加 `build/capture-clip-preview.*`（真实首页 + `elementFromPoint` 命中判定，`?old=1` 可复现修复前）：无头 Chrome 6 种窗口 × 散落/信息流全部 `reachable=true`，对比图 `build/capture-clip-before.png` / `capture-clip-after.png`。

## 0.9.14 检查更新只查版本，状态行改问「是否升级最新的 vX」

发布日期：2026-11-11。

- **现象**：查到新版本后只有按钮悄悄换成「点击升级」，状态行还写着「已安装 v0.9.12」。装好一版还没重启、同时又有更新时（运行 0.9.11 / 磁盘 0.9.12 / 最新 0.9.13）最明显：这行只剩「已安装 v0.9.12」，看不出还有一个能升的版本；也有用户反馈点「检查更新」就像直接开始下载安装了。
- **状态行改问一句**：`updateSummary()` 把「有可升级版本」排到「待重启」前面，文案改成 **是否升级最新的 v0.9.13**，回答方式就是同一位置的「点击升级」；确实没有可升级版本时才回到「已安装 vX」/「已是最新版本 vX」。没有新版本时主按钮始终是「检查更新」。
- **检查与安装彻底分开**：`POST /meetclip/app/update` 的 `check` 只有显式 `"auto_install": true` 才顺带安装，`UpdateManager.startCheck()` 默认 `autoInstall: false`；客户端「检查更新」固定发 `auto_install: false`，下载安装必须再点一次「点击升级」（独立的 `install` 动作）。
- **源码运行**：仍只提示新版本号与 `git pull`，不出现「点击升级」。
- **预览**：`build/about-preview.jsx` 新增 `update-ready-restart` 状态（复现截图里的 0.9.11 / 0.9.12 / 0.9.13），截图见 `build/about-preview-update-ready-restart.png`。
- **验证**：更新相关用例 48/48（新增「默认 check 不安装」「只有显式 true 才安装」「待重启同时有更新仍先问是否升级」「源码运行不出现点击升级」「检查更新固定 auto_install: false」5 项），前端全套 `node --test tests/*.test.mjs` **275/275** 通过；无头 Chrome 复核三态（待升级 / 已是最新 / 待重启+待升级）文案与按钮。

## 0.9.13 结论和待办的序号、勾选框对齐到同一条标记列

发布日期：2026-11-11。

- **现象**：会议模板的「结论和待办」把两条列表并进同一节后，编号结论与勾选待办的正文左边缘差 4px；正文对齐之后，序号和勾选框仍不在一条光轴上——数字贴着标记列左边，方框占满 12px 且靠左，水平中心差 2.5px、垂直又差 1px；两块之间还没有分组间距，读起来像一条列表在中途换了标记。
- **根因**：两条列表各写死一套标记宽度（序号 `flex: 0 0 16px` + `gap: 8px`，勾选框 `width: 12px` + `gap: 8px`），正文因此落在 24px / 20px 两列；两个标记的垂直基准也不同（数字按 13px 正文的基线排，方框按顶边 + 3px 排）。
- **修复**：`.mc-minutes-list` 声明 `--mc-marker: 16px`（列宽）与 `--mc-row: 20.8px`（列高 = 13px × 1.6 行高）；序号 `flex: 0 0 var(--mc-marker)` + `height: var(--mc-row)` + flex 居中，勾选框 `flex: 0 0 12px` + `margin: calc((var(--mc-row) - 12px) / 2) 2px 0`。两条列表正文同起 24px，数字与方框的水平中心、垂直中心都落在同一条中线上；两位序号（第 10 条）仍居中在列内。
- **分组**：`.mc-minutes-conclusions + .mc-minutes-todos` 加 10px 上间距（条目间距 6px + 10px = 16px），结论块和待办块不再连成一条列表；待办单独成节（视频 / 直播模板）时相邻选择器不生效，不留悬空间距。
- **预览与测试**：新增 `build/outcomes-preview.{jsx,html}` + `build/build-outcomes-preview.mjs` + `build/outcomes-preview-shot.mjs`（真实 `MinutesView` + 真实样式；`--metrics` 量列、`--stress` 补两位序号与长待办、`--done` 核对打勾划线）；`tests/style.test.mjs` 新增 2 项，守住「列宽相等 / 列高等于行高 / 标记居中 / 待办前间距大于条目间距」。前端 `node --test tests/*.test.mjs` **270/270** 通过。
- **像素复核**：正文列 40 / 36 → 统一 40；序号与勾选框的中心差 2.5px（水平）/ 1px（垂直）→ ≤ 0.5px（无头 Chrome，见 `build/outcomes-align-compare.png`、`build/outcomes-axis-compare.png`）。

> 上一节 0.9.12 的「信息流翻到底」修复包含在本版本中。

## 0.9.12 信息流翻到底后不再来回闪

发布日期：2026-11-11。

- **现象**：信息流（含带批次卡的列表）滑到底部时，页脚文字在「正在加载…」和「继续下滑」之间高速来回切换，一直不停。
- **根因**：翻页没有「到底」状态。最后一页返回空数据后，`more` 从 `true` 变回 `false`，观察器 effect 因为依赖 `more` 重新挂载；`IntersectionObserver.observe()` 会立刻回调一次当前相交状态，于是又发一次翻页请求。请求很快返回空页，状态再翻转一次——形成「请求 → 翻转 → 重新观察 → 再请求」的死循环。游标用 `items.length` 推进，一旦后端因排序抖动返回重复卡片，游标就永远停在原地，同样会打转。
- **修复**：新增 `client-src/lib/feed-paging.js` 收口分页判定——短页（条数少于 60）或整页都是已有卡片即视为到底；游标改为按后端返回条数推进；`loadMore` 增加「正在请求 / 已到底 / 上次失败未重试」三道闸，页脚进入终态（「没有更多了」）后不再触发任何请求，首屏重载时用世代号作废进行中的旧响应。
- **顺带**：翻页失败不再静默弹 toast 后无限自动重试，页脚显示「加载失败，点击重试」；页脚统一为固定高度，两个状态的文字切换不会带动布局跳动。
- **验证**：新增 `node build/feed-paging-repro.mjs`（可加 `--scenario=dupe|error`）在真实 `client.js` 上复现：修复前（164 条数据，6 秒窗口）在翻到底后连续请求 48 次 `/api/home`、页脚文案切换 93 次，且重复页 / 失败两种场景同样打转；修复后正常 3 次请求、重复页 2 次、失败 2 次即收敛，页脚序列为「正在加载… → 继续下滑 → 没有更多了」。前端 268/268 通过（新增 `tests/feed-paging.test.mjs` 2 项），`node build/interaction-smoke.mjs` PASS。

## 0.9.11 首页卡片右键重命名，标题写回资料库

发布日期：2026-11-10。

- **需求**：首页墙上的记录卡只能打开或删除，改标题要先切到「资料库」再右键；希望首页卡片直接右键「重命名」。
- **卡片就地改名**：记录卡右键菜单新增「重命名」，标题立刻换成输入框并全选原文；回车或失焦保存，Esc 取消，中文输入法上屏的回车不会误保存。保存期间先乐观更新卡片标题，失败时回滚并提示。
- **与资料库同一条记录**：卡片标题不是另一份副本。保存走 `PATCH /api/sessions/{id}`，资料库列表、详情页、搜索、AI 纪要和 `meetclip_*` 工具读到的都是同一个 `title`；改名同时触发一次 `@` 卡片同步，`会摘卡片/` 下的 Markdown 文件名与标题随即更新。
- **范围**：首页普通记录卡（直播 / 视频 / 会议）可改名；卡包继续在卡包浮层里改名，便利签/图片/标记本身没有独立标题，飞书文档标题仍以远端文档为准。
- **验证**：后端新增「改名后首页标题、详情标题与 @ 卡片文件一起换」用例，29 个测试文件全部 PASS（Python 3.12 venv）；前端 266/266 通过；`node build/interaction-smoke.mjs` 新增右键改名、PATCH 同一 `id`、卡片标题即时更新与还原等断言；无头 Chrome 复核浅色/深色下输入框与提示的视觉。

## 0.9.10 让「其它模型」真的能用

发布日期：2026-11-10。

- **现象**：除了 `mimo-v2.6-flash` 与 `moonshot/kimi-k3.1-pro`，清单里其余模型大多「测试连接」失败，看起来像模型不可用。
- **根因一：不是对话模型被当成了文字模型**。网关的 `model_type` 会把 `mimo-v2.5-asr`、`mimo-v2.5-tts`、布局模型都标成 `llm`；只按类型或只按名字猜，都会让 ASR / TTS / 图生视频 / rerank 这类模型出现在文字下拉里，选中必然 400。现在分类**先看名字再看类型**，文字下拉只保留对话模型。
- **根因二：请求体带了模型不认的可选参数**。`reasoning_effort`、`reasoning`、`response_format`、`temperature` 各家支持不一致，例如 `vendor/DeepSeek-R1-0528` 会因为 `reasoning_effort` 直接 400。现在按报错里点名的字段逐个剔除后重试（`temperature` 仍按「地址 + 模型」记忆），设置页「测试连接」与正式调用共用同一套逻辑。
- **筛选判定更准**：`Not supported model` / `invalid_model` / 404 / 5xx / HTML 都归为「明确不可用」并从下拉里隐藏；只有探测不下结论的才保留。
- **验证**：跨供应商抽样 10 个 `llm` 模型，修复前 6 个失败（多为参数或非对话模型），修复后 8 个通过，剩下 2 个是网关目录里有、实际不支持的模型（已被归入隐藏）；`DeepSeek-R1-0528`、`zhipuai/glm-4.6`、`azure_openai/gpt-4.1` 由失败转通过；前端 266/266、后端 29 个测试文件全部 PASS（Python 3.12 venv）。

## 0.9.9 首次引导默认选中 mimo-v2.5-asr 与 mimo-v2.6-flash

发布日期：2026-11-10。

- **需求**：拉完模型清单后，语音与文字默认落的是清单第一项（常见是 `ASR_NonStreaming` 之类），还得手动挑一次。
- **改动**：清单里存在 `mimo-v2.5-asr` 与 `mimo-v2.6-flash`（允许网关加供应商前缀，如 `vendor/mimo-v2.5-asr`）就默认选中这两项；没有这两个模型时（换了别的网关）退回原来的规则：语音取第一项、文字优先同供应商。
- **与可用性探测配合**：如果探测把默认项判成不可用，自动换到清单里第一个仍可用的模型，不会留下一个必然报错的默认值。
- **验证**：新增「默认值命中（含前缀）」「引导确实使用这两个默认值」2 项用例；前端 262/262、后端 29 个测试文件全部 PASS（Python 3.12 venv）。

## 0.9.8 固定温度的模型与「只留可用模型」

发布日期：2026-11-10。

- **现象**：文字总结选到 `moonshot/kimi-k3.1-pro` 这类模型后，测试连接报 `HTTP 400 invalid temperature: only 0.6 is allowed for this model`——网关给这些模型固定了温度，而插件统一发 0.2。
- **修复：被拒一次就去掉 temperature**。请求因温度被拒时自动去掉该字段重试一次，并按「服务地址 + 模型」记住，之后不再发；设置页「测试连接」与正式调用共用这套自愈。顺带修掉重试循环里的隐患：原来是 `for ... range(tried)`，中途加尝试次数不生效，改成 `while`。
- **筛选：拉完清单只留真正能用的模型**。网关的 `/models` 会列出全部 283 个模型，其中不少这个 Key 没有权限，选中后才会报错。现在拉完清单会在后台逐个用 1 token 探测：无权限的模型网关会立刻 401，几乎不花钱；只隐藏**明确不可用**的（401/403、「未指定供应商」、5xx/HTML），探测不下结论的（例如参数类 400）保持可见，避免误删能用的模型。下拉旁显示「已隐藏 N 个」，可一键「显示全部」。
- **引导与设置各自取数**：首次引导第 1 步后端还没启动，探测走 Host（`/meetclip/app/models` 的 `probe`）；设置页走后端 `/api/models/usable`，结果按「地址 + Key + 清单」缓存 10 分钟。
- **验证**：真实网关实测 223 个文本模型、约 51 秒、隐藏 15 个（其余按 unknown 保留）；`moonshot/kimi-k3.1-pro` 测试连接由 400 变为通过；新增前端 6 项与后端 3 项用例；前端 260/260、后端 29 个测试文件全部 PASS（Python 3.12 venv）。

## 0.9.7 飞书 MCP 恢复一键安装

发布日期：2026-11-10。

- **现象**：新用户首次使用，在引导里点「安装飞书 MCP」直接报错，最后停在「未配置 MCP 源」。原因有两层：0.9.2 去敏后 `feishuPackage` / `feishuRegistry` 默认值为空；引导里的安装按钮又只判断了 npx 与配置冲突，没判断源是否配置（设置页判断了），于是按钮可点、一点就抛「尚未配置飞书 MCP 包…」。
- **恢复内置默认值**：内置的飞书 MCP 包名与 npm 源重新作为默认值写回代码，装好 Node 后在引导或设置里点一次即可完成安装、写配置、登录与连通性检测。`feishuPackage` / `feishuRegistry`（meetclip config 或 `MEETCLIP_FEISHU_PACKAGE` / `MEETCLIP_FEISHU_REGISTRY`）仍然优先，便于换成自己的镜像。
- **修掉按钮的判断遗漏**：引导里的安装按钮与设置页统一，源不可用时置灰而不是报后端错误。
- **边界（请知悉）**：0.9.2 去敏删掉的两个值重新出现在源码与 release 里，公开仓库、release 包与 `latest.json` 中均可读到；如需彻底干净，改用环境变量或 config 指向自己的镜像，并另走私有分发渠道。
- **验证**：npm 源匿名可解析（`npm view <内置包名> version` → 0.27.4，无 userconfig 也通）；新增「默认值 + config/环境变量覆盖」用例；前端 257/257、后端 29 个测试文件全部 PASS（Python 3.12 venv）。

## 0.9.6 关于页：检查与升级分开，更新内容改成 Markdown 预览

发布日期：2026-11-10。

- **去掉「刷新状态」**：点「检查更新」时已经顺带刷新状态，那个独立按钮被删掉，按钮组只剩「检查更新 / 点击升级」「回退到 vX」「发布说明」。
- **检查与升级分成两步**：点「检查更新」只检查，不再自动下载安装；查到新版本后同一个按钮就地变成「点击升级」，再点一次才开始下载、校验与替换。状态行同步改成「发现新版本 vX · 点『点击升级』下载并安装」。源码运行仍然只检查、不覆盖安装。
- **更新内容按 Markdown 渲染**：`latest.notes` 不再塞进 `<pre>` 原样输出，改为复用会话与笔记里的 Markdown 渲染（标题、列表、行内代码、链接），并在容器上禁止选中、复制、剪切与拖动，避免误拷贝发布说明。
- **预览脚本补状态**：`build/about-preview.jsx` 新增 `update-ready`（查到新版本但还没点升级），并重新生成 `build/about-preview-*.png`。
- **验证**：`tests/update-client.test.mjs` 新增 4 项（主按钮状态机、状态行文案、Markdown 预览与防复制、刷新按钮确实移除）；无头 Chrome 复核「已是最新」「发现新版本」两种状态的截图；前端 256/256、后端 29 个测试文件全部 PASS（Python 3.12 venv）。

## 0.9.5 供应商前缀与引导验证：填了 Key 就能用

发布日期：2026-11-10。

- **现象**：从 Release 新装，引导里填好网关地址与 API Key、模型也选好了，点「下一步」仍报错：语音是「云端语音凭证无效或无模型权限」，文字是上游原文 `{"error":{"message":"该模型未指定供应商","code":"401","type":"invalid_key"}}`；设置页两个「测试连接」同样不通，但 key 本身有权限。
- **根因**：这类网关要求调用时写 `供应商/模型名`（如 `vendor/mimo-v2.5-asr`），而它自己的 `/models` 只返回裸 id（`mimo-v2.5-asr`、`mimo-v2.6-flash`）。0.9.2 去敏时删掉了硬编码前缀，语音侧又把 `config["model"]` 原样发出，于是引导存下的裸 id 全被拒；文字侧的前缀只能靠 `MEETCLIP_AI_MODEL_PREFIX`，默认空，等于同样不通。
- **修复：按目录里的 `owned_by` 补全模型名**。Host 探针、后端 `/api/models/catalog` 与 `/api/ai/models` 现在都输出 `供应商/模型名`；`owned_by` 为空时保持原样，已带 `/` 的不重复拼接，同一个 id 由多个供应商提供时分别保留（如 `deepseek/` 与 `volcengine_maas/` 下的 `deepseek-v4-flash`）。语音与文字共用一套规则：设置里存什么就发什么，裸名再用 `MEETCLIP_ASR_MODEL_PREFIX` / `MEETCLIP_AI_MODEL_PREFIX` 兜底。
- **引导：先验证再保存**。第 1 步拉完清单不再「界面显示第一项、状态仍为空」，而是落到具体模型（文字优先取与语音同供应商的）；「下一步」时逐个发最小请求验证，候选按「当前选择 → 同供应商 → 其余」排序，最多试 6 个，存下第一个真正能通的名字。两类都试不出来时，完成页与首页进度卡会带上网关原话。
- **错误不再被吞**：语音 401/403 现在附带上游 `error.message`，并抹掉可能被回显的 `sk-…`；提示里含「供应商 / provider / vendor」时追加「模型名要带供应商前缀」的处置建议。
- **部署统一地址（仍不内置）**：meetclip config 新增 `aiBaseUrl`，Host 把它作为后端的 `MEETCLIP_AI_BASE_URL` / `MEETCLIP_ASR_BASE_URL` 兜底（只配前一个时语音也回退到它），并在首次引导与首页配置卡里预填。公共包默认仍为空，不改 0.9.2 的去敏结论。
- **验证**：对真实网关（283 个模型）跑通 `fetch_entries`，`vendor/mimo-v2.5-asr` 与 `vendor/mimo-v2.6-flash` 均可用；用真实 Key 复核语音测试 200（0.28s）、文字测试 200（0.49s）。新增 7 项前端模型前缀/候选排序用例与 `tests/ai-config.test.mjs`（3 项），后端补 `test_model_catalog`（2 项）、`test_cloud_asr`（5 项）；前端 252/252、后端 29 个测试文件全部 PASS（Python 3.12 venv）。

## 0.9.4 卡包「移出」HTTP 400 修复

发布日期：2026-11-10。

- **现象**：卡包浮层点「移出」后提示 `HTTP 400`，后端日志里没有真正的 `DELETE /api/packs/{id}/members`，只有 Uvicorn 的 `Invalid HTTP request received`；带 body 的 DELETE 在进入 FastAPI 前就坏了。
- **修复**：新增 `POST /api/packs/{id}/members/remove`，请求体和移出语义与原来的 DELETE 完全一致；前端 `removePackMembers` 改走这个 POST 路由，原来的 DELETE 路由保留给兼容调用。
- **验证**：真实 Host 代理 + 浏览器 cookie 对临时卡包调用 POST 移除返回 200，成员数从 1 变 0；临时卡包随后删除。前端 `242/242`、后端 29 个测试文件全部 PASS。

## 0.9.3 卡包浮层拖动落点修正

发布日期：2026-11-10。

- **插入落点改到两张卡之间**：卡包浮层拖动时，不再把落点画在目标卡中央；指针在目标卡上半部时，插入线出现在卡片上方空隙，松手插到该卡前面；在下半部时出现在下方空隙，插到该卡后面。
- **整卡拖动保留**：仍然按住任意卡片的非交互区域拖动整张卡，不依赖右上角把手；原位置淡出，卡片浮层跟随指针。
- **插入线更明确**：横向插入线带「插入到这里」提示，并在浮层上切出一条窄槽，避免拖动卡片遮住落点；不再显示选中圈。
- **排序语义复用**：前端回到 `movePackMember` 的前/后插入，目标卡让位；保存失败回滚，点击打开与 7px 拖动阈值不变。
- **验证**：前端 `241/241` 通过，后端 29 个测试文件全部 PASS；浏览器注入 pointerdown/pointermove/pointerup 验证上半/下半插入线位置、前后顺序交换和 `PATCH /api/packs/{id}/members`。

## 0.9.2 首页卡包、批量导入、更新回退与开源去敏

发布日期：2026-11-10。相对 0.9.1 的三块界面级新功能（首页卡包、会议批量导入、应用内回退），以及一次面向开源的彻底去敏。

### 开源去敏：不再硬编码任何内部服务

- **移除内置网关**：原先预置的私有 LLM 网关地址与它配套的模型名，从客户端、Host 探针、FastAPI 后端与文档里全部删除。默认服务地址与模型改为空，首次引导、设置 → 模型、首页配置卡都新增「服务地址（Base URL）」输入，占位符为 `https://your-gateway.example/v1`；没填时保存/测试给出「请先填写服务地址（Base URL）」，不再偷偷请求内置地址。
- **移除内置的 npm 源与私有包名**：原先写死的 npm 源与私有作用域包名一并删除。`feishuPackage` / `feishuRegistry` 成为 meetclip config 的配置项（也可用 `MEETCLIP_FEISHU_PACKAGE` / `MEETCLIP_FEISHU_REGISTRY`）；未配置时设置页显示「未配置 MCP 源」并说明该填在哪，安装按钮置灰，而不是报一个看不懂的网络错误。
- **模型名与品牌措辞**：供应商前缀不再写死（改为可选 `MEETCLIP_AI_MODEL_PREFIX`）；模型清单排序改为按当前配置的族名排序；界面文案里的厂商模型名统一改为「云端语音 / 默认网关（OpenAI 兼容）」；连接失败时的提示统一改成「检查网络或代理」。
- **行为不变的部分**：内置的 provider id 沿用历史引擎标识（不改数据库语义）；ASR 与纪要仍然共用一把 Key，仍支持自定义 API 与各自的模型。
- **升级提示**：已经配过网关的老用户设置在 `settings.json` 里，升级后照常可用；新装用户需要自己填一次地址、模型与 Key。

### 回归与验证

- 前端 `node --test tests/*.test.mjs` 242/242 通过；后端 `bash backend/tests/run-all.sh` 29 个测试文件全部 PASS（用 Python 3.12 的 venv）。
- 后端新增环境变量入口 `MEETCLIP_AI_BASE_URL` / `MEETCLIP_AI_MODEL` / `MEETCLIP_ASR_BASE_URL` / `MEETCLIP_ASR_MODEL`，便于 CI 与无界面部署；未配置时新记录仍可创建，只把「识别未就绪」如实显示出来。
- 全仓库扫描：私有网关域名、私有 npm 源、私有包作用域与厂商前缀在源码、文档、测试与重新构建的 `client.js` 里均为 0 命中（`backend/data/` 是本地运行数据，不进仓库也不进包）。

### 设置 → 关于支持回退到升级前的本地版本

- **为什么**：2026-11-10 应用内升级到 0.9.1 后出现过安装副本被发布包覆盖、界面回退的问题，当时只能手工从更新器备份里挑文件恢复；现在把这件事做成按钮。
- **一个按钮，只动本地副本**：「设置 → 关于」在「立即更新」旁新增「回退到 vX」，把安装目录换回**本机升级前由更新器保留的副本**（`.update-bak-<版本>-<时间戳>-<序号>`），不联网、不从 GitHub 下载旧版本，也不碰资料库、笔记、转写和 Python 环境。
- **看得见、可反悔**：新增「可回退版本」一行，列出本机备份的版本与备份时间，多个备份可下拉选择；只列完整备份，当前磁盘版本不重复显示。确认回退时会把当前版本也另存为备份，所以回退后还能「切换回 vX」。回退只交换目录，失败立即把原目录改回去。
- **状态与文案**：任务新增 `kind: "rollback"`，沿用 `installing` 状态并在进度卡显示「回退中 / 回退完成」；`status` 新增 `rollback`（可用备份、`canRollback`）与 `restartDirection`（`update` / `rollback`），重启提示会区分「新版本文件已就位」和「回退后的文件已就位」。没有备份（手工装包、源码运行或备份被删）时按钮置灰并说明原因；源码方式运行拒绝覆盖安装副本，与自动更新规则一致。
- **接口**：`POST /meetclip/app/update` 新增 `{ "action": "rollback", "version": "0.9.0" }`（`version` 可省，缺省用最近一份备份）。备份不完整或磁盘已是该版本时不会执行，返回 409/明确错误。
- **验证**：`tests/update-host.test.mjs` 新增 6 项（回退交换与再切回、指定旧备份、残缺/未知备份拒绝、交换后校验失败自动还原并保留备份、源码拒绝）、`update-routes.test.mjs` 新增 2 项、`update-client.test.mjs` 新增 2 项；前端 223/223 通过。用真实 profile 只读核对：0.9.1 安装副本列出 0.9.0（2026-11-1013:54:08）与 0.8.11 两份本地备份，`canRollback: true`。关于页浅色/深色截图见 `build/about-preview-shot.mjs rollback-confirm|rollback-done|rollback-none`。
- **限制**：本地备份只由应用内更新产生，且只保留最近 2 份；新版本界面完全打不开时用 `docs/UPDATE.md` 的手工 `mv` 命令做同样的事。

### 会议音视频批量导入自动成包

- **原生选择器支持多选与视频容器**：`src/host/files.js` 去掉了 `of type {"public.movie","public.audio"}` 的 UTI 过滤——macOS 会把 `.mkv`、`.flv` 等容器排除在外，导致「只能选录音」；现在选择器可多选，扩展名仍由 Host/后端白名单二次校验。多选结果用 ASCII 单元分隔符传递，文件名里的空格、中文、逗号不会被拆坏。
- **会议表单改成文件列表**：`MeetingForm` 支持原生多选与多文件拖拽，逐行显示视频/音频、大小、上传进度、失败原因，可单独移除；单次最多 20 个文件，不支持的扩展名与重复文件会跳过并提示。拖拽上传仍落到 `<stateDir>/uploads`，原生选择器直接用本地路径，不重复拷贝。
- **2 个及以上自动成包**：新增 `POST /api/meetings/import-batch`，逐条容错创建会议记录并入队；成功 2 条及以上时自动创建卡包（默认名 `会议录音 · MM-DD HH:MM`，可在表单里改），响应带 `ids`、逐条 `results` 与 hydrate 后的 `pack`。单文件仍走原 `/api/meetings/import`，不生成卡包。
- **转写中的成员也能在卡包里**：`packs.create_pack` 新增内部参数 `allow_active_sessions`，只供批量导入使用；手工 `/api/packs` 仍拒绝把进行中的记录收进卡包，原有语义与测试不变。首页卡包卡会显示进行中标记，筛选「全部/进行中/会议」都能看到。
- **导入后回到首页并打开卡包**：`Panel` 处理批量导入响应，toast 显示导入数量、卡包名、失败文件；`HomePage` 新增 `packFocus`，等首页数据刷新后自动打开新卡包浮层。单个文件仍按原行为打开记录详情。
- **失败处理**：逐条校验路径/扩展名/大小，单条失败不阻塞其他文件；整批总大小按磁盘剩余空间 −512MB 校验；入队失败只把该条标 error；卡包创建失败返回 `pack_error`，已入队记录不丢。
- **测试**：新增 `tests/meeting-files.test.mjs`（9 项）、`tests/host-picker.test.mjs`（5 项）与 `backend/tests/test_meeting_import.py`（9 项）；前端 237 / 237、后端全量通过，`interaction-smoke` 覆盖多选文件列表，`meeting-preview` 更新为双文件批量态。

### 首页卡包

- **散落画布新增「卡包」**：空白处右键可直接新建；把一张卡拖到另一张卡中央，停留约 160ms 上膛后松手，两张卡收进一个卡包并自动命名为「卡包 N」。上膛前松手仍按普通重排处理，Esc 可取消。
- **卡包是画布上的一张顶层卡**：成员从墙面收起，卡包占一格，继续参与现有避让求解；拖动卡包只移动容器，不破坏整面墙的间距。卡包固定 272×208，外壳直接叠放前 3 张真实成员卡（第一张在最前，叠放顺序与展开顺序一致），底部只留一条「卡包 ·标题 ·N 张」小标签，不再用灰色通用封面。
- **热区提示**：进入目标卡中央热区出现无边框的灰色呼吸光晕和「停一下，叠成卡包」；160ms 后光晕加强并变成「松手叠成卡包」，屏幕坐标提示不随画布缩放。原先的黑色虚线圈/实线圈已删除。拖到已有卡包上则显示「松手放进卡包 · N 张」。
- **打开与维护**：点击卡包打开浮层，成员直接用墙面原卡片按信息流多列平铺；按住任意卡片即可整卡拖动排序，指针在卡片上半时插到它前面、下半时插到它后面，顺序通过 `PATCH /api/packs/{id}/members` 回写，卡包外壳的叠放顺序同步更新。可打开成员、移出成员、改名、解散；解散只把成员放回墙面，不删记录。新建空包/合并/加入后提供 5 秒撤销；图钉卡和进行中的记录不能作为收纳对象，进行中的记录也不能拖进卡包（服务端同样拒绝）。
- **数据**：新增 `card_packs` / `card_pack_members` 两张表与 `/api/packs` 读写接口（含成员排序），`/api/home` 返回 hydrate 后的卡包；成员被删除时读取自动跳过，不抛 500。一张卡最多属于一个卡包，一个卡包最多 60 张卡；卡包位置沿用现有本机手动位置存储，内容随资料库持久化。
- **视图语义**：散落与信息流都折叠卡包；类型筛选下只要包内任一成员匹配就显示整包，空卡包始终显示。筛选不会重排墙面。
- **所有首页卡片都能 @**：卡包、便利签、标记、图片、批次也会物化成 `会摘卡片/` 下的 Markdown（卡包在 `卡包/<标题>.md`，其他在对应子目录），`GET /api/cards` 与 Agent @ 菜单统一列出；卡包卡片包含成员类型、标题、session_id/文档链接，Agent 可再按成员 id 读取详情。
- **右键基于卡片/卡包提问**：记录、卡包、批次、便利签、标记、图片、飞书文档的右键菜单新增「基于此卡片/卡包提问」。动作先同步卡片文件，再按精确 id 取卡，新开 Agent 会话；结构化 @ 引用只放进输入框，不自动发送。缺少 `conversation` 输入模型时退回工作区纯文本草稿。
- **发送后 @ 显示修复**：用户消息发送后会按 `@路径` 重新匹配文件引用，显示文件名。卡包/便利签/标记/图片/批次卡片改为按标题命名（同名追加序号），不再出现 `81a26c275e57.md` 这类哈希文件名；卡包改名后文件随标题重命名，旧文件由同步清理。历史消息里的旧路径无法回写，新 @ 会显示可读标题。
- **浮层整卡拖动**：去掉右上角“⠿”把手，按住任意卡片的非交互区域即可拖动整张卡；原位置淡出，整卡浮层跟随指针。指针在目标卡上半时，卡片上方空隙出现横向插入线和「插入到这里」；在下半时出现在下方空隙，松手插到两张卡之间，不再用选中圈。排序失败会回滚；空点/拖动距离不足 7px 仍按点击打开卡片。
- **验证**：后端全量 29 个测试文件通过，新增 `test_packs.py` 覆盖创建/幂等/唯一归属/进行中拒绝/改名/加移成员/排序/删除/成员失效/鉴权；前端 `node --test tests/*.test.mjs` 241 项通过，`render-smoke` 与扩展后的 `interaction-smoke`（空白右键建包、上膛热区、拖卡叠包、全卡片浮层、整卡拖动、右键提问与结构化 @ 草稿、筛选、改名、撤销、解散）通过；`build/build-scatter-preview.mjs` + 无头 Chrome 核对浅色/深色卡包与热区截图。安装副本同步后刷新 DSH 页面生效。
- **更新回退与恢复**：2026-11-10 13:54 应用内更新到 0.9.1 时，安装副本的 `client.js` 与卡包后端文件被发布包覆盖，界面回退；但 `card_packs` 数据仍在 SQLite 里。核对 0.9.1 运行时文件与 0.9.0 基线一致后，从更新器备份 `dsh-meetclip.update-bak-0.9.0-20261110-135408-48172` 恢复卡包相关文件，保留 0.9.1 发布元数据；恢复后用户更新前创建的 `pack-mwa9vmrl-ab3gz6`（卡包 1，3 名成员）直接回到 `/api/home`。以后每次应用内更新仍会覆盖安装副本，正式发版前需要重新打包该功能。
- **二轮 UI 与性能**：卡包浮层改用原卡片三列信息流并支持把手排序；外壳改真实成员卡叠放；热区去掉黑线只留灰色呼吸光晕；散落画布拖拽从「每个 pointermove setState 重绘整墙」改为直接写被拖卡片的 `transform`，并缓存舞台矩形，避免逐帧同步布局。

### 纪要要点锚点回填

- 0.9.1 用真实记录复验时发现：分窗整理时模型偶尔只把 evidence 写在主题上、要点里不写，这些要点点不动，还会被标成「依据较少」——79 分钟的记录 82 条要点只有 40 条带时间。
- 新增 `backfill_point_times`：按文字相似度（≥0.3）在本窗转写里给缺锚点的要点补一个时间，且只在主题自己的时间范围内找，宁可留空也不跨章乱挂；`_run` 每窗合并后都会跑一次。
- 用真实记录 `70fd40a9ce77` 复验并回填：22 个章节覆盖 `1:40–1:18:03`，82 条要点里 77 条带可跳时间，笔记与卡片同步刷新。
- `test_minutes.py` 34 项、后端 27 个测试文件、前端 199 项通过。

## 0.9.1 第三方许可与发布合规

- 新增 [THIRD_PARTY.md](THIRD_PARTY.md) 和 [LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt)：明确 AI 纪要模板、文本清洗、会议结束信号等部分派生自知了 Cicada（Apache-2.0），保留原项目署名与许可证全文。
- 插件包与 GitHub Release 一并携带 `THIRD_PARTY.md` 与 `LICENSES/`，满足 Apache-2.0 对分发副本的声明要求。
- 无运行时行为变化；0.9.0 用户点「设置 → 会摘 → 关于 → 检查更新」即可升级到本版本。

## 0.9.0 开源首发 + 应用内自动更新

- **以 MIT 协议开源** 到 <https://github.com/dengluliang/dsh-meetclip>，包含 Host、Client、FastAPI 后端、内置 skill、测试与构建脚本。
- **设置 → 关于**：显示当前运行版本、磁盘已安装版本、最新版本、发布仓库、上次检查时间和安装位置。
- **检查更新**：读取 GitHub Releases 的 `latest.json`（优先，无 API 限流），失败时回退 GitHub API；按 semver 比较，不降级、不重复安装已下载版本。
- **自动下载并安装**：一次点击完成检查 → 流式下载（百分比、已下载/总量、速度）→ SHA-256 校验 → 安全解包 → 原子替换 DSH profile 里已安装的插件副本；完成后提示重启 DeepSeek Harness。
- **进度与取消**：Host 侧 job 状态机（检查/下载/校验/安装/完成/失败/取消），Client 每秒轮询；下载阶段可取消，安装阶段不可中断。
- **回滚与恢复**：替换前保留 `dsh-meetclip.update-bak-*` 备份（最近 2 份）；替换或校验失败立即还原；上次进程中断后下次启动自动从备份恢复。
- **安全边界**：只允许 GitHub/HTTPS 下载源；强制 SHA-256；解包拒绝绝对路径、`..`、符号链接、设备文件，限制压缩包/解压体积与条目数；不执行 shell；不修改资料库；不上传本地数据。
- **源码保护**：检测到插件从源码目录运行时，自动安装会被替换为「请 git pull」的提示，不覆盖源码。
- **发布链路**：新增 `build/release.mjs`、`latest.json`、`SHA256SUMS.txt`，Release 资产可由维护者一键生成并上传。
- **开源整理**：新增 README、LICENSE、CHANGELOG、`docs/UPDATE.md`；清理真实飞书文档链接、个人绝对路径和内部服务措辞；飞书外链改为按 `feishu.cn` / `larksuite.com` 后缀放行，支持任意租户。
- **测试**：新增 Host/路由/Client 共 28 项更新测试，前端全量 199 项通过；包含下载进度、取消、哈希失败、路径穿越、回滚、中断恢复和「已安装待重启」用例。

> 上一节 0.8.12 的纪要时间轴修复包含在 0.9.0 中。

## 0.8.12 变更（纪要时间轴按转写锚定）

- **现象**：一条 1:19:20 的视频，纪要时间轴第一个章节显示 `1:49:47`，比整条视频还长，点进去会跳到片尾之外；同一条记录的章节实际只覆盖最后 9 分钟。
- **根因一：模型自己算的秒数被直接采信**。提示词里的转写行是 `[L601 01:09:47 发言人] …`，模型要先把钟点换算成秒再填 `topics[].start`；它把 `1:09:47` 算成了 6587 秒（1:49:47），`minutes_prompt.parse` 原样存库，页面、笔记、导出、卡片和 `meetclip_minutes` 都照这个数渲染。
- **根因二：长记录终稿分窗只看最后一窗**。超过 300 行的终稿按 300 行切窗，但只有第一窗的提示词带「当前纪要」，最后一窗的回复又直接替换 `base`，前面几窗的章节全被丢掉——678 行的发布会于是只剩最后 9 分钟。
- **修复**：
  - `parse` 不再采信算错的 `start`：起点必须落在媒体长度内，且不能晚于自己的第一条证据（`topic_start`）；比第一条证据早 3 分钟以上也按证据重算。提示词补一条「start 用转写时间换算，拿不准就留空，不要自己加减」。
  - 终稿分窗改成「每窗带着上一窗的纪要接着整理」：`build(carry=True)` 把当前纪要发回模型，但 `merge_window` **以旧主题为准**——保留上一窗里带证据的版本，只追加本窗新整理的主题（模型借「整份发回」重写老主题时，重写后的要点没有证据行号，时间锚点会整片丢失）；分窗中任一窗没返回就不落残缺终稿，保留上一版。
  - 读兜底 `sanitize_topics`：旧库里已经写坏的起点在 `engine.get()` 时按证据重算，页面、笔记、导出、卡片与 `meetclip_minutes` 拿到的都是能跳的时间；直播增量落库前也会先修上一版。
  - 跨窗接时间：当前纪要里的要点带 6 位短 id（文本 sha1），模型改写要点时只要带回 id，或用文本相似度 / 主题起点对得上，`carry_times` 就把原来的时间与依据数接回去；同名主题的起点只前移不后移。输出被 `max_tokens` 截断时自动把预算 4096 → 8192 重试，不再把整条终稿判失败。
- **验证**：真实记录 `70fd40a9ce77`（1:19:20）的 6 个章节起点由 `6587 / 6727 / 6787 / 6856 / 6946 / 7079` 修正为 `4187 / 4327.9 / 4389.3 / 4491.9 / 4572.4 / 4683.2`（1:09:47–1:18:03，与要点时间一致）；`test_minutes.py` 27 项、后端全量套件（27 个测试文件）与前端 171 项全部通过。
- **限制**：已经生成的旧纪要只修时间、不补内容——要补回被丢掉的章节需要重新整理一次（消耗一次 AI 配额）。

## 0.8.11 变更（飞书文档卡片）

- **首页「＋」菜单新增第四入口「飞书文档」**：和「发布会直播 / 视频链接 / 会议录音」同级；粘贴 `https://example.feishu.cn/docx/...`（以及 `/wiki/`、`/sheets/`、`/base/`）链接后，**650ms 防抖自动预读文档标题、正文长度与一小段摘要**，标题填入输入框、可改，确认后再生成一张可在会话里 `@` 的会摘卡片。底部「新建采集」弹层也有同一个「文档」页签。
- **正文读取不新增飞书授权**：Host 直接调用已配置的飞书 MCP `mcp__feishu__doc_read`（wiki 先 `mcp__feishu__wiki_get_node` 解析 `obj_token`）；MCP 未载入/被策略拒绝/超时时，docx 再用本地 `~/.feishu-mcp-pro/auth.json` 里未过期的用户 token 走一次只读 Open API；仍失败则落「仅链接」卡片并在界面说明原因，不抛裸 500。
- **卡片形态**：`<数据目录>/会摘卡片/<标题>.md`，含标题、链接、文档 ID、类型、修订和正文快照（最多 12,000 字）；`doc_cards` 表记录 `doc_type:token` 去重、文件名、签名与搜索文本。`GET /api/cards` 把文档卡和记录卡混排在同一个「会摘卡片」分组，描述显示「飞书文档」或「仅链接」；首页摘录墙/散落也会把文档卡作为独立卡片列出（筛选条新增「文档」），点击直接打开飞书原文；文档卡没有 `session_id`，`meetclip_records` 不认它。
- **幂等与文件名**：再次添加同一文档只刷新内容/时间，不产生第二张；标题变化会重命名文件；记录卡与文档卡互相避开文件名（casefold），`sync_cards` 不删除文档卡，改名删除旧文件时也不会误删同名记录卡。
- **接口**：新增 `POST /api/cards/doc`（后端落文件 + DB）、`POST /meetclip/app/feishu/doc-card`（Host 读文档并登记）与 `POST /meetclip/app/feishu/doc-preview`（只预读标题/长度/摘要，不落卡）；系统提示明确区分「记录摘要卡」与「飞书文档卡」，后者需要最新全文时用 `mcp__feishu__doc_read` / `doc_fetch`。
- **限制**：`sheets` / `base` / 旧版 `docs` 本期只登记链接（不拉表格/多维表格正文）；不做 AI 摘要、不自动同步飞书最近文档；`/jianbao` 生成飞书文档后不自动登记卡片，需要时用「＋ → 飞书文档」手动添加。
- **验证**：真实文档 `https://example.feishu.cn/docx/ExampleDocToken1` 经 `POST /meetclip/app/feishu/doc-card` 返回 `has_content=true`，生成 `会摘卡片/会议纪要：示例.md`，`GET /api/cards?q=示例` 与 `/meetclip/api/cards` 均命中；Open API 兜底单独验证读到 2,270 字；`node --test tests/*.test.mjs` 171/171、render/interaction smoke 通过；后端临时目录用例覆盖生成/幂等/改名/同名冲突/路由。

## 0.8.10 变更（播放条重做）

- **根因：桌面端媒体不可 seek**。DSH 桌面窗口跑在 `dsh-app://` 自定义协议下，Electron 主进程转发流式响应时会删掉 `Content-Length`；在真实 App 里实测 `video.seekable` 是 `[[0,0]]`，`currentTime` 赋值被忽略——所以点时间轴、点转写时间戳都不会动，看起来像“从头重放”。现在桌面端点播媒体会在请求上带 `direct=1`，后端返回 307 到本地 `http://127.0.0.1:8321/...` 直连地址；实测同一个 AV1 回放变成 `seekable [[0,281.45]]`，设 140s / 53s 都精确生效。Web 端（http 页面）不改变原路径。
- 播放条改成两层：上一行是占满整宽的时间轴，下一行是播放、时间、倍速、音量、全屏。时间轴悬停/拖动时在指针上方显示精确时间。
- **时间轴点击/拖动改由透明原生 `input[type=range]` 处理**：由浏览器计算点击位置，不再依赖 `pointerdown/pointerup` 的 `clientX`；自绘轨道、气泡、截图/打点/搜索命中刻度都保留。
- 倍速收成 `1x` 小菜单；音量用喇叭图标 + 短细滑杆，避免和时间轴混淆。
- **转写行不再被残留选区挡住**：以前页面上只要还有文字选区，点任何时间戳都会直接 return。现在只有本次按下后拖动超过 4px 才当作选字复制；普通单击会清掉旧选区并跳转。
- 内容页改为播放器固定在列顶部、只有转写列表自己滚动；跟读只调整列表 `scrollTop`，播放器不会再被自动跟读顶出视野。
- 画面上限按窗口高度收（`min(44vh, 420px)`），矮窗口里转写仍保留可读区域。
- 验证：真实 DSH 桌面窗口（Electron）里隐藏媒体 `seekable [[0,281.45]]`、140s/53s 跳转成功；同一条 AV1 回放在真实 GUI 点时间轴 19%/50% 落到 53.38s/141.2s，残留选区下点转写 00:00 落到 1.06s，列 `scrollTop` 全程 0。单测 159/159、交互与渲染冒烟通过。


## 未发布：空白片段不再吐出 `<chinese>`

- 转写遇到没有人声的片段（静音、掌声、音乐），云端识别模型会把语言标记当正文：先是一个 `<chinese>`，片段长一点就一路重复到输出上限——界面上滚出一大片标记，这一段还会以「输出被截断」失败，把整条记录卡在「部分完成」。
- `text_hygiene.clean` 现在统一剥掉 `<chinese>`、`<|zh|>`、`<|NEUTRAL|>`、`[Music]` 这类控制标记；剥完只剩标点的片段按空处理：不写转写、不占时间轴，也不算「有语音」。
- 流式输出累计 400 字仍没有正文时立即掐断请求、按空片段返回，不再把整段请求跑满；流式预览走同一套清洗，界面上不会再出现那面标记墙。
- 已完成的片段不受影响。中途失败的链接记录点「重试」会从断点续传，只补没做完的片段。

## 0.8.9 变更（首页 Agent 入口）

- **首页 `＋` 改成三入口菜单**：发布会直播 / 视频链接 / 会议录音。点击 `＋` 只弹菜单，选择后才进入对应采集流程；会议录音仍走本地文件选择器，直播与视频链接打开原有的行内采集表单。
- **首页输入框改成 Agent 对话框**：输入内容按回车后，在「会摘默认工作区」新建一个 DSH 会话，把原文发给 Agent，并自动切换到该会话。发送失败时留在会摘面板、保留已输入文字并显示原因。
- **链接与搜索不再由 Hero 智能识别**：粘贴链接回车会把链接原文发给 Agent（Agent 可调用 `meetclip_capture`），需要结构化采集时用 `＋` 菜单。全局搜索回到顶栏「搜索」按钮，`⌘K` 保留。
- 采集与 Agent 输入互不清空：打开采集面板不会丢掉已输入的 Agent 文字，取消采集后还能继续编辑。
- Hero 发送的是纯文本；DSH 的 `/` 命令与 `@` 引用芯片仍需在会话输入框里输入。

## 0.8.8 变更

- 修复纪要高亮"点了有记录但结构化视图不显示"：后端把高亮片段用 NFKC 归一化，中文全角标点（`，：＋`）被折成半角，和界面里的原文再也对不上。现在高亮原文按原样保存；客户端定位再加一层规范化兜底，已经存坏的老高亮无需重新高亮也能显示。
- 去掉面向用户的「已勾选 N 项 · 高亮 M 处 · 会摘助手可见」「已高亮，会摘助手可见」提示。勾选和高亮仍然写回后端、同步进笔记 / 导出 / 卡片 / `meetclip_minutes`，只是不在纪要工具条里显示给用户。

## 0.8.7 变更（内置「发布会简报」skill）

插件随包内置一个 skill，装好插件即可在会话里用 `/jianbao` 调用，不需要另外配置 skill 目录。

**用法**：`/jianbao` + `@` 一条会摘卡片，例如：

```
/jianbao @[全程回放]-今日宜休 AI睡眠科技生态发布会.md
```

也用自然语言触发：「把这条发布会整理成飞书简报」。skill 会读卡片拿到 `session_id`，分页读全量转写，定小节与时间区间，按小节抽现场帧，然后建飞书文档并返回链接。

**产出结构**：`概述`（高亮块，3–5 组「标签 + 定性 + 分条」）→ 源视频播放器 → `回看索引`（小节 + 时间区间 + `?t=秒` 跳转）→ `产品概要` / `价格` / `参数表` / `发布会详情`（官方卖点小节 + 2–3 张并排截图 + `卖点名 @MM:SS` 图注）。默认 40–80 张图。

**内置资源**：`skills/jianbao/`

| 路径 | 作用 |
|---|---|
| `SKILL.md` | 七条硬规则与六步流程（含「存疑先问、澄清后才写」） |
| `references/风格蒸馏.md` | 33 篇人类稿统计出的体例事实与禁写清单 |
| `references/文档模板.md` | 可直接套用的骨架与 `plan.json` 格式 |
| `scripts/frames.py` | 配图：优先用 `<dataDir>/<session>/shots/` 现成截图，无则对 `media.mp4` 做 scene 抽帧并去重 |
| `scripts/build_doc.py` | 装配：填充时间戳索引、按图片数量自动分批 |

加载时 Provider 会把 `references/`、`scripts/` 的绝对路径与可用 python 注入到说明末尾（`src/host/skills.js`）。

**命名约束**：DSH 的 skill / 命令名只接受 ASCII kebab-case（`^[a-z0-9]+(?:-[a-z0-9]+)*$`），中文名会被注册器拒绝，因此命令词取拼音 `jianbao`；中文「发布会简报」写在 skill 的 description 里，`/` 菜单会作为说明显示。

## 未发布：批次连续添加与续排

- **批量入队不再“一次用完”**：视频表单提交第二批链接后保持打开，输入框只保留没成功的行，下面直接给出「已加入 N 条 · 继续粘贴链接可再加入一批」。点「完成」才关闭并定位到最近一批；单条链接仍沿用原来的「提交即打开记录」。
- **全部重复/失败不再只剩 HTTP 400**：后端 400 里带的逐条结果现在会渲染成结果列表，并出现「仍然加入重复链接」——确认后按 `allow_duplicate=true` 重新提交这些行，不用整段重贴。
- **已有批次卡可以直接续加**：批次浮层新增「批量加入新链接」，批次卡右键菜单也新增「加入新链接」；提交时带上 `batch_id`，新链接续排到原批次（`meta.batch.index` 接着往后排，`total` 与 `updated_at` 更新），不会另开一张批次卡。
- **批次按最近追加排序**：首页 `batches` 的 `updated_at` 取成员里最新的追加时间，刚续加过的批次卡回到最前，浮层显示「更新 …」；未追加过的批次仍按创建时间排。
- **接口**：`POST /api/link-videos/batch` 新增可选 `batch_id`；未知/已删除批次返回 404「批次不存在或已删除」，单条链接也能续排到已有批次（`batch_id` 存在时即使只提交 1 条也归入该批次）。
- **验证**：`backend/tests/test_link_video.py` 新增续排序号/总数/单条续排/未知批次 404 用例（50 项），`backend/tests/test_home.py` 新增追加后排序用例（15 项）；`build/interaction-smoke.mjs` 新增「批量表单不关闭、连续提交两批、全部重复后仍然加入、批次浮层带 `batch_id` 续加并刷新成员」断言；`node --test tests/*.test.mjs` 147/147、`render-smoke`、`interaction-smoke` 通过。
- **未验证**：真实平台（B站/抖音等）续加的下载链路只验证了入队、批次聚合与 UI；真机建议先在一个已完成批次里追加 1–2 条确认。

## 0.8.6 变更（多资料空间）

- **一份目录 = 一份资料空间**。记录、转写、笔记、AI 纪要、截图、会摘卡片与日历链接都跟着目录走，工作与生活各自独立；同一时刻只有一个「激活空间」在跑，切换 = 停引擎 → 换目录 → 重启（几秒）。
- **入口放在首页顶部右侧**：`( 首页 | 资料库 )` 右边多了一个胶囊 `● 工作 ⌄`，点开列出全部空间（条数、位置不可用会标出来）、`＋ 新建资料空间…`、`⚙ 管理资料空间…`。放在这里是因为切换是**跨视图的全局状态**：放首页会在资料库里消失，Hero 又已被日期、采集框与统计占满。首页日期行尾部只用三级色标一下当前空间名，采集确认里显示「将保存到：工作」，避免把工作会议录进生活库。
- **一次切换，整站生效**：首页信息流/散落、资料库列表、⌘K 全局搜索、`meetclip_*` 工具、`@` 会摘卡片全部指向新空间；切换期间界面不会误判成「未配置」，失败自动回滚到原空间（`prefs.json` 与 `dataDir` 一起还原）。
- **采集不会白断**：切换前先问一次。返回的任务清单会列出正在录制/转写/排队的记录，确认后先对采集中记录调 `POST /api/sessions/{id}/stop` 让它自己收尾（保存已录到的媒体），再停引擎——不会留下「上次应用异常退出」的脏状态。
- **账号与通用设置只有一份**：云端 API Key 与日历密码本来就在 macOS 钥匙串（`cn.meetclip.asr` / `cn.meetclip.calendar`，全局共用）；B 站/抖音登录态与语音、画质、截图灵敏度这类设置放进共享目录（默认 `~/.dsh/meetclip/shared`），切换空间不用重新登录。启用时**只复制、不删除**原文件；`MEETCLIP_SHARED_DIR` 不设置时后端行为与单库版本完全一致（外部引擎也不受影响）。
- **@ 卡片跟着当前空间**：`@` 菜单只列激活空间的卡片；当会话工作区其实属于另一个空间时，面板给一行可点击提示「当前工作区属于『生活』…→ 切换到『生活』」，而不是列一堆对不上的卡片。
- **`meetclip_status` 会说明当前空间**（`library` / `libraries` / `sharedDir`）；记录 id 不存在时返回可执行的提示（「可能在另一个资料空间，先看激活的是哪个」），系统提示也明确要求不要在跨空间上臆测。
- **设置 → 资料空间**（新标签）：一行一个空间（名称、`正在使用` / `位置不可用` 徽标、路径、条数），右侧动作分级——`切换` 只出现在非激活行（实心），`改名 / 加入工作区` 为次级文字按钮，`移除` 悬停才变红且激活行禁用；上面一条工具栏是计数 + 刷新 + 新建。空态、宿主未加载态各有说明与唯一主按钮，不再把 `HTTP 404` 直接摊给用户。「移除」只从列表拿掉、**文件一个不删**，且不允许移除正在用的空间或最后一个空间。原来的「存储位置」卡仍在 设置 → 采集，负责目录与搬家；两者分工是「现在用哪一份」与「这一份放在哪」。
- **设置页统一间距**：新增 `client-src/settings-spacing.css`——设置里的卡片改成 flex 列，块间距只由一套数值决定（小节之间 22px、小节标题↔卡片 10px、卡片内块间隔 14px、按钮横排 8px），并把卡片内子块自带的 margin 归零，解决「按钮 → 说明文字」有时 0px、有时 14px 忽紧忽松的问题；说明文字统一 12px/1.65、次级色。作用域限定 `.mc-settings-shell` / `.mc-settings-panel` / `.mc-lib-card`，不动首页、资料库与弹窗。
- **兼容**：`POST /meetclip/app/data-dir`、`/app/prefs` 与首次引导行为不变（内部变成「建/收养一个空间并切过去」），错误码与回包字段保持原样；`prefs.json` 写入时保留旧的 `dataDir` 镜像并先备份 `prefs.json.bak-v1`，降级回旧宿主不会炸。
- **目录身份**：每个空间目录里写 `.meetclip-library.json`（`{id,name,createdAt}`），目录被改名或拷到别的机器后重新收养仍是同一个空间；`id = sha1(realpath)[:10]`。
- **验证**：`node build/libraries-e2e.mjs`（真引擎、临时目录、22 项断言：切换后健康检查的 `data_dir`、库间记录隔离、共享目录就绪、`prefs.json` 镜像与备份）；`tests/libraries.test.mjs`（迁移/建库/收养/改名/移除/切换/回滚/共享目录/兼容路由，19 项断言组）、`tests/libraries-client.test.mjs`（名称校验、菜单排序、目录匹配、任务归纳）、`backend/tests/test_shared_paths.py`（共享目录落点与回落）、`build/interaction-smoke.mjs` 增加切换器与资料空间标签的断言；`build/libraries-preview.{html,png}` 是深浅色两套视觉预览。

## 0.8.5 变更

- **时间戳真的会跳了**：内容页和纪要页现在共用同一个播放器，切换标签不再卸载媒体元素，所以在纪要里点时间锚点也能直接跳回视频/录音对应位置。纪要页里播放器收成一条迷你播放条（播放/暂停、时间、进度、音量、回到内容页），边读纪要边听。
- 统一了跳转逻辑：媒体元数据还没就绪时先记住目标，加载完自动补跳；HLS 直播 `duration` 为 Infinity 也能跳；目标落在当前可回放窗口之外（直播只保留最近一段）或超出媒体长度时，钳到能播的位置并提示，不再静默失败；记录没有媒体文件时明确提示原因。
- 纪要互动：待办点一下即划掉并写回；选中文字后右键「高亮所选」（工具条也提供按钮），高亮保存为原文片段 + 前后上下文，纪要重写后片段还在就继续显示；右键或点高亮可取消。
- 互动会留痕：新增 `session_minutes_interactions` 表与 `GET/PUT/DELETE /api/sessions/{sid}/minutes/interactions`。勾选和高亮同步写进笔记里的纪要段落（`- [x]`、`我高亮的内容`），并出现在复制、导出、会摘卡片和 `meetclip_minutes` 的 `todos[].done` / `user_interactions` 里，Agent 能知道这项已完成、这段被高亮过。重新整理纪要不会丢互动；删除纪要会一并清空。
- 新增真浏览器验证 `build/seek-e2e.mjs`：真后端 + 真媒体 + Chrome，覆盖会议录音、链接视频、HLS 直播的转写跳转，纪要锚点跳转，以及假直播会话上的待办勾选/右键高亮持久化。
- **直播开始采集后自动播放**（不用再点一次播放）：播放器就绪即调用 `play()`；浏览器若拦下有声音的自动播放，先静音出画面并显示「已静音播放 · 点击开启声音」，用户第一次在面板里点击时自动打开声音。画面本身可点按播放/暂停，暂停时有居中的播放标记；分片中断时显示转圈重连，连不上才给出错误与「重试」，不再一错就退回静态预览图。
- 修复直播黑屏/点不开的根因：`canPlayType('application/vnd.apple.mpegurl')` 在 Chromium 上也返回 `"maybe"`，旧代码据此以为浏览器能原生播放 HLS，跳过了 hls.js；实际 Chromium 放不了 MPEG-TS 分片，于是画面全黑、点播放没反应、时间戳也跳不动。现在只要有 `MediaSource` 一律走 hls.js，只有没有 MSE 的 Safari/iOS 才用原生 HLS；hls.js 对网络/媒体错误按次数重连，并在 12 次失败后才提示。
- 直播播放条可拖动：`duration` 为 Infinity 时用 `seekable` 分片窗口做进度条（不再永久禁用）；首个分片生成前显示「正在连接直播流…」（有预览图时垫在背后），回放文件生成中显示对应提示。
- 时间戳补跳更可靠：播放器还没挂上 / 元数据未就绪时先记住目标，播放器一出现（首个 HLS 分片或回放文件）就自动补跳；还没有任何媒体时也区分「采集中」与「确实没有媒体」，不再误报。
- **录制的停止按钮改成红色**：详情页采集中/内录中的「停止」用主题错误色填充（`data-variant="stop"`），高度、圆角、字号与旁边的小按钮完全一致；停止确认弹层的确认键同样变红。悬停时按主题明暗自动加深/提亮，禁用态回落到普通灰色，不新增硬编码颜色。
- 新增真浏览器验证 `build/live-player-e2e.mjs`（真 Chrome + 真 HLS event playlist，10 段断言）：无手势静音自动播放、有手势有声自动播放、就绪前点时间戳的补跳、点 00:06 后 `currentTime≈6.00` 且播放条同步显示 00:06、全屏铺满。

## 0.8.4 变更

- 修复首次引导第二步被误判为「存储位置不可写 / 没给 DeepSeek Harness 完全磁盘访问权限」：旧逻辑检查的是首次安装时尚未创建的默认目录 `~/.dsh/meetclip/data`，`fs.accessSync` 返回 `ENOENT` 被当成权限失败。现在检查用户真正选择的目录，不存在的目录按最近的可写祖先判断。
- 授予完全磁盘访问权限后 macOS 会缓存旧决定；错误提示现在明确要求**完全退出（⌘Q）并重新打开 DeepSeek Harness**，同时提示可以点「选择…」换到「文稿」以外的目录。主界面的「数据目录不可写」横幅同步更新。
- 存储位置预检改为轻量检查（`measure:false`），不遍历已有的大资料库；缺失目录不预检拦截，交给保存步骤真正 `mkdir`（TCC 授权提示在真实写入时才可靠）。保存失败时附带「重启/换目录」提示。
- 修复相邻边界：目标路径的最近已存在祖先是文件时，不再误判为可写。
- Host 新增缺失目录可写判断、数据目录检查路由的测试。

## 0.8.3 变更

- **会摘工作区支持 @ 卡片**：在「会摘资料」工作区新建会话，输入 `@` 时菜单顶部出现「会摘卡片」分组，按最近时间列出记录标题；输入标题、摘要或笔记里的关键词都能过滤。选中后插入一个文件引用，连续 `@` 可以同时带多条记录进上下文。
- **每条记录生成一张 Markdown 卡片**：`<数据目录>/会摘卡片/<标题>.md`，含元信息、AI 纪要、我的笔记、标记、最多 12 段/2,000 字转写预览，以及 `session_id` 和 `meetclip_*` 工具提示。完整转写仍由工具按页读取，卡片是有界摘要，不会把整场会议塞进上下文。
- **自动同步**：改名、删除、笔记/纪要更新后，Host 在引擎启动、添加 DSH 工作区时触发同步，另有 60 秒增量定时器；`@` 菜单打开时也会做一次 2 秒节流的检查。内容签名不变就不重写文件，避免 DSH 文件树和 @ 索引抖动。
- **同名与安全文件名**：同名标题自动追加 ` (2)`；文件名替换 `/ \ : * ? " < > |` 与控制字符，限制长度，Windows 保留名加前缀。卡片是派生数据，可随时重建，请勿手工编辑。
- **降级路径**：DSH 没有 `inputTriggers` 时，卡片文件仍会出现在标准 `@` 文件菜单；后端是旧版/外部后端、没有 `/api/cards` 时只记一次日志并停用卡片同步，不影响采集、转写和 `meetclip_*` 工具。
- 新增 `GET /api/cards` 与 `POST /api/cards/sync`；客户端新增 `meetclip-cards` 的 `@` source（order -10，仅当当前会话 cwd 就是会摘工作区根目录时出现）。不新增运行时 npm 依赖，不调用 AI。
- **0.8.11 起同一分组也列飞书文档卡**：`doc_cards` 与记录卡混排，卡片文件同样落在 `会摘卡片/`，详见上面的「0.8.11 变更（飞书文档卡片）」。

## 0.8.2 变更

- 时间轴改成「按比例的分段条 + 可换行的主题索引」：8 个主题时按 3 列排，时间与标题完整显示，不再被等宽分段截断；点击仍跳到主题开始。
- 「纪要」页去掉外层卡片的 18px 圆角和阴影，正文纸张也去掉边框/圆角/底色，改成整页文档；复制按钮、时间轴分段条等小控件保留圆角。

## 0.8.1 变更

- 「纪要」页新增结构化视图（默认）：按会议/视频/直播模板分节，结论编号、待办勾选、主题时间锚点、弱证据灰显；标题栏可切回「原文」，原文的编辑、自动保存与冲突处理不变。
- 结构化视图默认带主题时间轴（≥2 个主题）：宽度按主题时长分配、点击跳转，录制中的最后一段高亮；鱼骨图改为 SVG 骨架图，分支文字可换行可选中。
- 纪要支持自由复制：拖选正文、复制选中、复制全部（Markdown 投影，纯文本时间码）、每节「复制本节」；你写的笔记在结构化视图下方单独显示。
- 新增 `GET /api/sessions/{sid}/minutes.md` 投影接口，导出 Markdown 与复制共用同一份渲染；导出的会议纪要也按场景顺序排列。
- 全局搜索与 `meetclip_search` 纳入 AI 纪要（标题/摘要/主题/要点/结论/待办/术语），纪要已写进笔记时只算一处。
- 鱼骨图提示词放宽：出现「为什么/原因/导致/反复/难点」就值得画，仍允许 null，不强行给每个主题编原因。

## 0.8.0 变更

- 首次引导仍是 3 步，飞书 MCP 并进第 2 步「安装环境」：同一屏里既有存储位置与 Python/采集组件安装，也有「飞书 MCP（可选）」一栏——写清能做什么（读写文档、多维表格、云盘、Wiki，工具名 `mcp__feishu__*`）、当前状态，以及「安装飞书 MCP」「登录飞书」按钮，不装直接点下一步即可，之后随时在 设置 → 飞书 补。
- 「一键安装」不只在界面上写文案：它解析你配置的飞书 MCP 包版本 → 往 `$DSH_HOME/cordis.patch.yml` 写一段 `insert`（`@deepseek-ai/dsh-mcp-client` + stdio + 绝对 `npx` 路径 + 专用 npm 缓存）→ 等 HMR 载入 → 用 MCP 协议 `initialize` + `tools/list` 真连一次确认工具可用（实测 52 个工具）。写入是幂等的，重复点不会产生第二段配置。
- 入口固定到安装时解析到的版本（启动更快、断网也能用）；设置里「检查更新」会重新解析并改写同一段配置。DSH 的 user patch 由 HMR 监听，写完 2–10 秒内生效，不需要重启。
- 登录走飞书官方 OAuth：默认打开浏览器完成授权码流，也可「用设备码登录」拿一条完整授权链接；令牌只落在本机 `~/.feishu-mcp-pro/auth.json`，Host 只读 `open_id` 与到期时间，接口与界面都不返回 access/refresh token。
- 设置新增「飞书」页：运行条件（Node/npx）、DSH 配置状态（未写入 / 已写入待载入 / 已生效 / 与已有 `serverName: feishu` 冲突）、账号状态与有效期、最后安装版本，以及安装/更新/检测连接/登录/退出/移除 DSH 配置/官方 setup/复制手动命令/官方文档入口。
- 官方 `setup`（会写 `~/.npmrc` 并改其他编辑器的 MCP 配置）默认不在「一键」里跑，单独放在「高级」里，点之前有确认说明；DSH 不需要它。
- 插件 config 新增 `feishuNode` / `feishuNpx` 两个可选覆盖：Finder 启动的 Electron 应用 PATH 往往比登录 shell 短，找不到 `npx` 时可以直接指定绝对路径。

## 未发布：打开记录统一进资料库

- 首页卡片、金句卡、右键「打开记录」、「N 条正在进行」、批次成员、⌘K / 首页搜索的结果、新建采集后自动打开，落点统一改成**资料库**：顶部导航切到「资料库」，左列选中该条记录，右侧直接显示它的详情（内容 / 纪要 + 发言人 / 标记 / 信息）。不再弹出盖住整页的记录聚焦浮层。
- 金句卡仍带时间点：进资料库后播放位置跳到该条标记处；左列会在需要时把目标行滚动到可见。
- 目标记录被左列类型筛选挡住时（例如当前选「会议」却打开一条直播），资料库自动回到「全部」，避免右侧有详情、左侧找不到行；手动筛选、多选、右键与详情里的动作都不变。
- 记录聚焦浮层（`FocusOverlay`、`.mc-focus-layer`）与其样式删除；返回首页用顶部「首页」。

## 未发布：设置 → 飞书 收成一行

- 默认视图只剩一行：状态点 +「可以使用 / 未登录 / 未安装 / 需要 Node.js 20+」+ 账号与到期日 +「重新登录」「更多」。运行条件（Node/npx 路径）、DSH 补丁路径、入口版本、安装与 OAuth 的两段原理说明全部移除；只有出错时（缺 Node、配置冲突、等待载入）才补一句原因。
- 维护动作收进「更多」：检查更新、检测连接、重新安装、用设备码登录、退出登录、官方文档、移除 DSH 配置（二次确认）。「飞书登录」不再单独占一张卡，「高级 → 其他编辑器与手动命令」不再出现在设置里。
- 未安装时保留一句能力说明与「安装并连接」主按钮；安装/授权过程沿用原来的步骤与日志面板（`FeishuJobPanel` 未改）。官方 `setup` 会改 `~/.npmrc` 与其他编辑器的 MCP 配置，DSH 用不到，需要时按官方文档在终端跑。
- 预览：`node build/build-feishu-preview.mjs && node build/feishu-preview-shot.mjs ready`；`more` / `fresh` / `login` / `expired` / `busy` / `conflict` / `nonode` 状态见 `build/feishu-preview.jsx`，加 `--theme=dark` 看暗色。

## 未发布：纪要 × 笔记整合

- 转写文字现在可以直接复制：转写行从 `<button>` 改成可聚焦的 `div`（保留单击跳转、回车/空格跳转），鼠标拖选不再被按钮吞掉；转写工具条新增「全选」与「复制转写 / 复制所选」，未选中时复制全文（`[时间码] 发言人：文字`），选中后按钮自动改为「复制所选」；焦点在转写列表内按 ⌘A 全选，右键菜单提供「复制所选 / 复制这段 / 复制时间码 / 复制全部转写 / 全选转写」。
- 详情页把「纪要 / 笔记」合并成一个「纪要」页：AI 纪要以带边界的 Markdown 段落写进笔记，默认预览，点击正文或「编辑」进入编辑；自动保存、草稿恢复、查找与并发冲突处理保持不变。
- 会议、视频链接、直播按记录类型自动选用三套总结模板：会议「结论和待办 → 总结 → 主题 → 人名和术语」、视频「总结 → 章节 → 要点 → 可行动项 → 人名和术语」、直播「总结 → 看点 → 结论 → 后续 → 人名和术语」。模板的 JSON 结构、证据规则和展示顺序移植自知了 Cicada（Apache-2.0，`https://github.com/wquguru/cicada`），按会摘场景派生，解析、MCP 与导出保持兼容。
- 视频链接的**平台字幕路径**补上 `minutes.finish()`：转录完成后自动生成终稿纪要；会议与直播路径原本已有触发，统一改为终稿写笔记，录制中的增量草稿不覆盖用户笔记。
- 纪要写入笔记使用 HTML 注释边界：重新整理只替换 AI 段落，用户写在段落外的内容保留；历史记录首次打开「纪要」页会懒回填一次，用户删掉段落后不会反复加回，可用「写入笔记」恢复。
- 笔记里的时间锚点渲染为可点击 chip（跳回原话），待办 `- [ ]` 渲染为勾选框；导出 Markdown 会去掉重复的 AI 段落与边界注释。
- 场景模板与 Markdown 段落实现见 `backend/app/minutes_scenarios.py`、`backend/app/minutes_notes.py`；前端见 `client-src/components/MinutesNotesPanel.jsx`。
- 修复文本模型一直失败：模型清单返回的是无供应商前缀的 id，而部分网关的 `/chat/completions` 需要「供应商/模型」写法；后端改为按 `MEETCLIP_AI_MODEL_PREFIX` 补全前缀（默认不补），设置页仍显示清单里的原 id。401/403 会把网关原始原因带进错误信息，不再只剩「Key 无效」。
- 修复长会议纪要仍失败：部分网关不认 `reasoning.enabled=false`，思考会把 3000 token 全部吃掉，正文为空；现在同时发 `reasoning_effort: "none"`，实测 0 思考 token。若仍被截断（`finish_reason=length` 且正文为空），按「截断」处理并自动把预算翻倍重试一次。
- 设置 → 模型：语音转文字、文字总结两个模型列表旁各加「测试连接」按钮，直接测当前下拉里选中（含尚未保存）的模型；后端新增 `POST /api/ai/test` 与带候选参数的 `POST /api/asr/engines/test`，测试不会写设置、不会上传真实录音（ASR 用 1 秒静音）。
- 纪要失败状态区分「未配置文字模型 / AI Key 无效 / 可重新生成」，并读取当前模型提供「检查模型」按钮；不再把「Key 被拒绝」误报成「未配置」。

## 未发布：纪要结构化视图与按需投影

- 详情「纪要」页新增**结构化视图**：直接按 `session_minutes` 的 JSON 渲染，有纪要时默认打开，标题栏可切回「原文」。视图里的文字可自由选中复制，工具条提供「复制选中 / 复制全部」，每节标题悬停有「复制本节」；「复制全部」走 Markdown 投影（时间码是纯文本，方便贴到别处）。「原文」保留原来的 Markdown 预览/编辑、自动保存与冲突处理；用户自己写的笔记在结构化视图下方单独显示，可一键进入编辑。
- 结构化视图默认带**主题时间轴**（≥2 个主题时）：每段宽度按主题时长分配，点击跳到主题开始；录制中的最后一段高亮。Markdown 投影与导出在「主题」一节前补一行文本时间轴（`**时间轴** 00:05 开场 · 03:25 方案`）。
- 鱼骨图从文字列表改成**图形化**：SVG 画骨架、分支文字留在 HTML 里（可换行、可选中、可复制）；只在讨论原因/失败的主题出现。提示词从「只有讨论原因」放宽到「出现为什么/原因/导致/反复/难点就值得画」，仍允许 `null`，不强行给每个主题编原因。
- 后端新增 `GET /api/sessions/{sid}/minutes.md?links=0|1`：把结构化纪要按场景顺序投影成 Markdown（不带笔记边界和 AI 提示行），复制、分享与后续 Agent 取文本共用这一份渲染。
- 导出 Markdown 的「纪要」一节改为复用同一套渲染（`minutes_notes.build_export`），不再单独维护第二份标题层级和顺序；导出的会议纪要也按「结论和待办 → 总结 → 主题 → 人名和术语」排列。
- 全局搜索与 `meetclip_search` 现在也索引 AI 纪要（标题/摘要/主题/要点/结论/待办/术语）；纪要已经物化进笔记时只搜笔记，避免同一句话命中两次。命中来源显示为「纪要」。
- `engine.get()` 随纪要下发 `labels` 与 `section_order`，原生视图按后端模板渲染，前端不再抄一份三场景模板。

## 未发布：交互细节

- 删除便利签 / 图片卡改成应用内确认弹层：标题写清删的是哪张卡，按钮是「取消 / 确认」；不再调浏览器原生 `confirm`（原生弹窗是英文 Cancel / OK，与界面语言不一致）。点「取消」不发请求，点「确认」才发 DELETE。

## 0.7.0 变更

- 设置 → 采集新增「存储位置」：显示当前资料目录与记录数，可在 Finder 中打开、更换到任意可写目录，并在同盘时把现有资料一并搬过去（先停引擎，切换后自动重启；原目录不会被删除）。
- 首次引导第 2 步新增存储位置选择，默认建议 `~/Documents/会摘资料`，安装前写入配置；完成后自动把该目录添加为 DSH 工作区。
- 「存储位置」卡片可在任何时候把资料目录「添加为 DSH 工作区」：DSH 左侧栏直接多出一个指向资料目录的项目，新会话可直接读取录音、截图、转写与数据库；输入 `@` 可选用自动生成的会摘卡片。
- 首页粘贴混合链接：自动解析多行/带引号文本，去重并跳过格式错误、非视频站、直播和超上限链接；列表里只保留可采集的视频链接。
- 视频批量上限 20 → 50；一次提交多条自动生成「批次卡」，摘录墙把批次成员聚合到一张卡上，显示完成/进行中/失败进度，点开可看成员并进入记录。
- 提交后自动定位批次卡：信息流滚动居中，散落画布相机飞行，并短暂高亮。
- 首页 Hero 的「N 条正在进行」改为直接打开那条记录，而不是把散落画布筛成进行中卡片；多条同时进行时优先在录的，其次转写中、排队中最新的那条。底部「进行中」筛选仍可用于浏览全部。
- 设置 → 采集 → 视频新增「抖音账号」：在浏览器里用抖音 App 扫码登录后读取浏览器 Cookie；链接管线对抖音优先使用导入的 Cookie。首次读取 Chrome Cookie 需要给 DeepSeek Harness 完全磁盘访问权限；抖音平台有风控，实际可用性以「测试连接」结果为准。
- 修复散落画布上点卡片只抖一下、打不开记录：拖动改为超过 4px 阈值后才抓取指针，单击和轻微手抖都能正常打开，拖动照旧。

## 0.6.7 变更

- 首次引导第一步的两个模型列表改名为「语音转文字」「文字总结」，与设置页一致。
- 文字总结模型改为下拉选择，和设置页一样列出全部可用模型；修复部分 WebView 里 datalist 只显示当前模型、看不到清单的问题。
- 修复点开模型列表时闪一下：Key 输入框失焦不再重复拉取模型，已有清单原地保留；「重新获取」失败时也保留上一次的选择。

## 0.6.6 变更

- 会议导入卡片重做：去掉热词输入；文件块从 128px 拖拽大框收成一行（类型标签 / 文件名 / 大小 / 重新选择），标题与语种并排，整卡高度约减半。
- 摘录墙卡片：悬停右上角不再出现「打开」，改为「删除」；点删除先确认，确认后移到废纸篓；点卡片任意位置直接打开记录。右键菜单同样加了「删除记录」。
- 模型页提示精简为「更新 Key 后，点『拉取模型清单』」。

## 0.6.5 变更

- 文字总结的模型改为下拉选择，与语音转文字一致；修复部分 WebView 里 datalist 不展开、看不到模型清单的问题。
- 拉取成功后下拉会列出全部可用文字模型，当前模型置顶。

## 0.6.4 变更

- 模型页的提示与错误文案统一缩进到输入框列，间距统一，深色/浅色一致。
- API Key 输入停顿 800ms 后自动保存并拉取模型清单，不必再找按钮；失败时保留输入，方便直接重试。

## 0.6.3 变更

- 修复深色模式下主按钮白底白字、看不到文案的问题。
- 模型页 API Key 支持回车直接保存并拉取清单；粘贴内容带空白/换行会立即提示，不再静默失败。
- 拉取失败只提示一次，不再在页面底部重复同一条错误。

## 0.6.2 变更

- 删除设置里的「通用」页：界面语言与「重启引擎」不再出现在设置里。
- 需要重启时直接在插件管理里禁用/启用「会摘」，或重启 DeepSeek Harness。
- 数据目录不可写时不再提供设置内更换入口，按系统提示授予完全磁盘访问权限即可。

## 0.6.1 变更

- 设置 → 模型改为三步：顶部 API Key +「拉取模型清单」，下面分「语音转文字」「文字总结」两卡。
- 两卡只保留模型选择与各自的自定义 API（Base URL / 模型 ID / API Key / 测试连接）；纪要生成时机与语言不再出现在 UI，使用默认值。
- 语音转文字的自定义 API 使用独立 Key，不会覆盖顶部那把 Key；「恢复默认」可一键切回。

## 0.6.0 变更

- 首次引导填服务地址与 API Key 后自动获取网关模型列表，当场选择语音识别与纪要文本模型，安装时一并保存。
- 设置重组为 通用 / 模型 / 采集：通用只留界面语言与重启引擎，模型管 Key、识别模型与纪要模型，采集管直播/视频行为。
- 移除设置里的引擎状态、运行环境、采集组件安装、数据目录/端口、运行信息与日志；缺失项由首次引导或首页「配置进度」处理。
- 数据目录不可写时才出现「更换数据目录」入口。

## 0.5.1 变更

- 设置只走云端：移除「语音识别 Qwen3-ASR」下载卡与「旧模型清理」卡，语音页只保留网关/模型/API Key。
- 概览不再占一整块：健康时是一行本地引擎状态条，异常或安装中才展开；语言选择移到设置页头，端口/PID/Python 路径移入高级设置。
- 采集弹窗、资料库与首页配置卡统一按云端凭证判断语音可用性；后端默认引擎改为云端（可自定义网关），历史 local 配置自动回落到云端；重新转写不再提供本地引擎。
- 新装环境不安装 MLX/本地识别依赖。

## 0.5.0 变更

- 停用本地时间戳对齐与说话人分离：转写行使用云端停顿切分时间戳（4–15 秒，片段级），不再下载 1.2 GB 对齐模型与 pyannote。
- 旧记录的发言人标签保留且可继续改名/合并/导出；重新转写会清除标签并给出提示。
- 设置 → 语音与模型新增「旧模型清理」，可删除遗留模型并卸载说话人依赖。
- 首页不再显示「未整理」：卡片角标、底部筛选和 Hero 提示均已移除。

## 已实现

> 日历功能已按需求移除；已有日历数据与后端接口保留，不再提供入口。

- **首次引导**：输入服务地址与 API Key 自动获取可用模型并选择，随后一键安装运行环境与采集组件；同一步里可选安装并登录飞书 MCP Pro；未完成项在主界面以进度卡片提示。
- **摘录墙首页**：Hero 统计与 Agent 输入（回车发到会摘工作区的新会话）、`＋` 三入口采集菜单（发布会直播 / 视频链接 / 会议录音）、信息流/散落画布、直播/视频/会议/金句卡片；点卡片进资料库并选中该条。
- **散落画布**：Hero 居中的无限画布；记录、金句、便利签、图片卡一起参与避让，拖过的卡片和图钉成为固定障碍，松手后其他卡片平滑让开；钉上图钉时只给刚钉上的那张卡播一次落针动效，其它已固定卡片不会跟着重播；筛选与轮询不重排；⌘/Ctrl+滚轮按指针缩放、惯性平移、新卡自动入镜、Tab 聚焦跟随、一键重新散落。
- **记录浏览**：类型筛选、标题搜索、时间分组、队列状态；播放器（MP4/音频/HLS 直播）、转写列表与发言人分组（支持拖选复制、全选、复制全文）、时间轴定位、截图网格/多选/大图、标记、发言人、信息。
- **全屏分屏**：进入全屏后左侧视频、右侧转写；中间分隔条可拖动改比例（双击恢复 66%），播放条上可在「左右 / 上下」两种分屏间切换；退出后记住上次的方向与比例。
- **采集**：B站直播预检/开始/停止；链接视频预读/批量入队（字幕优先或 ASR）；会议文件选择或拖拽上传、标题与语种选项。
- **实时**：SSE 增量刷新、直播 HLS（hls.js + Safari 原生）、截图、阶段进度、停止保存。
- **编辑**：Markdown 笔记编辑器与预览、格式工具/查找/字数、自动保存、本机草稿、版本冲突、复制/下载导出；记录改名/复制/删除；发言人改名/合并；重新转写。
- **图片卡**：把 PNG / JPEG / WebP / GIF / HEIC（iPhone 照片）拖进散落画板即可贴成图片卡，20px 圆角与现有卡片一致；HEIC/HEIF 上传时自动转成 JPEG（优先 `pillow-heif`，macOS 回退 `sips`），宽高取转换后的图片；右上角与记录卡共用同一套「删除」胶囊；主界面不聚焦输入框时 ⌘V 粘贴图片也走同一条上传流程，落点在当前视野中心。
- **便利签**：散落画布双击空白处直接写，双击已有卡片即可编辑（待办清单同样支持，保存后按文本重新判定类型并回填勾选）；以 “- ” 开头自动成为待办清单，支持勾选完成与「删除」胶囊；正文使用与其它卡片一致的 12.5px 系统字体；主界面 ⌘V 粘贴文字会直接生成便利签，带 “- / • / [ ] / 1. / ①” 等列表标记的文字自动整理成待办清单（标题、说明行原样保留），超过 5000 字自动截断。
- **检索**：记录内查找（高亮/上下处/⌘G）、全局搜索（记录/会议/视频，定位到时间）。
- **@ 会摘卡片**：在会摘工作区会话里输入 `@`，菜单顶部「会摘卡片」按标题列出记录；支持标题/摘要/笔记关键词过滤，连续 `@` 可带多条。卡片是自动生成的有界 Markdown 摘要（元信息、纪要、笔记、标记、转写预览），完整内容仍由 `meetclip_*` 工具读取。
- **交互**：侧栏多选与右键、记录/标记/截图/说话人/内容区右键、M/空格/⌘Z/⌘F/⌘G/⌥⌘I/⌘A（转写内全选）等快捷键、播放条与时间轴、转写自动跟随。
- **设置**：模型（API Key、语音转文字、文字总结，各自支持自定义 API）、采集（默认类型、B站登录、截图灵敏度、自动结束、视频 Cookie/画质、存储位置）、飞书（MCP Pro 安装/更新/登录/移除）。
- **Agent 工具**：`meetclip_status`、`meetclip_records`、`meetclip_search`、`meetclip_capture`、`meetclip_marks`、`meetclip_notes`、`meetclip_minutes`、`meetclip_calendar`、`meetclip_settings`；删除与「重新生成纪要」走 DSH approval，失败关闭；转写分页与纪要条目均有界。
- **内录回退**：链接下载失败时可在浏览器共享窗口/屏幕内录，上传后自动转写。
- **AI 纪要**：把转写整理成摘要、主题（含原因卡片）、结论、待办与「人名和术语」；每条论断都带原话时间，点一下就跳回去，证据少于一句的条目灰显；支持`边录边更新`与`结束时一次终稿`两种时机，失败绝不覆盖上一版。
- **AI 服务**：设置里单独配文本模型（可沿用云端语音那把 Key，也可填任意 OpenAI 兼容服务），带 Key 校验与模型列表探测；请求统一走优先级闸门（限速、429 退避、关闭思考、挡掉「检索式」回复）。
- **说话人（仅历史记录）**：旧版本产生的发言人标签仍可改名/合并、导出与引用；对已有标签可用「从对话里认人」（必须给出证据行，且该行前后两句里确实是这个人在说话，否则驳回），可「就是他 / 不是」，改名与合并都可撤销。新记录不再生成发言人。
- **导出**：Markdown / ZIP 里附 SRT、VTT（历史记录保留说话人）与 Word；也能单独下载 `.srt`、`.vtt`、`.docx`。
- **自动结束**：直播按「识别出的词」计时（背景音乐不算），到点先问一句再结束、可继续记录；结束时按最后一次说话的位置裁掉尾部空白。
- **文本卫生**：识别噪声清洗（`in..........`、`,, `、行首标点）、定稿比草稿丢词时改用草稿、被停顿切开的半句接回去。


## 设计预览

> 静态预览，使用测试数据。

![摘录墙](docs/assets/home-wall-preview.png)
![散落画布](docs/assets/scatter-preview.png)
![散落画布 · 深色](docs/assets/scatter-preview-dark.png)
![设置分组](docs/assets/settings-preview.png)

## 安装与启用

分享安装包使用 `INSTALL.md` 中的说明。安装包只包含运行所需文件，不含 venv 与开发测试；首次使用由引导安装运行环境与采集组件，语音走云端、不用下载模型。

```bash
dsh plugin --profile desktop add "file:$PWD/dsh-meetclip-0.7.0.tgz"
```

本地开发时，插件已在当前 profile 中以目录链接启用。代码更新后：

- **Client**：刷新页面即可加载新的 `client.js`。
- **Host**：在插件管理中禁用再启用 `会摘`，或重启 DSH，使 Host 模块重新加载。
- **后端**：在 设置 → 采集 里重启本地引擎；后端代码更新后不重启仍会跑旧进程。
- **Backend**：重启本地引擎（设置顶部「本地引擎」→ 重启）使后端改动生效。

首次使用：

1. 输入服务地址与 API Key 并测试。
2. 确认存储位置后点「一键安装并配置」：安装 Python 环境与 yt-dlp/ffmpeg。不会下载语音识别、时间戳或说话人模型。
   同一屏下方的「飞书 MCP（可选）」里点「安装飞书 MCP」再「登录飞书」即可接入飞书（需要 Node.js 20+ 与可访问的 npm 源）；不想用直接跳过。
3. 进入主界面；未完成项会显示为配置进度卡片。
4. 如 macOS 拒绝访问文稿目录，请给 DSH 完全磁盘访问权限，或换到可写数据目录，或使用外部已启动的后端。

飞书 MCP 随时可以在 **设置 → 飞书** 里安装、更新、登录、退出或移除；安装只往 `$DSH_HOME/cordis.patch.yml` 追加一段带注释的 `insert`，移除时就删这一段。

## 数据与兼容

- 数据库、媒体目录、模型、`settings.json` 与 Keychain 服务名（`cn.meetclip.asr`、`cn.meetclip.calendar`）保持不变。
- 多资料空间下每份空间有自己的 `zhibo.db`、记录目录、会摘卡片与 `.api-token`；`settings.json`、`bili_cookies.txt`、`douyin_cookies.txt` 放进共享目录（`~/.dsh/meetclip/shared`），本机所有空间读同一份。
- 与原 App 共用同一数据目录时，同一时间只应运行一个后端；插件优先连接已在运行的本项目后端。
- 启动后端会执行原项目的恢复逻辑（中断任务标记、队列恢复、模型 autoload），与原 App 一致。
- 删除记录优先进入系统废纸篓；桌面沙箱拒绝写入 `~/.Trash` 时自动转入数据目录内的 `.trash/`，删除仍会成功且文件可恢复。
- 内录依赖浏览器 `getDisplayMedia`；不支持时请改用下载或登录后重试。

## 配置

`cordis.patch.yml` 中 `meetclip` 行的 `config` 可覆盖：

```yaml
- id: meetclip
  name: '@meetclip/dsh-meetclip'
  config:
    port: 8321
    dataDir: /absolute/path
    stateDir: /absolute/path
    backendMode: auto   # auto | managed | external
    python: /absolute/path/to/python
    feishuNode: /opt/homebrew/bin/node   # 可选：飞书 MCP 用的 node
    feishuNpx: /opt/homebrew/bin/npx     # 可选：飞书 MCP 用的 npx
    autoStart: false
    tools: true
```

运行期可改的数据目录与端口写入 `<stateDir>/prefs.json`，优先级高于 `config`。默认 `stateDir` 为 `$DSH_HOME/meetclip`。

## 目录

```
dsh-meetclip/
├─ index.js               Host 入口：路由、后端托管、工具、提示词
├─ src/host/              配置、后端生命周期、代理、环境安装、上传/内录、工具
├─ client-src/            React 源码；client.js 为构建产物
├─ build/                 esbuild、冒烟与交互测试（仅开发期）
├─ backend/               fork 的 FastAPI 后端、随包模型、非 agent 测试
├─ locale/                插件展示标题/描述
├─ icon.svg
└─ tests/                 Host 单元测试
```

## 开发与验证

```sh
# Client 构建与冒烟（使用 DSH 自带 Node/pnpm 也可）
node build/build-client.mjs
node --check client.js
node build/render-smoke.mjs
node build/interaction-smoke.mjs
node build/setup-smoke.mjs        # 四步引导（含飞书步骤）
node build/feishu-smoke.mjs       # 设置 → 飞书：安装 / 登录 / 打开文档

# 转写拖选/全选/复制的真浏览器验证（需本地 Chrome）
node build/build-detail-preview.mjs
node build/transcript-copy-e2e.mjs

# 时间戳跳转的真浏览器验证（真后端 + 真媒体；默认跑一条录音和一条视频）
node build/seek-e2e.mjs 3eb2a111bb6e dfb8229ad18f
# 附加假直播会话：HLS 跳转、待办勾选、右键高亮（不会写真实记录）
node build/seek-e2e.mjs live-demo

# Host 测试（含飞书 MCP 的纯函数与路由用例）
node --test tests/*.test.mjs

# 分发包自检（可选）
npm pack --pack-destination /tmp/mc-pack

# 后端测试（每个文件独立进程；使用插件 venv）
MEETCLIP_TEST_PYTHON="$HOME/.dsh/meetclip/venv/bin/python" backend/tests/run-all.sh
# 本次新增：纪要引擎、AI 治理层、说话人规则、文本卫生、导出格式、自动结束
MEETCLIP_TEST_PYTHON="$HOME/.dsh/meetclip/venv/bin/python" backend/tests/test_minutes.py
```

Client 运行期零 npm 依赖：React 由 DSH 模块表提供，hls.js 与二维码生成器打进 `client.js`。

## 已知限制

- 首页数据来自 `/api/home`；更新后端代码后需要重启本地引擎（设置顶部「本地引擎」→ 重启）。
- 纪要需要一把可用的文本模型 Key（设置 → 会摘 → 模型）；没配 Key 时转写、导出照常，只是不生成纪要。
- 「边录边更新」默认 120 秒一次、每次最多 200 行；长会议终稿会分窗重写，费用比一次全量高，介意可在设置里改成「结束时生成一次」。

- 界面以中文为主；英文覆盖主要外壳与状态文案，设置细节文案仍为中文（后续补齐）。
- 飞书 MCP 需要 Node.js 20+、能访问 `feishuRegistry` 指定的 npm 源，并且登录要能打开浏览器或改用设备码；不满足时引导会给出具体原因，但不影响会摘本身的采集与转写。
- 无浏览器自动化控制：已验证 bundle、slot/tool 注册、后端接口与 React 渲染；页面视觉与真实交互需用户在同一 GUI 中确认。
- B站直播、真实平台链接预览/批量、飞书 CalDAV 与浏览器内录需要对应账号/网络/权限，未在当前环境完成端到端真机验证。
- 直播播放依赖 hls.js/浏览器 MSE；不支持的编解码会提示下载/导出。
- 纪要页为了保持播放不中断，只显示迷你播放条；要看画面请点「内容页」。
- 原 App 内置 Agent 对话/回执 UI 不迁移，由 DSH 会话与 `meetclip_*` 工具取代。
- 同一时刻只有一个资料空间在跑；跨空间检索（在工作空间里搜到生活空间的内容）本期不做，需要先在顶部切过去。
- 旧 macOS 版已清理，不再有并行的两个版本共用同一目录；共享目录仍只服务当前 DSH 插件。

## 安全

- `/meetclip/*` 路由复用 DSH 浏览器鉴权与 Host/Origin 检查；后端 token 只在 Host 注入。
- 上传限制扩展名、8 GB、磁盘余量；导入工具只接受 MeetClip uploads/data 内文件。
- Agent 工具不暴露任意文件、URL、SQL 或命令；删除/安装类操作需 DSH approval，失败关闭。
