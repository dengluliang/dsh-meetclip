// Phase 4 acceptance: NumberFlow headline numbers, unified motion tokens,
// SortableStack pack reordering with pointer + keyboard, and reduced motion.
//
// Usage: node build/phase4-integration-smoke.mjs [--no-build]
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const port = Number(process.env.PHASE4_SMOKE_PORT || 9395)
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

const profile = mkdtempSync(path.join(tmpdir(), 'meetclip-phase4-'))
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
const active = (selector) => evaluate(`(() => { const el = document.querySelector(${arg(selector)}); return !!el && (el === document.activeElement || el.contains(document.activeElement)) })()`)

async function pointOf(selector, textNeedle = null) {
  return evaluate(`(() => {
    const els = Array.from(document.querySelectorAll(${arg(selector)}))
    const el = ${textNeedle ? `els.find((row) => (row.textContent || '').includes(${arg(textNeedle)}))` : 'els[0]'}
    if (!el) throw new Error('missing target: ' + ${arg(selector)})
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) throw new Error('target has no size: ' + ${arg(selector)})
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    const hit = document.elementFromPoint(x, y)
    return { x, y, hitOk: hit === el || el.contains(hit), hit: hit ? hit.tagName + '.' + String(hit.className).slice(0, 80) : null }
  })()`)
}

async function mouseClick(selector, textNeedle = null) {
  const point = await pointOf(selector, textNeedle)
  if (!point.hitOk) throw new Error(`click target is covered: ${selector} at ${JSON.stringify(point)}`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1 })
  await sleep(90)
}

async function dragBetween(fromSelector, toSelector) {
  const from = await pointOf(fromSelector)
  const to = await pointOf(toSelector)
  if (!from.hitOk) throw new Error(`drag handle is covered: ${JSON.stringify(from)}`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x, y: from.y })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1 })
  await sleep(60)
  for (let step = 1; step <= 8; step += 1) {
    const x = from.x + ((to.x - from.x) * step) / 8
    const y = from.y + ((to.y - from.y) * step) / 8
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 })
    await sleep(30)
  }
  await sleep(120)
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: to.x, y: to.y, button: 'left', buttons: 0, clickCount: 1 })
  await sleep(450)
}

const KEYS = {
  Escape: { code: 'Escape', keyCode: 27 },
  Space: { code: 'Space', keyCode: 32, key: ' ' },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 }
}

async function pressKey(name) {
  const key = KEYS[name]
  const payload = {
    key: key.key ?? name, code: key.code, windowsVirtualKeyCode: key.keyCode,
    nativeVirtualKeyCode: key.keyCode
  }
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...payload })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...payload })
  await sleep(90)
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

async function screenshot(name) {
  if (!process.env.PHASE4_SHOTS) return
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(path.join(root, 'evidence', name), Buffer.from(data, 'base64'))
}

const rowOrder = () => evaluate(`Array.from(document.querySelectorAll('.mc-pack-modal .mc-ui-sortable-row')).map((el) => el.getAttribute('data-id'))`)

function recordResult(extra) {
  mkdirSync(path.join(root, 'evidence'), { recursive: true })
  writeFileSync(path.join(root, 'evidence', 'phase4-integration-verify.json'), JSON.stringify({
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

  // 1. Home: NumberFlow + unified motion timing.
  await navigate('home', '.mc-home-plus')
  await showFeed()
  await waitFor(async () => (await count('number-flow-react')) >= 3, 'NumberFlow headline numbers mount')
  const numbers = await evaluate(`Array.from(document.querySelectorAll('number-flow-react')).map((el) => ({
    value: el._data?.value,
    animated: el.animated
  }))`)
  check(numbers.some((item) => item.value === 12), 'NumberFlow renders the total count')
  check(numbers.some((item) => item.value === 7.2), 'NumberFlow renders the hours with one decimal')
  check(numbers.some((item) => item.value === 3), 'NumberFlow renders the weekly count')
  check(numbers.every((item) => item.animated === true), 'NumberFlow animates by default')
  const motionStyles = await evaluate(`(() => {
    const button = document.querySelector('.mc-button')
    const card = document.querySelector('.mc-home-card')
    return {
      button: button ? getComputedStyle(button).transitionDuration : '',
      card: card ? getComputedStyle(card).transitionDuration : ''
    }
  })()`)
  check(motionStyles.button.includes('0.14s') && motionStyles.button.includes('0.12s'), 'buttons use the unified motion timing')
  check(motionStyles.card.includes('0.22s'), 'cards use the unified base timing')
  await screenshot('phase4-home-numberflow.png')

  // 2. Pack: SortableStack pointer drag + keyboard reorder.
  await navigate('pack', '#open-pack')
  await mouseClick('#open-pack')
  await waitFor(async () => (await count('.mc-ui-dialog.mc-pack-modal .mc-ui-sortable-row')) === 4, 'pack sortable rows render')
  check(await count('.mc-ui-dialog.mc-pack-modal .mc-ui-drag-handle') === 4, 'every pack member has a drag handle')
  const beforePointer = await rowOrder()
  await screenshot('phase4-pack-sortable.png')
  // Esc during a keyboard reorder cancels the drag, it must not close the pack.
  await evaluate(`document.querySelector('.mc-ui-dialog.mc-pack-modal .mc-ui-sortable-row .mc-ui-drag-handle').focus()`)
  await pressKey('Space')
  await pressKey('ArrowDown')
  await pressKey('Escape')
  await sleep(300)
  check(await count('.mc-ui-dialog.mc-pack-modal') === 1, 'Esc during keyboard sort keeps the pack open')
  check((await rowOrder()).join('|') === beforePointer.join('|'), 'Esc during keyboard sort cancels the pending reorder')
  await dragBetween(
    '.mc-ui-dialog.mc-pack-modal .mc-ui-sortable-row:first-child .mc-ui-drag-handle',
    '.mc-ui-dialog.mc-pack-modal .mc-ui-sortable-row:last-child'
  )
  const afterPointer = await rowOrder()
  check(afterPointer.join('|') !== beforePointer.join('|'), `pack pointer drag reorders (${beforePointer.join(',')} → ${afterPointer.join(',')})`)

  await evaluate(`document.querySelector('.mc-ui-dialog.mc-pack-modal .mc-ui-sortable-row .mc-ui-drag-handle').focus()`)
  await waitFor(() => active('.mc-ui-dialog.mc-pack-modal .mc-ui-drag-handle'), 'drag handle focused')
  const beforeKeyboard = await rowOrder()
  await pressKey('Space')
  await pressKey('ArrowDown')
  await pressKey('Space')
  await sleep(500)
  const afterKeyboard = await rowOrder()
  check(afterKeyboard.join('|') !== beforeKeyboard.join('|'), `pack keyboard reorder works (${beforeKeyboard.join(',')} → ${afterKeyboard.join(',')})`)
  check(await count('.mc-pack-drag-ghost, .mc-pack-drop-marker') === 0, 'legacy pack drag ghost/marker no longer render')

  // 3. Reduced motion: CSS timing collapses and NumberFlow stops animating.
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await navigate('home', '.mc-home-plus')
  await showFeed()
  await waitFor(async () => (await count('number-flow-react')) >= 3, 'NumberFlow ready for reduced motion')
  await sleep(300)
  check(await evaluate(`matchMedia('(prefers-reduced-motion: reduce)').matches`), 'reduced-motion media query is active')
  const reduced = await evaluate(`(() => {
    const duration = (selector) => {
      const el = document.querySelector(selector)
      return el ? getComputedStyle(el).transitionDuration : ''
    }
    return {
      button: duration('.mc-button'),
      card: duration('.mc-home-card'),
      numbers: Array.from(document.querySelectorAll('number-flow-react')).map((el) => el.animated)
    }
  })()`)
  const durationsCollapsed = (value) => String(value).split(',').every((part) => parseFloat(part) < 0.01)
  check(durationsCollapsed(reduced.button) && durationsCollapsed(reduced.card), 'reduced motion collapses button/card transitions')
  check(reduced.numbers.every((value) => value === false), 'reduced motion stops NumberFlow animation')
  await send('Emulation.setEmulatedMedia', { features: [] })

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
