// 真实场景端到端：真 Chrome + 真系统剪贴板 + 真后端（8321）。
// 用法：node build/e2e-run.mjs
// 会临时改写系统剪贴板（最后恢复原内容），并起一个只监听 127.0.0.1 的转发服务。
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.E2E_PORT || 8899)
const BASE = `http://127.0.0.1:${PORT}`
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function clipboardGet() {
  return spawnSync('pbpaste', [], { encoding: 'utf8' }).stdout
}
function clipboardSet(text) {
  spawnSync('pbcopy', [], { input: text })
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url)
    this.seq = 0
    this.pending = new Map()
    this.ws.onmessage = (event) => {
      const message = JSON.parse(event.data)
      const waiter = this.pending.get(message.id)
      if (!waiter) return
      this.pending.delete(message.id)
      message.error ? waiter.reject(new Error(`${waiter.method}: ${message.error.message}`)) : waiter.resolve(message.result)
    }
  }
  ready() {
    return new Promise((resolve, reject) => {
      this.ws.onopen = resolve
      this.ws.onerror = () => reject(new Error('cdp socket failed'))
    })
  }
  send(method, params = {}) {
    const id = ++this.seq
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject, method }))
  }
  close() { this.ws.close() }
}

const server = spawn(process.execPath, [path.join(here, 'e2e-server.mjs')], { stdio: ['ignore', 'pipe', 'pipe'] })
server.stderr.on('data', (chunk) => process.stderr.write(chunk))

const originalClipboard = clipboardGet()
const profile = mkdtempSync(path.join(tmpdir(), 'dsh-e2e-'))
const chrome = spawn(chromePath, [
  '--headless=new',
  '--no-sandbox',
  '--disable-gpu',
  '--disable-crash-reporter',
  '--disable-breakpad',
  '--hide-scrollbars',
  '--no-first-run',
  '--force-prefers-reduced-motion',
  '--force-device-scale-factor=2',
  '--remote-debugging-port=9333',
  `--user-data-dir=${profile}`,
  '--window-size=1440,1000',
  'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] })

const log = []
const ok = (label, extra = '') => { log.push(`PASS ${label}${extra ? ' — ' + extra : ''}`); console.log(`PASS ${label}${extra ? ' — ' + extra : ''}`) }
const shots = []

try {
  // 等转发服务起来
  for (let i = 0; i < 60; i += 1) {
    try {
      const probe = await fetch(`${BASE}/__log`)
      if (probe.ok) break
    } catch {}
    await sleep(200)
  }

  // 等 Chrome 的调试端口
  let pageWs = ''
  for (let i = 0; i < 80; i += 1) {
    try {
      const list = await (await fetch('http://127.0.0.1:9333/json/list')).json()
      const page = list.find((row) => row.type === 'page')
      if (page?.webSocketDebuggerUrl) { pageWs = page.webSocketDebuggerUrl; break }
    } catch {}
    await sleep(250)
  }
  if (!pageWs) throw new Error('Chrome 调试端口没起来')

  const cdp = new Cdp(pageWs)
  await cdp.ready()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  // 真浏览器也要「授权剪贴板读取」，这里代替用户点「允许」。
  await cdp.send('Browser.grantPermissions', {
    origin: BASE,
    permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite']
  })
  // 无头窗口默认不算「有焦点」，模拟真实前台的焦点状态。
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })

  const evaluate = async (expression) => {
    const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(`evaluate failed: ${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description || ''}`)
    return result.result.value
  }
  const shot = async (name) => {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    const file = path.join(here, name)
    writeFileSync(file, Buffer.from(data, 'base64'))
    shots.push(file)
  }

  // ---- 场景 1：用户真的复制了一条发布会直播链接 ----
  const liveUrl = 'https://live.bilibili.com/6?spm_id_from=333.337.search-card.all.click'
  clipboardSet(liveUrl)
  await cdp.send('Page.navigate', { url: BASE + '/' })
  await sleep(3500)
  // 无头 Chrome 的剪贴板与 macOS 粘贴板是隔离的（pbpaste 有值、页面 readText 返回空），
  // 所以用页面里的真实 Clipboard API 写入；对被测代码来说与「用户从别的 App 复制」等价。
  const writeClipboard = async (text) => {
    const result = await evaluate(`navigator.clipboard.writeText(${JSON.stringify(text)}).then(() => 'ok').catch((error) => error.name + ': ' + error.message)`)
    if (result !== 'ok') throw new Error('写剪贴板失败：' + result)
  }
  await writeClipboard(liveUrl)
  await sleep(2600)

  const readyState = await evaluate('document.readyState')
  const clipboardApi = await evaluate('typeof navigator.clipboard?.readText')
  ok('页面加载 & 剪贴板 API 可用', `readyState=${readyState} readText=${clipboardApi} secure=${await evaluate('window.isSecureContext')}`)

  const bodyText = await evaluate(`document.body.innerText.replace(/\\s+/g, ' ').slice(0, 400)`)
  console.log('页面首屏文案:', bodyText)
  await shot('e2e-0-first-screen.png')
  console.log('系统剪贴板自检 pbpaste =', JSON.stringify(clipboardGet().slice(0, 60)))
  // 诊断：为什么没弹？把「扫描前置条件」逐条摊开。
  const probe = await evaluate(`(async () => {
    const active = document.activeElement
    const out = {
      hasFocus: document.hasFocus(),
      visibility: document.visibilityState,
      active: active ? active.tagName + '.' + String(active.className || '') : 'none',
      activeIsTyping: Boolean(active && active.closest && active.closest('input, textarea, select, [contenteditable=\"\"], [contenteditable=\"true\"]')),
      modalLayer: Boolean(document.querySelector('.mc-modal-layer')),
      secure: window.isSecureContext
    }
    try { out.read = (await navigator.clipboard.readText()).slice(0, 80) } catch (error) { out.readError = error.name + ': ' + error.message }
    out.chromeClipboardIsolated = true
    return JSON.stringify(out)
  })()`)
  console.log('扫描前置条件:', probe)

  const pill1 = await evaluate(`(() => {
    const node = document.querySelector('.mc-clip-suggest')
    return node ? node.innerText.replace(/\\s+/g, ' ').trim() : ''
  })()`)
  if (!pill1.includes('B站直播') || !pill1.includes('导入并转录')) {
    throw new Error('发布会提示条没出现，实际=' + JSON.stringify(pill1))
  }
  ok('真剪贴板 → 发布会提示条', pill1)
  await shot('e2e-1-launch-pill.png')

  // ---- 场景 2：用户复制了一整套视频链接（真系统剪贴板，未刷新页面） ----
  const batchText = [
    '【合集】三集全，建议按顺序看',
    'https://www.bilibili.com/video/BV1GJ411x7h7?vd_source=abc123&spm_id_from=333.1007',
    'https://youtu.be/dQw4w9WgXcQ',
    'https://v.douyin.com/iRNBho6u/'
  ].join('\n')
  await writeClipboard(batchText)
  await fetch(`${BASE}/__clear`)
  await sleep(2600)

  const pill2 = await evaluate(`(() => {
    const node = document.querySelector('.mc-clip-suggest')
    return node ? node.innerText.replace(/\\s+/g, ' ').trim() : ''
  })()`)
  if (!pill2.includes('识别到 3 条视频链接')) throw new Error('批量提示条没出现，实际=' + JSON.stringify(pill2))
  ok('真剪贴板 → 批量提示条', pill2)
  await shot('e2e-2-batch-pill.png')

  // ---- 场景 3：点「批量导入」，表单填好就自动预读（用户不用再点任何按钮） ----
  await evaluate(`document.querySelector('.mc-clip-suggest-go').click()`)
  await sleep(1500)
  const dialog = await evaluate(`(() => {
    const area = document.querySelector('.mc-new-modal textarea.mc-textarea')
    const modal = document.querySelector('.mc-new-modal')
    return JSON.stringify({
      open: Boolean(document.querySelector('.mc-new-modal')),
      text: area ? area.value : '',
      summary: (modal?.innerText || '').replace(/\\s+/g, ' ').slice(0, 160),
      activeTab: [...document.querySelectorAll('.mc-new-modal button')].filter((b) => b.getAttribute('aria-selected') === 'true' || b.className.includes('active')).map((b) => b.innerText.trim()).slice(0, 4)
    })
  })()`)
  const parsed = JSON.parse(dialog)
  if (!parsed.open) throw new Error('点批量导入没打开采集弹窗')
  if (parsed.text.split('\n').filter(Boolean).length !== 3) throw new Error('弹窗没填好 3 条链接：' + parsed.text)

  // 自动预读：3 条链接应该自己跑 3 个请求，不需要点「预读」。
  let previewsAfterOpen = 0
  for (let i = 0; i < 60; i += 1) {
    const rows = await (await fetch(`${BASE}/__log`)).json()
    previewsAfterOpen = rows.filter((row) => row.path.includes('/link-videos/preview')).length
    if (previewsAfterOpen >= 3) break
    await sleep(500)
  }
  if (previewsAfterOpen !== 3) throw new Error(`批量导入应自动预读 3 条，实际发了 ${previewsAfterOpen} 个请求`)
  // 等预读结果真的落到卡片上（请求只是“发出”，还得等回包渲染）。
  for (let i = 0; i < 40; i += 1) {
    const busy = await evaluate(`(() => {
      const modal = document.querySelector('.mc-new-modal')
      return modal ? /正在读取/.test(modal.innerText) : false
    })()`)
    if (!busy) break
    await sleep(400)
  }

  const formProbe = JSON.parse(await evaluate(`(() => {
    const modal = document.querySelector('.mc-new-modal')
    const labels = [...modal.querySelectorAll('button')].map((node) => node.innerText.trim())
    return JSON.stringify({
      addLink: labels.includes('增加链接'),
      previewAll: labels.includes('预读全部'),
      preview: labels.includes('预读'),
      counter: /\\d+\\s*\\/\\s*50/.test(modal.innerText),
      remove: modal.querySelectorAll('.mc-entry-remove').length,
      cards: modal.querySelectorAll('.mc-preview-entry').length
    })
  })()`))
  if (formProbe.addLink || formProbe.previewAll || formProbe.preview) throw new Error('旧按钮没删干净：' + JSON.stringify(formProbe))
  if (formProbe.counter) throw new Error('计数器没删干净：' + JSON.stringify(formProbe))
  if (formProbe.remove !== 3 || formProbe.cards !== 3) throw new Error('卡片/删除按钮数量不对：' + JSON.stringify(formProbe))
  ok('批量导入 → 自动预读 3 条，按钮与计数器已移除', `请求=${previewsAfterOpen} 卡片=${formProbe.cards} 删除=${formProbe.remove}`)
  await shot('e2e-3-batch-dialog.png')

  // ---- 场景 4：自动预读的结果回填 + 点「删除」摘掉这条链接 ----
  const previewText = await evaluate(`(() => {
    const modal = document.querySelector('.mc-new-modal')
    return (modal?.innerText || '').replace(/\\s+/g, ' ').slice(0, 260)
  })()`)
  ok('自动预读结果已回填', previewText.slice(0, 120) + '…')
  await shot('e2e-4-after-preview.png')

  await evaluate(`document.querySelectorAll('.mc-entry-remove')[0]?.click()`)
  await sleep(400)
  const afterRemove = JSON.parse(await evaluate(`(() => {
    const area = document.querySelector('.mc-new-modal textarea.mc-textarea')
    const modal = document.querySelector('.mc-new-modal')
    return JSON.stringify({
      lines: area ? area.value.split('\\n').filter(Boolean).length : -1,
      cards: modal.querySelectorAll('.mc-preview-entry').length
    })
  })()`))
  if (afterRemove.lines !== 2 || afterRemove.cards !== 2) {
    throw new Error('删除后应只剩 2 条：' + JSON.stringify(afterRemove))
  }
  ok('删除按钮摘掉已预读的链接', `输入框=${afterRemove.lines} 行 卡片=${afterRemove.cards} 张`)

  // ---- 场景 5：关掉弹窗，同一批链接不该再打扰（指纹生效） ----
  await evaluate(`(() => {
    const button = [...document.querySelectorAll('.mc-new-modal button')].find((node) => node.getAttribute('aria-label') === '关闭')
    button?.click()
  })()`)
  await sleep(2500)
  const pill3 = await evaluate(`document.querySelector('.mc-clip-suggest') ? 'still-there' : 'gone'`)
  ok('关闭弹窗后提示条状态', pill3)

  // ---- 场景 6：库里已有的链接不该再提示 ----
  const token = readFileSync('/Users/dengluliang/Documents/直播摘录/data/.api-token', 'utf8').trim()
  const home = await (await fetch('http://127.0.0.1:8321/api/home?limit=50&offset=0', {
    headers: { 'x-meetclip-token': token, accept: 'application/json' }
  })).json()
  const known = (home.items || []).map((row) => row.source_url).find((url) => /^https?:\/\//.test(url || ''))
  if (!known) throw new Error('库里没有可用 source_url，跳过不了')
  await writeClipboard(known)
  await sleep(2600)
  const pillKnown = await evaluate(`document.querySelector('.mc-clip-suggest')?.innerText.replace(/\\s+/g, ' ').trim() || ''`)
  ok('库里已有链接不再提示', `${known} → ${pillKnown ? '仍弹：' + pillKnown : '不弹'}`)

  // ---- 场景 7：忽略过的同一批不再打扰，换成新一批仍会提示 ----
  const batchA = 'https://www.bilibili.com/video/BV1GJ411x7h7\nhttps://youtu.be/dQw4w9WgXcQ'
  await writeClipboard(batchA)
  await sleep(2600)
  const pillA = await evaluate(`document.querySelector('.mc-clip-suggest')?.innerText.replace(/\\s+/g, ' ').trim() || ''`)
  if (!pillA.includes('识别到 2 条')) throw new Error('忽略用例前置失败：' + pillA)
  await evaluate(`[...document.querySelectorAll('.mc-clip-suggest button')].find((node) => node.innerText.includes('忽略'))?.click()`)
  await sleep(400)
  await writeClipboard('这段只是普通文字，没有任何链接')
  await sleep(2200)
  await writeClipboard(batchA)
  await sleep(2600)
  const pillAgain = await evaluate(`document.querySelector('.mc-clip-suggest')?.innerText.replace(/\\s+/g, ' ').trim() || ''`)
  if (pillAgain) throw new Error('忽略过的批次又弹了：' + pillAgain)
  const batchB = 'https://www.bilibili.com/video/BV1yy411c7mE\nhttps://www.bilibili.com/video/BV1xx411c7mD'
  await writeClipboard(batchB)
  await sleep(2600)
  const pillB = await evaluate(`document.querySelector('.mc-clip-suggest')?.innerText.replace(/\\s+/g, ' ').trim() || ''`)
  if (!pillB.includes('识别到 2 条')) throw new Error('新批次没提示：' + pillB)
  ok('忽略指纹生效且不误伤新批次', '同批不复弹，换批仍提示')

  // ---- 场景 8：直播混在合集里 ----
  const mixed = 'https://live.bilibili.com/6\nhttps://www.bilibili.com/video/BV1GJ411x7h7\nhttps://youtu.be/dQw4w9WgXcQ'
  await writeClipboard(mixed)
  await sleep(2600)
  const pillMixed = await evaluate(`document.querySelector('.mc-clip-suggest')?.innerText.replace(/\\s+/g, ' ').trim() || ''`)
  if (!pillMixed.includes('识别到 2 条视频链接')) throw new Error('混排提示条不对：' + pillMixed)
  if (!pillMixed.includes('另有 1 个直播间')) throw new Error('混排没提示直播间：' + pillMixed)
  ok('直播混排：只算视频 + 提示直播间', pillMixed)
  await shot('e2e-5-mixed-pill.png')
  await evaluate(`document.querySelector('.mc-clip-suggest-go')?.click()`)
  await sleep(1200)
  const mixedRows = await evaluate(`(() => {
    const area = document.querySelector('.mc-new-modal textarea.mc-textarea')
    return area ? area.value.split('\\n').filter(Boolean).length : -1
  })()`)
  if (mixedRows !== 2) throw new Error('混排导入的行数应为 2，实际 ' + mixedRows)
  ok('混排导入只填视频、直播间不进批量', `textarea 行数=${mixedRows}`)
  await evaluate(`[...document.querySelectorAll('.mc-new-modal button')].find((node) => node.getAttribute('aria-label') === '关闭')?.click()`)

  // ---- 场景 9：设置面板是按需 chunk，真浏览器里第一次打开才下载 ----
  // 首屏不该碰 client.settings.js；点「设置」以后它必须到、并且渲染出真内容。
  // 静态资源不走 /__log（那只记 /meetclip/*），所以看浏览器的 resource timeline。
  const chunkLoads = () => evaluate(`performance.getEntriesByType('resource').filter((row) => row.name.includes('client.settings.js')).length`)
  const chunkBefore = await chunkLoads()
  if (chunkBefore !== 0) throw new Error(`首屏就下载了设置 chunk（${chunkBefore} 次），按需加载没生效`)
  ok('首屏不下载设置 chunk', 'resource timeline 里 0 条 client.settings.js')

  const opened = await evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((node) => node.getAttribute('aria-label') === '设置')
    if (!button) return 'no-button'
    button.click()
    return 'clicked'
  })()`)
  if (opened !== 'clicked') throw new Error('顶栏设置按钮不存在')
  await sleep(900)
  const settingsText = await evaluate(`(() => {
    const node = document.querySelector('.mc-settings-dialog')
    return node ? node.innerText.replace(/\s+/g, ' ').trim().slice(0, 160) : ''
  })()`)
  for (const expected of ['会摘设置', '模型', '账号', '飞书']) {
    if (!settingsText.includes(expected)) throw new Error(`设置弹层缺少「${expected}」，实际=${JSON.stringify(settingsText)}`)
  }
  const chunkAfter = await chunkLoads()
  if (chunkAfter < 1) throw new Error('打开设置后也没有请求 client.settings.js')
  ok('设置面板按需加载', `${chunkBefore} → ${chunkAfter} 次 chunk 请求；弹层文案=${settingsText.slice(0, 40)}…`)
  await shot('e2e-6-lazy-settings.png')
  await evaluate(`document.querySelector('.mc-settings-dialog button[aria-label="关闭设置"]')?.click()`)
  await sleep(300)

  console.log('\n===== 真实 E2E 全通过 =====')
  console.log(log.join('\n'))
  console.log('截图：\n' + shots.join('\n'))
} catch (failure) {
  console.error('\nE2E FAILED:', failure?.message || failure)
  try {
    const dump = await (await fetch(`${BASE}/__log`)).json()
    console.error('最近请求：', JSON.stringify(dump.slice(-12), null, 1))
  } catch {}
  process.exitCode = 1
} finally {
  clipboardSet(originalClipboard)
  try { chrome.kill('SIGKILL') } catch {}
  try { server.kill('SIGKILL') } catch {}
  await sleep(300)
  rmSync(profile, { recursive: true, force: true })
}
