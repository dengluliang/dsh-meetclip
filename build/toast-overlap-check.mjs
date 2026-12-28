// 校验底部两条提示（剪贴板提示 .mc-clip-suggest / 撤销条 .mc-pack-undo）不会互相盖住。
// 用法：node build/toast-overlap-check.mjs
// 先按旧样式（提示条固定 bottom:78px）量一次，确认冲突真的存在；
// 再撤掉旧样式量一次，确认提示条被抬高、按钮能点。两次都出图。
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.OVERLAP_PORT || 8891)
const BASE = `http://127.0.0.1:${PORT}`
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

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

// 注意：预览 HTML 用 `../client.js` 反引到项目根，所以静态服务必须挂在项目根上。
const root = path.resolve(here, '..')
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
const profile = mkdtempSync(path.join(tmpdir(), 'dsh-overlap-'))
const chrome = spawn(chromePath, [
  '--headless=new',
  '--no-sandbox',
  '--disable-gpu',
  '--disable-crash-reporter',
  '--disable-breakpad',
  '--hide-scrollbars',
  '--no-first-run',
  '--force-device-scale-factor=2',
  '--remote-debugging-port=9334',
  `--user-data-dir=${profile}`,
  '--window-size=1440,1000',
  'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] })

const log = []
const ok = (label, extra = '') => { log.push(`PASS ${label}${extra ? ' — ' + extra : ''}`); console.log(`PASS ${label}${extra ? ' — ' + extra : ''}`) }
const fail = (label, extra = '') => { log.push(`FAIL ${label}${extra ? ' — ' + extra : ''}`); console.log(`FAIL ${label}${extra ? ' — ' + extra : ''}`) }

try {
  for (let i = 0; i < 50; i += 1) {
    try {
      const probe = await fetch(`${BASE}/build/clipboard-suggest-preview.html`)
      if (probe.ok) break
    } catch {}
    await sleep(200)
  }

  let pageWs = ''
  for (let i = 0; i < 80; i += 1) {
    try {
      const list = await (await fetch('http://127.0.0.1:9334/json/list')).json()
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
    return file
  }

  // ?demo=multi：剪贴板里躺着 4 条视频链接，等轮询把它识别成批量提示条。
  await cdp.send('Page.navigate', { url: `${BASE}/build/clipboard-suggest-preview.html?demo=multi` })
  await sleep(4200)

  const pill = await evaluate(`(() => {
    const node = document.querySelector('.mc-clip-suggest')
    return node ? node.innerText.replace(/\\s+/g, ' ').trim() : ''
  })()`)
  if (!pill.includes('识别到 4 条视频链接')) throw new Error('预览页没渲染出批量提示条，实际=' + JSON.stringify(pill))
  ok('预览页渲染出批量提示条', pill)

  // 往 .mc-home 里塞一条真实的撤销条（与 HomePage 里 packUndo 分支结构一致）。
  const injected = await evaluate(`(() => {
    const home = document.querySelector('.mc-home')
    if (!home) return 'no-home'
    const undo = document.createElement('div')
    undo.className = 'mc-pack-undo'
    undo.setAttribute('role', 'status')
    undo.innerHTML = '<span>已删除 1 张卡片，撤销可恢复</span><button type="button">撤销</button>'
    home.appendChild(undo)
    return 'ok'
  })()`)
  if (injected !== 'ok') throw new Error('注入撤销条失败：' + injected)
  await sleep(400)

  const measure = () => evaluate(`(() => {
    const rect = (selector) => {
      const node = document.querySelector(selector)
      if (!node) return null
      const box = node.getBoundingClientRect()
      return { top: Math.round(box.top), bottom: Math.round(box.bottom), left: Math.round(box.left), right: Math.round(box.right) }
    }
    const pill = rect('.mc-clip-suggest')
    const undo = rect('.mc-pack-undo')
    if (!pill || !undo) return JSON.stringify({ pill, undo })
    const overlapY = Math.min(pill.bottom, undo.bottom) - Math.max(pill.top, undo.top)
    const overlapX = Math.min(pill.right, undo.right) - Math.max(pill.left, undo.left)
    const go = document.querySelector('.mc-clip-suggest-go')
    const goBox = go.getBoundingClientRect()
    const hit = document.elementFromPoint(goBox.left + goBox.width / 2, goBox.top + goBox.height / 2)
    const clickable = Boolean(hit && (hit === go || go.contains(hit)))
    return JSON.stringify({
      pill, undo, overlapY, overlapX,
      hit: overlapY > 0 && overlapX > 0,
      clickable,
      covering: clickable ? '' : String((hit && hit.className) || (hit && hit.tagName) || 'none')
    })
  })()`)

  // ① 旧样式：提示条固定在 bottom:78px，层级还是 z-index:31（撤销条 35 压在它上面）。
  // 后来提示条统一走 var(--mc-z-toast)（40），就算位置重叠也轮不到撤销条盖住它 ——
  // 所以复现时必须把旧的层级一起写回去，否则量到的不是「旧样式」。
  await evaluate(`(() => {
    const style = document.createElement('style')
    style.id = 'legacy-lane'
    style.textContent = '.mc-home:has(> .mc-pack-undo) .mc-clip-suggest { bottom: 78px !important; z-index: 31 !important; }'
    document.head.appendChild(style)
    return 'ok'
  })()`)
  await sleep(300)
  const before = JSON.parse(await measure())
  const beforeShot = await shot('toast-overlap-before.png')
  console.log('旧样式量得：', JSON.stringify(before))
  if (!before.hit) throw new Error('旧样式下两条提示没有重叠，说明样本没构造出来：' + JSON.stringify(before))
  if (before.clickable) throw new Error('旧样式下按钮居然还能点，说明命中的不是同一层：' + JSON.stringify(before))
  ok('复现：撤销条盖住提示条', `纵向重叠 ${before.overlapY}px，点按钮命中 ${before.covering}`)

  // ② 新样式：撤掉覆盖，走 :has() 抬升规则
  await evaluate(`(() => { document.querySelector('#legacy-lane')?.remove(); return 'ok' })()`)
  await sleep(300)
  const after = JSON.parse(await measure())
  const afterShot = await shot('toast-overlap-after.png')
  console.log('新样式量得：', JSON.stringify(after))
  if (after.hit) throw new Error('新样式下两条提示仍然重叠：' + JSON.stringify(after))
  if (!after.clickable) throw new Error('新样式下「批量导入」仍被遮挡：' + JSON.stringify(after))
  ok('修复后不再重叠', `提示条上移，间距 ${Math.round(after.undo.bottom - after.pill.top)}px，「批量导入」可点`)
  console.log('截图：', beforeShot, afterShot)
} finally {
  chrome.kill('SIGKILL')
  server.kill('SIGKILL')
  try { rmSync(profile, { recursive: true, force: true }) } catch {}
  const failed = log.filter((row) => row.startsWith('FAIL'))
  console.log('\n' + log.join('\n'))
  console.log(`\n合计 ${log.length} 项，失败 ${failed.length} 项`)
  if (failed.length) process.exitCode = 1
}
