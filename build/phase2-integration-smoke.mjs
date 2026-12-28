// Phase 2 browser acceptance: real business screens, real pointer/keyboard
// events, unified menus and the single notification host. The journey preview
// renders the real Panel with an in-page fetch mock; no production data.
//
// Usage: node build/phase2-integration-smoke.mjs [--no-build]
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const port = Number(process.env.PHASE2_SMOKE_PORT || 9393)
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

const profile = mkdtempSync(path.join(tmpdir(), 'meetclip-phase2-'))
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

async function waitFor(fn, message, timeout = 6000, interval = 50) {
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
    if (!el.closest('[role="menu"], .mc-ui-menu, .mc-ui-popover, .mc-ui-tooltip')) el.scrollIntoView({ block: 'center', behavior: 'instant' })
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) throw new Error('target has no size: ' + ${arg(selector)})
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    const hit = document.elementFromPoint(x, y)
    return {
      x, y,
      hitOk: hit === el || el.contains(hit),
      hit: hit ? hit.tagName + '.' + String(hit.className).slice(0, 80) : null,
      rect: [rect.left, rect.top, rect.width, rect.height]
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
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  Space: { code: 'Space', keyCode: 32, key: ' ' }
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
  // The scatter canvas clips its world (including the dock in this preview
  // viewport), so switch modes through the existing button handler.
  await evaluate(`(() => {
    const tab = [...document.querySelectorAll('[role="tab"]')].find((el) => el.textContent.trim() === '信息流')
    if (!tab) throw new Error('feed tab missing')
    tab.click()
    return true
  })()`)
  await waitFor(async () => (await count('.mc-home.is-feed')) === 1, 'home feed mode')
}

const menuGone = () => waitFor(async () => (await count('[role="menu"]')) === 0, 'menu closes')
const menuOpen = () => waitFor(async () => (await count('[role="menu"]')) === 1, 'menu opens')

async function screenshot(name) {
  if (!process.env.PHASE2_SHOTS) return
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(path.join(root, 'evidence', name), Buffer.from(data, 'base64'))
}

function recordResult(extra) {
  mkdirSync(path.join(root, 'evidence'), { recursive: true })
  writeFileSync(path.join(root, 'evidence', 'phase2-integration-verify.json'), JSON.stringify({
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

  // 1. HomePage "＋": menu content, Esc + focus return, item action.
  await navigate('home', '.mc-home-plus')
  await showFeed()
  await mouseClick('[data-testid="hero-new-capture"]')
  await menuOpen()
  const plusMenuText = await text('.mc-ui-menu')
  for (const expected of ['发布会直播', '视频链接', '会议录音', '链接卡片', '贴上直播间链接，边录边转写']) {
    check(plusMenuText.includes(expected), `hero menu includes ${expected}`)
  }
  check(await count('.mc-home-menu .mc-ui-menu-description') === 4, 'hero menu keeps four two-line descriptions')
  check(await evaluate(`(() => {
    const style = getComputedStyle(document.querySelector('.mc-ui-menu'))
    return style.paddingTop === '6px' && style.backgroundColor !== 'rgba(0, 0, 0, 0)'
  })()`), 'hero menu uses the unified styled layer')
  await screenshot('phase2-home-menu.png')
  await pressKey('Escape')
  await menuGone()
  await waitFor(() => active('[data-testid="hero-new-capture"]'), 'hero menu restores focus to trigger')
  check(true, 'hero menu: Esc closes and returns focus to the plus button')
  await mouseClick('[data-testid="hero-new-capture"]')
  await menuOpen()
  await mouseClick('[role="menuitem"]', '视频链接')
  await menuGone()
  await waitFor(async () => (await count('.mc-home-capture[data-capture="true"]')) === 1, 'hero menu action opens capture form')
  check(true, 'hero menu: choosing 视频链接 opens the inline capture form')

  // 2. Library switcher: checked state survives; focus returns on Esc.
  await navigate('home', '.mc-lib-trigger')
  await mouseClick('.mc-lib-trigger')
  await menuOpen()
  const libMenuText = await text('.mc-ui-menu')
  for (const expected of ['切换资料空间', '工作', '新建资料空间…', '管理资料空间…']) {
    check(libMenuText.includes(expected), `library menu includes ${expected}`)
  }
  check(await count('.mc-ui-menu [role="menuitemcheckbox"][aria-checked="true"]') === 1, 'library menu exposes the active space as a checked menuitemcheckbox')
  check(Boolean(await text('.mc-ui-menu-description')), 'library menu keeps the per-space description')
  check(await evaluate(`document.querySelector('.mc-lib-trigger')?.getAttribute('data-state') === 'open'`), 'library trigger reflects the open state')
  await screenshot('phase2-library-menu.png')
  await pressKey('Escape')
  await menuGone()
  await waitFor(() => active('.mc-lib-trigger'), 'library menu restores focus to trigger')
  check(true, 'library menu: Esc closes and returns focus to the switcher')

  // 3. SessionDetail "更多": danger item, focus return and find action handoff.
  await navigate('record', '.mc-more button')
  await mouseClick('.mc-more button')
  await menuOpen()
  const detailMenuText = await text('.mc-ui-menu')
  for (const expected of ['导出 Markdown / 字幕 / Word…', '查找', '删除']) {
    check(detailMenuText.includes(expected), `detail menu includes ${expected}`)
  }
  check(await count('.mc-ui-menu-item.is-danger') === 1, 'detail menu keeps the destructive delete item style')
  await pressKey('Escape')
  await menuGone()
  await waitFor(() => active('.mc-more button'), 'detail menu restores focus to trigger')
  check(true, 'detail menu: Esc closes and returns focus to the 更多 button')
  await mouseClick('.mc-more button')
  await menuOpen()
  await mouseClick('[role="menuitem"]', '查找')
  await menuGone()
  await waitFor(async () => (await count('.mc-findbar')) === 1, 'find action opens the find bar')
  await waitFor(() => active('.mc-findbar input'), 'find bar takes focus')
  check(true, 'detail menu → find bar: action takes focus instead of returning it to the menu trigger')

  // 4. Context menus from real card and record rows (legacy imperative API).
  await navigate('home', '.mc-home-card')
  await showFeed()
  // The first wall cell may be a quote highlight (its menu only pins/opens).
  // Pick a regular record card so the legacy "ask the agent" item is present.
  await openContextMenu('.mc-home-card:not(.mc-home-quote)')
  await menuOpen()
  const cardMenuText = await text('.mc-ui-menu')
  check(cardMenuText.includes('基于此卡片提问'), 'home card context menu opens with the legacy item shape')
  check(cardMenuText.includes('在 Agent 中 @它'), 'home card context menu renders item hints')
  await pressKey('Escape')
  await menuGone()
  check(true, 'home card context menu: Esc closes')

  await mouseClick('.mc-topbar-nav button', '记录')
  await waitFor(async () => (await count('.mc-item')) > 0, 'records screen ready')
  await evaluate(`(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => {} }
    })
    return true
  })()`)
  await openContextMenu('.mc-item')
  await menuOpen()
  const recordMenuText = await text('.mc-ui-menu')
  for (const expected of ['复制标题与链接', '在 Finder 中显示']) {
    check(recordMenuText.includes(expected), `record context menu includes ${expected}`)
  }
  await screenshot('phase2-record-context-menu.png')
  await mouseClick('[role="menuitem"]', '复制标题与链接')
  await menuGone()
  await waitFor(async () => (await count('[data-sonner-toast]')) >= 1, 'migrated toast appears after copy', 8000)
  check((await text('[data-sonner-toast]')).includes('已复制标题与链接'), 'record copy shows its original success message via the unified host')
  check(await count('[data-sonner-toaster]') === 1, 'the page has exactly one Toaster')
  check(await count('.mc-toast, .mc-context, .mc-home-plus-menu') === 0, 'legacy toast and menu DOM classes are gone from the rendered page')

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
