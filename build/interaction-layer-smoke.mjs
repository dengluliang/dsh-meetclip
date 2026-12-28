// Phase 1 verification for the unified interaction layer itself, independent
// of any product screen. Real Chrome, real pointer/keyboard events.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const port = Number(process.env.LAYER_SMOKE_PORT || 9392)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const checks = []
const errors = []

if (!process.argv.includes('--no-build')) {
  const result = spawnSync(process.execPath, [path.join(here, 'build-interaction-layer-preview.mjs')], {
    cwd: root, stdio: ['ignore', 'ignore', 'inherit']
  })
  if (result.status !== 0) throw new Error('interaction layer fixture build failed')
}

function check(condition, message) {
  if (!condition) throw new Error(message)
  checks.push(message)
  console.log(`  ok  ${message}`)
}

async function waitFor(fn, message, timeout = 4000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    try { if (await fn()) return true } catch {}
    await sleep(50)
  }
  throw new Error(message)
}

const profile = mkdtempSync(path.join(tmpdir(), 'meetclip-layer-smoke-'))
const chrome = spawn(chromePath, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--allow-file-access-from-files', '--no-first-run', '--disable-crash-reporter',
  '--disable-breakpad', '--force-device-scale-factor=1',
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

const arg = (value) => JSON.stringify(value)
const count = (selector) => evaluate(`document.querySelectorAll(${arg(selector)}).length`)
const text = async (selector) => (await evaluate(`(document.querySelector(${arg(selector)})?.textContent || '').trim()`)) || ''
const activeId = () => evaluate(`document.activeElement?.id || ''`)
const activeInside = (selector) => evaluate(`!!document.querySelector(${arg(selector)})?.contains(document.activeElement)`)

async function mouseClick(selector, textNeedle = null) {
  const point = await evaluate(`(() => {
    const els = Array.from(document.querySelectorAll(${arg(selector)}))
    const el = ${textNeedle ? `els.find((row) => (row.textContent || '').includes(${arg(textNeedle)}))` : 'els[0]'}
    if (!el) throw new Error('missing click target: ' + ${arg(selector)})
    const floating = el.closest('[role="menu"], .mc-ui-popover, .mc-ui-tooltip')
    if (!floating) el.scrollIntoView({ block: 'center', behavior: 'instant' })
    const rect = el.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  })()`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1 })
  await sleep(80)
}

const KEYS = {
  Escape: { code: 'Escape', keyCode: 27 },
  Tab: { code: 'Tab', keyCode: 9 },
  Enter: { code: 'Enter', keyCode: 13 },
  Space: { code: 'Space', keyCode: 32, key: ' ' },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 }
}

async function pressKey(name, modifiers = 0) {
  const key = KEYS[name]
  const payload = {
    key: key.key ?? name, code: key.code, windowsVirtualKeyCode: key.keyCode,
    nativeVirtualKeyCode: key.keyCode, modifiers
  }
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...payload })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...payload })
  await sleep(50)
}

async function waitDialogGone() {
  await waitFor(async () => (await count('.mc-ui-dialog')) === 0, 'dialog should close')
  await sleep(60)
}

const fixtureUrl = pathToFileURL(path.join(here, 'interaction-layer-preview.html')).href

try {
  await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`)
    if (!response.ok) return false
    const list = await response.json()
    return list.find((item) => item.type === 'page' && item.webSocketDebuggerUrl)
  }, 'Chrome DevTools endpoint', 12000)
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
  await send('Page.navigate', { url: fixtureUrl })
  await waitFor(async () => evaluate(`window.__layerPreviewReady === true`), 'fixture ready', 8000)
  await sleep(200)

  // Dialog: focus target, focus trap, Esc, focus restore.
  await mouseClick('#open-dialog')
  await waitFor(async () => (await count('.mc-ui-dialog')) === 1, 'dialog opens')
  await waitFor(async () => (await activeId()) === 'dialog-input', 'dialog initial focus lands on the input')
  check(true, 'dialog: initial focus lands on the requested input')
  for (let i = 0; i < 5; i += 1) await pressKey('Tab')
  check(await activeInside('.mc-ui-dialog'), 'dialog: Tab focus stays inside')
  await pressKey('Escape')
  await waitDialogGone()
  await waitFor(async () => (await activeId()) === 'open-dialog', 'dialog focus returns to opener')
  check(true, 'dialog: Esc closes and focus returns to opener')

  // Nested confirmation: Esc closes only the top layer, then the remaining dialog.
  await mouseClick('#open-dialog')
  await waitFor(async () => (await count('.mc-ui-dialog')) === 1, 'dialog reopens')
  await mouseClick('#dialog-nested')
  await waitFor(async () => (await count('.mc-ui-dialog')) === 2, 'nested confirm opens')
  await waitFor(async () => activeInside('.mc-ui-dialog--confirm'), 'nested confirm focus', 2000)
  check(true, 'nested confirm: focus moves inside the top layer')
  await pressKey('Escape')
  await waitFor(async () => (await count('.mc-ui-dialog')) === 1, 'Esc closes only nested confirm')
  check((await count('.mc-ui-dialog')) === 1, 'nested dialog: Esc closes only the top layer')
  await waitFor(async () => (await activeId()) === 'dialog-nested', 'focus returns to nested trigger')
  check(true, 'nested dialog: focus returns to the opener inside the lower dialog')
  await pressKey('Escape')
  await waitDialogGone()
  if (process.env.LAYER_DEBUG) console.log('  debug after nested root close:', await evaluate(`({ id: document.activeElement?.id, tag: document.activeElement?.tagName, cls: document.activeElement?.className, dialogs: document.querySelectorAll('.mc-ui-dialog').length })`))
  await waitFor(async () => (await activeId()) === 'open-dialog', 'root dialog focus returns')
  check(true, 'nested dialog: second Esc closes the lower dialog and restores its opener')

  // Root confirm gets cancel focus.
  await mouseClick('#open-root-confirm')
  await waitFor(async () => (await count('.mc-ui-dialog--confirm')) === 1, 'root confirm opens')
  const confirmStyle = await evaluate(`(() => {
    const dialog = document.querySelector('.mc-ui-dialog--confirm')
    const icon = document.querySelector('.mc-ui-confirm-icon')
    return {
      padding: getComputedStyle(dialog).paddingTop,
      iconWidth: icon ? getComputedStyle(icon).width : '',
      iconRadius: icon ? getComputedStyle(icon).borderRadius : ''
    }
  })()`)
  check(confirmStyle.padding === '22px' && confirmStyle.iconWidth === '36px' && confirmStyle.iconRadius !== '0px', 'confirm: uses the unified styled layer')
  await waitFor(
    async () => evaluate(`Array.from(document.querySelectorAll('.mc-ui-dialog--confirm button')).some((button) => button.textContent.trim() === '取消' && button === document.activeElement)`),
    'confirm cancel focus',
    2000
  )
  check(true, 'confirm: cancel receives initial focus')
  await pressKey('Escape')
  await waitDialogGone()
  await waitFor(async () => (await activeId()) === 'open-root-confirm', 'root confirm focus returns')
  check(true, 'confirm: focus returns to its opener')

  // Menu → dialog handoff must not leave focus on a closing menu item.
  await mouseClick('#open-menu')
  await waitFor(async () => (await count('[role="menu"]')) === 1, 'menu opens')
  await mouseClick('[role="menuitem"]', '打开弹窗')
  await waitFor(async () => (await count('.mc-ui-dialog')) === 1, 'menu action opens dialog')
  await waitFor(async () => (await activeId()) === 'dialog-input', 'dialog gets focus after menu handoff', 3000)
  check(true, 'menu → dialog: focus lands inside the new dialog')
  await pressKey('Escape')
  await waitDialogGone()
  await sleep(160)

  // Popover: anchored content can take focus, Esc closes and restores trigger.
  await mouseClick('#open-popover')
  await waitFor(async () => (await count('.mc-ui-popover')) === 1, 'popover opens')
  await mouseClick('#popover-check')
  const checked = await evaluate(`document.querySelector('#popover-check').checked === true`)
  check(checked, 'popover: content stays interactive')
  await pressKey('Escape')
  await waitFor(async () => (await count('.mc-ui-popover')) === 0, 'popover closes')
  await waitFor(async () => (await activeId()) === 'open-popover', 'popover restores focus')
  check(true, 'popover: Esc closes and restores focus to trigger')

  // Tooltip: hover opens the styled layer (guards against class-name drift).
  const tip = await evaluate(`(() => {
    const rect = document.querySelector('#tooltip-trigger').getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  })()`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: tip.x, y: tip.y })
  await waitFor(async () => (await count('.mc-ui-tooltip')) === 1, 'tooltip opens on hover', 3000)
  const tipStyle = await evaluate(`(() => {
    const el = document.querySelector('.mc-ui-tooltip')
    const style = getComputedStyle(el)
    return { cls: el.className, background: style.backgroundColor, padding: style.paddingTop, text: el.textContent }
  })()`)
  check(
    tipStyle.cls.includes('mc-ui-tooltip') && !tipStyle.cls.includes('mc-mc-ui') &&
    tipStyle.background !== 'rgba(0, 0, 0, 0)' && tipStyle.padding === '5px' &&
    tipStyle.text.includes('这是统一提示'),
    'tooltip: uses the unified styled layer'
  )
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 8, y: 960 })

  // Context menu opens on contextmenu and closes with Esc.
  await evaluate(`(() => { const area = document.querySelector('#ctx-area'); area.focus(); area.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 220, clientY: 240, button: 2 })); return true })()`)
  await waitFor(async () => (await count('[role="menu"]')) === 1, 'context menu opens')
  await pressKey('Escape')
  await waitFor(async () => (await count('[role="menu"]')) === 0, 'context menu closes')
  check(true, 'context menu: opens on contextmenu and closes with Esc')

  // Imperative legacy-style context menu: opens at pointer coordinates and selects.
  await evaluate(`(() => {
    const area = document.querySelector('#legacy-ctx-area')
    area.focus()
    area.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 420, clientY: 330, button: 2 }))
    return true
  })()`)
  await waitFor(async () => (await count('[role="menu"]')) === 1, 'imperative context menu opens')
  const menuRect = await evaluate(`(() => {
    const rect = document.querySelector('[role="menu"]').getBoundingClientRect()
    return { left: rect.left, top: rect.top }
  })()`)
  check(menuRect.left > 200 && menuRect.top > 150, `imperative context menu anchors near the pointer (${Math.round(menuRect.left)}, ${Math.round(menuRect.top)})`)
  await mouseClick('[role="menuitem"]', '旧式菜单项')
  await waitFor(async () => (await text('#toast-result')) === '旧式菜单已选', 'imperative context menu action runs')
  check(true, 'imperative context menu: opens from coordinates and invokes the legacy action shape')

  // SearchSurface: cmdk keyboard path inside our Dialog.
  await mouseClick('#open-search')
  await waitFor(async () => (await count('.mc-ui-search-dialog')) === 1, 'search surface opens')
  await waitFor(async () => evaluate(`document.activeElement?.getAttribute('aria-label') === '搜索会摘'`), 'search input focus', 2000)
  await pressKey('ArrowDown')
  await pressKey('Enter')
  await waitFor(async () => (await count('.mc-ui-search-dialog')) === 0, 'search surface closes on Enter')
  const picked = await text('#search-result')
  check(['发布会回放', '产品周会', '物模型白皮书'].includes(picked), `search: keyboard Enter selects an item (${picked || 'none'})`)

  // Notification host loads lazily and the shared runtime routes actions.
  await mouseClick('#notify')
  await waitFor(async () => (await count('[data-sonner-toast]')) >= 1, 'toast appears', 6000)
  check((await text('[data-sonner-toast]')).includes('已保存到会摘'), 'toast: notification reaches the single host')
  await sleep(220)
  await evaluate(`(() => {
    const toast = [...document.querySelectorAll('[data-sonner-toast]')].find((el) => el.textContent.includes('已保存到会摘'))
    const action = toast && Array.from(toast.querySelectorAll('button')).find((el) => el.textContent.includes('撤销'))
    if (!action) throw new Error('toast action missing')
    action.click()
    return true
  })()`)
  await waitFor(async () => (await text('#toast-result')) === '已撤销', 'toast action runs')
  check(true, 'toast: action button invokes the caller callback')

  // Sortable keyboard path.
  const orderBefore = await evaluate(`Array.from(document.querySelectorAll('[data-mc-ui-sortable-row]')).map((el) => el.getAttribute('data-id')).join(',')`)
  await evaluate(`document.querySelector('.mc-ui-drag-handle').focus()`)
  await waitFor(async () => (await activeId()) === '' && (await evaluate(`document.activeElement?.className`)) === 'mc-ui-drag-handle', 'sortable handle focused')
  await pressKey('Space')
  await waitFor(async () => (await count('[data-mc-ui-sortable-row][data-dragging="true"]')) === 1, 'sortable picks up on Space', 2000)
  await pressKey('ArrowDown')
  await waitFor(async () => (await text('[role="status"]')).includes('卡片 B'), 'sortable announces the move to B', 2000)
  await pressKey('Space')
  // Dnd-kit commits the drop on the frame after the cancelable drop event;
  // wait for the committed order instead of sampling a fixed delay.
  await waitFor(
    async () => (await evaluate(`Array.from(document.querySelectorAll('[data-mc-ui-sortable-row]')).map((el) => el.getAttribute('data-id')).join(',')`)) !== orderBefore,
    'sortable drop commits',
    2000
  )
  const orderAfter = await evaluate(`Array.from(document.querySelectorAll('[data-mc-ui-sortable-row]')).map((el) => el.getAttribute('data-id')).join(',')`)
  check(orderAfter !== orderBefore, `sortable: Space/ArrowDown/Space reorders (${orderBefore} → ${orderAfter})`)

  // Reduced motion is a CSS-level guarantee for the layer.
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await mouseClick('#open-dialog')
  await waitFor(async () => (await count('.mc-ui-dialog')) === 1, 'dialog opens under reduced motion')
  const duration = await evaluate(`getComputedStyle(document.querySelector('.mc-ui-dialog')).animationDuration`)
  check(parseFloat(duration) <= 0.01, `reduced motion: dialog animation duration collapses (${duration})`)
  await send('Emulation.setEmulatedMedia', { features: [] })
  await pressKey('Escape')
  await waitDialogGone()

  check(errors.length === 0, `no browser runtime errors${errors.length ? ` → ${errors.join(' | ')}` : ''}`)
  mkdirSync(path.join(root, 'evidence'), { recursive: true })
  writeFileSync(path.join(root, 'evidence/interaction-layer-verify.json'), JSON.stringify({
    generatedAt: new Date().toISOString(), chromePath, total: checks.length, passed: checks.length, checks, errors
  }, null, 2) + '\n')
  console.log(`\nPASS: ${checks.length} checks`)
} catch (failure) {
  console.error(`\nFAIL: ${failure.message}`)
  if (errors.length) console.error('Browser errors:', errors.join('\n'))
  writeFileSync(path.join(root, 'evidence/interaction-layer-verify.json'), JSON.stringify({
    generatedAt: new Date().toISOString(), failed: failure.message, passed: checks.length, checks, errors
  }, null, 2) + '\n')
  process.exitCode = 1
} finally {
  try { socket?.close() } catch {}
  try { chrome.kill('SIGTERM') } catch {}
  await sleep(220)
  try { chrome.kill('SIGKILL') } catch {}
  try { rmSync(profile, { recursive: true, force: true }) } catch {}
}
