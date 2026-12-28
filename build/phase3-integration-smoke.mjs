// Phase 3 browser acceptance: real business modals on real screens, driven by
// real pointer/keyboard events against deterministic in-page fetch mocks.
//
// Usage: node build/phase3-integration-smoke.mjs [--no-build]
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const port = Number(process.env.PHASE3_SMOKE_PORT || 9394)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const checks = []
const errors = []

if (!process.argv.includes('--no-build')) {
  const result = spawnSync(process.execPath, [path.join(here, 'build-journey-preview.mjs')], {
    cwd: root, stdio: ['ignore', 'ignore', 'inherit']
  })
  if (result.status !== 0) throw new Error('journey preview build failed')
}

function check(condition, message) {
  if (!condition) throw new Error(message)
  checks.push(message)
  console.log(`  ok  ${message}`)
}

const profile = mkdtempSync(path.join(tmpdir(), 'meetclip-phase3-'))
const chrome = spawn(chromePath, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--allow-file-access-from-files', '--no-first-run', '--disable-crash-reporter',
  '--disable-breakpad', '--force-device-scale-factor=1',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  `--user-data-dir=${profile}`, '--window-size=1440,1000',
  `--remote-debugging-port=${port}`, 'about:blank'
], { stdio: 'ignore' })

let socket
let seq = 1
const pending = new Map()

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = seq++
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const response = await send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true, userGesture: true
  })
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text)
  }
  return response.result?.value
}

async function waitFor(fn, message, timeout = 8000, interval = 50) {
  const started = Date.now()
  let last
  while (Date.now() - started < timeout) {
    try {
      if (await fn()) return true
    } catch (failure) {
      last = failure
    }
    await sleep(interval)
  }
  throw new Error(`${message}${last ? ` (${last.message})` : ''}`)
}

const arg = (value) => JSON.stringify(value)
const count = (selector) => evaluate(`document.querySelectorAll(${arg(selector)}).length`)
const text = async (selector) => (await evaluate(`(document.querySelector(${arg(selector)})?.textContent || '').trim()`)) || ''
const active = (selector) => evaluate(`(() => { const el = document.querySelector(${arg(selector)}); return !!el && (el === document.activeElement || el.contains(document.activeElement)) })()`)

async function pointOf(selector, textNeedle = null) {
  return evaluate(`(() => {
    const els = Array.from(document.querySelectorAll(${arg(selector)}))
    const el = ${textNeedle ? `els.find((row) => (row.textContent || '').includes(${arg(textNeedle)}))` : 'els[0]'}
    if (!el) throw new Error('missing target: ' + ${arg(selector)} ${textNeedle ? `+ ' / ' + ${arg(textNeedle)}` : ''})
    if (!el.closest('[role="menu"], .mc-ui-menu, .mc-ui-popover, .mc-ui-tooltip, .mc-ui-dialog')) el.scrollIntoView({ block: 'center', behavior: 'instant' })
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) throw new Error('target has no size: ' + ${arg(selector)})
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    const hit = document.elementFromPoint(x, y)
    return {
      x, y,
      hitOk: hit === el || el.contains(hit),
      hit: hit ? hit.tagName + '.' + String(hit.className).slice(0, 80) : null
    }
  })()`)
}

async function mouseClick(selector, textNeedle = null) {
  const point = await pointOf(selector, textNeedle)
  if (!point.hitOk) {
    throw new Error(`click target is covered: ${selector}${textNeedle ? ' / ' + textNeedle : ''} at ${JSON.stringify(point)}`)
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1 })
  await sleep(90)
}

async function openContextMenu(selector) {
  await evaluate(`(() => {
    const el = document.querySelector(${arg(selector)})
    if (!el) throw new Error('missing context target: ' + ${arg(selector)})
    el.scrollIntoView({ block: 'center', behavior: 'instant' })
    const rect = el.getBoundingClientRect()
    el.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2,
      clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2
    }))
    return true
  })()`)
  await sleep(90)
}

const KEYS = {
  Escape: { code: 'Escape', keyCode: 27 },
  Enter: { code: 'Enter', keyCode: 13 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 }
}

async function pressKey(name) {
  const key = KEYS[name]
  const payload = {
    key: key.key ?? name, code: key.code, windowsVirtualKeyCode: key.keyCode,
    nativeVirtualKeyCode: key.keyCode
  }
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...payload })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...payload })
  await sleep(70)
}

async function navigate(scene, readySelector) {
  await send('Page.navigate', { url: `${pathToFileURL(path.join(here, 'journey-preview.html')).href}?scene=${scene}` })
  await waitFor(async () => evaluate(`!document.getElementById('ERR') && !!document.querySelector(${arg(readySelector)})`), `${scene} screen ready`)
}

async function showFeed() {
  if (await count('.mc-home.is-scatter') !== 1) return
  await evaluate(`(() => {
    const tab = [...document.querySelectorAll('[role="tab"]')].find((el) => el.textContent.trim() === '信息流')
    if (!tab) throw new Error('feed tab missing')
    tab.click()
    return true
  })()`)
  await waitFor(async () => (await count('.mc-home.is-feed')) === 1, 'home feed mode')
}

const dialogGone = () => waitFor(async () => (await count('.mc-ui-dialog')) === 0, 'dialog closes')
const dialogOpen = (selector = '.mc-ui-dialog') => waitFor(async () => (await count(selector)) === 1, `${selector} opens`)

async function screenshot(name) {
  if (!process.env.PHASE3_SHOTS) return
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(path.join(root, 'evidence', name), Buffer.from(data, 'base64'))
}

function recordResult(extra) {
  mkdirSync(path.join(root, 'evidence'), { recursive: true })
  writeFileSync(path.join(root, 'evidence', 'phase3-integration-verify.json'), JSON.stringify({
    generatedAt: new Date().toISOString(), ...extra, checks, errors
  }, null, 2) + '\n')
}

try {
  await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`)
    if (!response.ok) return null
    const list = await response.json()
    return list.find((item) => item.type === 'page' && item.webSocketDebuggerUrl) || null
  }, 'Chrome DevTools endpoint', 15000)
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const target = list.find((item) => item.type === 'page' && item.webSocketDebuggerUrl)
  socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const waiter = pending.get(message.id)
      pending.delete(message.id)
      message.error ? waiter.reject(new Error(message.error.message)) : waiter.resolve(message.result)
      return
    }
    if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails?.exception?.description || message.params.exceptionDetails?.text || 'runtime exception')
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map((item) => item.value ?? item.description ?? '').join(' '))
    }
  })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

  // 1. Help: Dialog focus/Esc/focus return, then Help → NewCapture handoff.
  await navigate('home', '.mc-home-plus')
  await mouseClick('[aria-label="使用指南"]')
  await dialogOpen('.mc-ui-dialog.mc-help-dialog')
  await waitFor(() => active('.mc-ui-dialog.mc-help-dialog'), 'help dialog focus')
  check((await text('.mc-help-dialog')).includes('会摘怎么用'), 'help dialog renders its content')
  check(await count('.mc-modal-layer') === 0, 'help no longer renders the legacy modal layer')
  await screenshot('phase3-help-dialog.png')
  await pressKey('Escape')
  await dialogGone()
  await waitFor(() => active('[aria-label="使用指南"]'), 'help restores focus to trigger')
  check(true, 'help: Esc closes and returns focus to the topbar trigger')

  await mouseClick('[aria-label="使用指南"]')
  await dialogOpen('.mc-ui-dialog.mc-help-dialog')
  await mouseClick('.mc-help-entries button', '发布会直播')
  await waitFor(async () => (await count('.mc-ui-dialog.mc-new-modal')) === 1, 'new capture opens from help')
  await waitFor(() => active('.mc-new-modal'), 'new capture focus')
  check(await count('.mc-new-tabs [role="tab"]') === 4, 'help entry opens the unified new-capture dialog with four tabs')
  await screenshot('phase3-new-capture-dialog.png')
  await pressKey('Escape')
  await dialogGone()
  check(true, 'new capture dialog: Esc closes it')

  // 2. Settings through the real Deferred → SettingsDialog path (preview shim).
  await navigate('home', '.mc-home-plus')
  await mouseClick('[aria-label="设置"]')
  await dialogOpen('.mc-ui-dialog.mc-settings-dialog')
  await waitFor(async () => (await count('.mc-settings-dialog .mc-settings-shell')) === 1, 'settings chunk content arrives', 8000)
  check(await count('.mc-ui-dialog') === 1, 'Deferred loading → SettingsDialog keeps a single dialog shell')
  check(await count('.mc-deferred-note') === 0, 'settings loading placeholder is replaced')
  await screenshot('phase3-settings-dialog.png')
  await pressKey('Escape')
  await dialogGone()
  await waitFor(() => active('[aria-label="设置"]'), 'settings restores focus to trigger')
  check(true, 'settings: content loads in the same dialog and Esc returns focus to the topbar trigger')

  // 3. SearchSurface: server results, scope chips, Esc/focus and keyboard select.
  await navigate('home', '.mc-home-plus')
  await mouseClick('[data-testid="topbar-search"]')
  await dialogOpen('.mc-ui-dialog.mc-ui-search-dialog')
  await waitFor(() => active('.mc-ui-search-input'), 'search input focus')
  await send('Input.insertText', { text: '发布会' })
  await waitFor(async () => (await text('.mc-ui-search-dialog')).includes('小鹏科技日'), 'search results render')
  check(await count('.mc-ui-search-item') === 2, 'search renders server results inside SearchSurface')
  check((await text('.mc-ui-search-foot')).includes('2 条结果'), 'search keeps the server total in the footer')
  check(await count('.mc-ui-search-filters .mc-ui-chip') >= 2, 'search exposes scope chips')
  await screenshot('phase3-search-dialog.png')
  await pressKey('Escape')
  await dialogGone()
  await waitFor(() => active('[data-testid="topbar-search"]'), 'search restores focus to trigger')
  check(true, 'search: Esc closes and returns focus to the topbar trigger')

  await mouseClick('[data-testid="topbar-search"]')
  await dialogOpen('.mc-ui-dialog.mc-ui-search-dialog')
  await waitFor(() => active('.mc-ui-search-input'), 'search input refocus')
  await send('Input.insertText', { text: '发布会' })
  await waitFor(async () => (await count('.mc-ui-search-item')) === 2, 'search results ready for keyboard')
  await pressKey('ArrowDown')
  await pressKey('Enter')
  await waitFor(async () => (await count('.mc-ui-search-dialog')) === 0, 'search closes after Enter')
  await waitFor(async () => (await count('.mc-workspace')) === 1, 'search result opens the library view')
  check(true, 'search: Enter opens the selected result and closes the surface')

  // 4. RecordsBrowser delete confirmation uses ConfirmDialog.
  await navigate('home', '.mc-home-plus')
  await showFeed()
  await mouseClick('.mc-topbar-nav button', '记录')
  await waitFor(async () => (await count('.mc-item')) > 0, 'records screen ready')
  await openContextMenu('.mc-item')
  await waitFor(async () => (await count('[role="menu"]')) === 1, 'record context menu opens')
  await mouseClick('[role="menuitem"]', '删除…')
  await dialogOpen('.mc-ui-dialog--confirm')
  check((await text('.mc-ui-dialog--confirm')).includes('移到废纸篓'), 'record delete confirmation uses ConfirmDialog')
  check(await count('.mc-ui-dialog--confirm .mc-ui-button[data-variant="danger"]') === 1, 'destructive confirm keeps danger styling')
  await waitFor(() => active('.mc-ui-dialog--confirm'), 'confirm focus')
  await screenshot('phase3-confirm-dialog.png')
  await pressKey('Escape')
  await dialogGone()
  check(true, 'confirm: Esc cancels without deleting')

  // 5. SessionDetail export + retranscribe dialogs.
  await navigate('record', '.mc-more button')
  await mouseClick('.mc-more button')
  await waitFor(async () => (await count('[role="menu"]')) === 1, 'detail menu opens')
  await mouseClick('[role="menuitem"]', '导出 Markdown / 字幕 / Word…')
  await waitFor(async () => (await count('.mc-export-text')) === 1, 'export dialog opens')
  check((await text('.mc-export-text')).includes('导出内容测试'), 'export dialog renders markdown')
  await waitFor(() => active('.mc-ui-dialog'), 'export dialog focus')
  await pressKey('Escape')
  await dialogGone()
  check(true, 'export: Esc closes the dialog')

  await mouseClick('button', '转写选项')
  await dialogOpen('.mc-ui-dialog.mc-event-editor')
  check((await text('.mc-ui-dialog.mc-event-editor')).includes('转写选项'), 'retranscribe options open in the unified dialog')
  await pressKey('Escape')
  await dialogGone()
  check(true, 'retranscribe options: Esc closes the dialog')

  // 6. Pack overlay: unified shell, geometry, Esc + focus return.
  await navigate('pack', '#open-pack')
  await mouseClick('#open-pack')
  await dialogOpen('.mc-ui-dialog.mc-pack-modal')
  check(await evaluate(`document.querySelector('.mc-ui-dialog.mc-pack-modal')?.getAttribute('aria-label')?.includes('测试卡包')`), 'pack overlay renders in the unified dialog')
  check(await count('.mc-pack-modal .mc-ui-sortable-row') === 4, 'pack overlay renders four sortable members')
  check(await evaluate(`document.querySelector('.mc-ui-dialog.mc-pack-modal').getBoundingClientRect().width >= 900`), 'pack overlay keeps its wide layout')
  await waitFor(() => active('.mc-ui-dialog.mc-pack-modal'), 'pack dialog focus')
  await screenshot('phase3-pack-dialog.png')
  await pressKey('Escape')
  await dialogGone()
  await waitFor(() => active('#open-pack'), 'pack restores focus to trigger')
  check(true, 'pack: Esc closes and returns focus to its opener')

  // 7. Batch overlay: appending Esc nuance then close.
  await navigate('batch', '#open-batch')
  await mouseClick('#open-batch')
  await dialogOpen('.mc-ui-dialog.mc-batch-modal')
  check((await text('.mc-ui-dialog.mc-batch-modal')).includes('测试批次'), 'batch overlay renders in the unified dialog')
  check(await evaluate(`document.querySelector('.mc-ui-dialog.mc-batch-modal').getBoundingClientRect().width >= 600`), 'batch overlay keeps its layout width')
  await mouseClick('button', '批量加入新链接')
  await waitFor(async () => (await count('.mc-batch-append')) === 1, 'batch append form opens')
  await pressKey('Escape')
  await waitFor(async () => (await count('.mc-batch-append')) === 0, 'Esc leaves batch append form')
  check(await count('.mc-ui-dialog.mc-batch-modal') === 1, 'batch: first Esc only leaves the append form')
  await pressKey('Escape')
  await dialogGone()
  await waitFor(() => active('#open-batch'), 'batch restores focus to trigger')
  check(true, 'batch: second Esc closes and returns focus to its opener')

  check(await count('.mc-modal-layer, .mc-search-modal') === 0, 'no legacy modal layer or old search shell remains')
  check(errors.length === 0, `no browser runtime errors${errors.length ? ': ' + errors[0] : ''}`)
  recordResult({ passed: checks.length })
  console.log(`\nPASS: ${checks.length} checks`)
} catch (failure) {
  console.error(`\nFAIL: ${failure.message}`)
  if (errors.length) console.error(`browser errors: ${errors.slice(0, 3).join(' | ')}`)
  recordResult({ failed: failure.message, passed: checks.length })
  process.exitCode = 1
} finally {
  try { socket?.close() } catch {}
  try { chrome.kill('SIGTERM') } catch {}
  await sleep(220)
  try { chrome.kill('SIGKILL') } catch {}
  try { rmSync(profile, { recursive: true, force: true }) } catch {}
}
