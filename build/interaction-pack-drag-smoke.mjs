// E2 regression: pointer drag inside the real PackOverlay dialog.
// Escape must cancel the drag and keep the dialog open.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const port = Number(process.env.MC_PACK_PORT || 9392)
const profile = mkdtempSync(path.join(tmpdir(), 'mc-pack-drag-smoke-'))
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const chrome = spawn(chromePath, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--allow-file-access-from-files', '--no-first-run', '--force-device-scale-factor=1',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  `--user-data-dir=${profile}`, '--window-size=1440,1000', `--remote-debugging-port=${port}`, 'about:blank'
], { stdio: 'ignore' })
let socket
let seq = 1
const pending = new Map()
const errors = []
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = seq++
  pending.set(id, { resolve, reject })
  socket.send(JSON.stringify({ id, method, params }))
})
const evaluate = async (expression) => {
  const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text)
  return response.result?.value
}
async function waitFor(fn, label, timeout = 10000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    try { if (await fn()) return true } catch {}
    await sleep(40)
  }
  throw new Error('timeout ' + label)
}
const count = (selector) => evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`)
async function pointOf(selector) {
  return evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el) throw new Error('missing ' + ${JSON.stringify(selector)})
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })()`)
}
async function click(selector) {
  const point = await pointOf(selector)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 })
}
async function press(key) {
  const codes = { Escape: ['Escape', 27] }
  const [code, vk] = codes[key] || [key, 0]
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk })
}

try {
  await waitFor(async () => { try { return (await fetch(`http://127.0.0.1:${port}/json/list`)).ok } catch { return false } }, 'devtools', 15000)
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((entry) => entry.type === 'page' && entry.webSocketDebuggerUrl)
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
    }
  })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: pathToFileURL(path.join(here, 'journey-preview.html')).href + '?scene=pack' })
  await waitFor(async () => evaluate(`!!document.querySelector('#open-pack')`), 'pack scene')
  await click('#open-pack')
  await waitFor(async () => evaluate(`document.querySelectorAll('.mc-ui-dialog .mc-ui-sortable-row').length >= 3`), 'pack dialog members')
  await sleep(250)
  const before = await evaluate(`Array.from(document.querySelectorAll('.mc-ui-dialog .mc-ui-sortable-row')).map((el) => el.getAttribute('data-id')).join(',')`)
  const handle = await pointOf('.mc-ui-dialog .mc-ui-sortable-row .mc-ui-drag-handle')
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...handle })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...handle, button: 'left', buttons: 1, clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: handle.x + 4, y: handle.y + 30, button: 'left', buttons: 1 })
  await sleep(100)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: handle.x + 4, y: handle.y + 70, button: 'left', buttons: 1 })
  await sleep(160)
  const dragging = await count('.mc-ui-dialog .mc-ui-sortable-row[data-dragging="true"]')
  await press('Escape')
  await sleep(500)
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: handle.x + 4, y: handle.y + 70, button: 'left', buttons: 0, clickCount: 1 })
  const after = await evaluate(`Array.from(document.querySelectorAll('.mc-ui-dialog .mc-ui-sortable-row')).map((el) => el.getAttribute('data-id')).join(',')`)
  const dialogOpen = await count('.mc-ui-dialog[data-state="open"]')
  const draggingAfter = await count('.mc-ui-dialog .mc-ui-sortable-row[data-dragging="true"]')
  await press('Escape')
  await sleep(350)
  const closedAfterSecondEsc = (await count('.mc-ui-dialog')) === 0
  const failures = []
  if (!dragging) failures.push('drag did not start')
  if (after !== before) failures.push('Escape committed a reorder')
  if (dialogOpen !== 1) failures.push('Escape closed the pack dialog during drag')
  if (draggingAfter !== 0) failures.push('drag was not cleared')
  if (!closedAfterSecondEsc) failures.push('a second Escape did not close the dialog')
  if (errors.length) failures.push('browser errors: ' + errors.join(' | '))
  const result = { before, after, dragging, dialogOpen, draggingAfter, closedAfterSecondEsc, errors, failures }
  if (failures.length) { console.error('PACK DRAG FAIL: ' + failures.join('; ')); process.exitCode = 1 }
  else console.log('PASS: pack dialog pointer-drag Escape checks')
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error('AUDIT FAIL', error.message)
  process.exitCode = 1
} finally {
  try { socket?.close() } catch {}
  try { chrome.kill('SIGTERM') } catch {}
  await sleep(200)
  try { chrome.kill('SIGKILL') } catch {}
  try { rmSync(profile, { recursive: true, force: true }) } catch {}
}
