// Phase 5 browser acceptance: the centralized shortcut registry keeps the
// existing ⌘K / list / detail / inline-capture keyboard behaviors.
//
// Usage: node build/phase5-integration-smoke.mjs [--no-build]
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const port = Number(process.env.PHASE5_SMOKE_PORT || 9396)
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

const profile = mkdtempSync(path.join(tmpdir(), 'meetclip-phase5-'))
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
    if (!el) throw new Error('missing target: ' + ${arg(selector)})
    const rect = el.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    const hit = document.elementFromPoint(x, y)
    return { x, y, hitOk: hit === el || el.contains(hit) }
  })()`)
}

async function mouseClick(selector, textNeedle = null) {
  const point = await pointOf(selector, textNeedle)
  if (!point.hitOk) throw new Error(`click target is covered: ${selector}`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1 })
  await sleep(90)
}

const KEYS = {
  Escape: { code: 'Escape', keyCode: 27 },
  Enter: { code: 'Enter', keyCode: 13 },
  Delete: { code: 'Delete', keyCode: 46 },
  k: { code: 'KeyK', keyCode: 75 },
  f: { code: 'KeyF', keyCode: 70 },
  c: { code: 'KeyC', keyCode: 67 }
}

async function pressKey(name, modifiers = 0) {
  const key = KEYS[name]
  const payload = {
    key: name, code: key.code, windowsVirtualKeyCode: key.keyCode,
    nativeVirtualKeyCode: key.keyCode, modifiers
  }
  const text = name === 'Enter' ? { text: '\r' } : {}
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...payload, ...text })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...payload })
  await sleep(100)
}

const META = 4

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

function recordResult(extra) {
  mkdirSync(path.join(root, 'evidence'), { recursive: true })
  writeFileSync(path.join(root, 'evidence', 'phase5-integration-verify.json'), JSON.stringify({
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

  // 1. ⌘K opens the unified search through the shortcut registry.
  await navigate('home', '.mc-home-plus')
  await pressKey('k', META)
  await waitFor(async () => (await count('.mc-ui-search-dialog')) === 1, '⌘K opens search')
  check(true, 'shortcut registry: ⌘K opens SearchSurface')
  await pressKey('Escape')
  await waitFor(async () => (await count('.mc-ui-search-dialog')) === 0, 'Esc closes search')

  // 2. Records list: Enter/Delete/⌘C.
  await showFeed()
  await mouseClick('.mc-topbar-nav button', '记录')
  await waitFor(async () => (await count('.mc-item')) > 0, 'records ready')
  await evaluate(`document.querySelector('.mc-item').focus()`)
  await waitFor(() => active('.mc-item'), 'list row focused')
  await pressKey('Enter')
  await waitFor(async () => (await count('.mc-item input')) === 1, 'Enter starts rename')
  check(true, 'shortcut registry: Enter starts inline rename in the list')
  await pressKey('Escape')
  await waitFor(async () => (await count('.mc-item input')) === 0, 'Esc cancels rename')

  await evaluate(`document.querySelector('.mc-item').focus()`)
  await pressKey('Delete')
  await waitFor(async () => (await count('.mc-ui-dialog--confirm')) === 1, 'Delete opens confirm')
  check(true, 'shortcut registry: Delete opens the delete confirmation')
  await pressKey('Escape')
  await waitFor(async () => (await count('.mc-ui-dialog--confirm')) === 0, 'Esc cancels confirm')

  await evaluate(`(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } }); document.querySelector('.mc-item').focus(); return true })()`)
  await pressKey('c', META)
  await waitFor(async () => (await count('[data-sonner-toast]')) >= 1, 'Meta+C copies and notifies', 8000)
  check((await text('[data-sonner-toast]')).includes('已复制标题与链接'), 'shortcut registry: ⌘C copies the selected record')

  // 3. SessionDetail: ⌘F opens the find bar, Esc closes it.
  await navigate('record', '.mc-more button')
  await evaluate(`document.querySelector('.mc-more button').focus()`)
  await pressKey('f', META)
  await waitFor(async () => (await count('.mc-findbar')) === 1, 'Meta+F opens find bar')
  check(true, 'shortcut registry: ⌘F opens the detail find bar')
  await pressKey('Escape')
  await waitFor(async () => (await count('.mc-findbar')) === 0, 'Esc closes find bar')

  // 4. Keyboard semantics found in UX review: Enter must activate buttons,
  // not hijack submit; Esc in a dialog must not close inline capture beneath it.
  await navigate('home', '.mc-home-plus')
  await showFeed()
  await mouseClick('[data-testid="hero-new-capture"]')
  await waitFor(async () => (await count('.mc-home-menu [role="menuitem"]')) === 4, 'hero menu opens')
  await mouseClick('.mc-home-menu [role="menuitem"]', '视频链接')
  await waitFor(async () => (await count('.mc-capture-inline')) === 1, 'inline capture opens')
  await evaluate(`document.querySelector('.mc-capture-inline .mc-icon-button').focus()`)
  await pressKey('Enter')
  await waitFor(async () => (await count('.mc-capture-inline')) === 0, 'Enter activates the close button')
  check(true, 'near miss: Enter on an inline-capture button activates it instead of submit')

  await mouseClick('[data-testid="hero-new-capture"]')
  await waitFor(async () => (await count('.mc-home-menu [role="menuitem"]')) === 4, 'hero menu opens again')
  await mouseClick('.mc-home-menu [role="menuitem"]', '视频链接')
  await waitFor(async () => (await count('.mc-capture-inline')) === 1, 'inline capture reopens')

  await mouseClick('[aria-label="使用指南"]')
  await waitFor(async () => (await count('.mc-ui-dialog.mc-help-dialog')) === 1, 'help opens over inline capture')
  await waitFor(() => active('.mc-help-entries button'), 'help initial focus lands on the first entry')
  check(true, 'help initial focus lands on the first entry, not the close button')
  await mouseClick('.mc-help-entries button', '视频链接')
  await waitFor(async () => (await count('.mc-ui-dialog.mc-new-modal')) === 1, 'new capture opens from help')
  check(await count('.mc-capture-inline') === 1, 'inline capture stays mounted behind the new-capture dialog')

  await evaluate(`(() => {
    const tab = [...document.querySelectorAll('.mc-new-tabs [role="tab"]')].find((el) => el.textContent.trim() === '视频')
    tab.focus()
    return true
  })()`)
  await pressKey('Enter')
  await waitFor(async () => evaluate(`(() => {
    const tab = [...document.querySelectorAll('.mc-new-tabs [role="tab"]')].find((el) => el.textContent.trim() === '视频')
    return tab?.getAttribute('aria-selected') === 'true'
  })()`), 'Enter activates the 视频 tab')
  check(true, 'Enter on a new-capture tab activates the tab instead of hijacking submit')

  await pressKey('Escape')
  await waitFor(async () => (await count('.mc-ui-dialog.mc-new-modal')) === 0, 'Esc closes the top dialog')
  check(await count('.mc-capture-inline') === 1, 'Esc in NewCaptureDialog does not close the inline capture beneath it')
  await pressKey('Escape')
  await waitFor(async () => (await count('.mc-capture-inline')) === 0, 'second Esc closes inline capture')
  check(true, 'second Esc closes the inline capture panel')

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
