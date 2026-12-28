// A8 regression: blank-canvas context menu creates a pack, the undo bar
// appears with its entrance animation, and 撤销 plays its exit before unmount.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const port = Number(process.env.MC_UNDO_PORT || 9393)
const profile = mkdtempSync(path.join(tmpdir(), 'mc-undo-smoke-'))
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
async function clickText(selector, text) {
  const point = await evaluate(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((node) => (node.textContent || '').includes(${JSON.stringify(text)}))
    if (!el) throw new Error('missing ' + ${JSON.stringify(text)})
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })()`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 })
}

let result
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
  await send('Page.navigate', { url: pathToFileURL(path.join(here, 'journey-preview.html')).href + '?scene=home' })
  await waitFor(async () => evaluate(`!!document.querySelector('.mc-scatter') && !!document.querySelector('.mc-home-plus')`), 'home scatter')
  await sleep(400)

  await evaluate(`(() => {
    const stage = document.querySelector('.mc-scatter')
    const r = stage.getBoundingClientRect()
    stage.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + 80, clientY: r.top + 260 }))
    return true
  })()`)
  await waitFor(async () => (await count('.mc-ui-menu [role="menuitem"]')) >= 1, 'blank pack menu')
  await clickText('.mc-ui-menu [role="menuitem"]', '新建卡包')
  await waitFor(async () => (await count('.mc-pack-undo')) === 1, 'undo bar appears')
  const opened = await evaluate(`(() => {
    const bar = document.querySelector('.mc-pack-undo')
    const style = getComputedStyle(bar)
    return {
      text: bar.textContent,
      state: bar.getAttribute('data-state'),
      animation: style.animationName,
      duration: style.animationDuration,
      packs: document.querySelectorAll('[data-pack-id]').length
    }
  })()`)
  await sleep(280)

  await clickText('.mc-pack-undo button', '撤销')
  const exit = []
  let previous = 0
  for (const t of [0, 80, 200]) {
    if (t > previous) await sleep(t - previous)
    previous = t
    exit.push({ t, count: await count('.mc-pack-undo'), state: await evaluate(`document.querySelector('.mc-pack-undo')?.getAttribute('data-state') || ''`) })
  }
  await sleep(200)
  const packsAfter = await count('[data-pack-id]')
  result = { opened, exit, packsAfter, errors }
  const failures = []
  if (opened.state !== 'open') failures.push('undo bar did not open')
  if (!String(opened.animation).includes('mc-pack-undo-in')) failures.push('undo bar entrance animation missing')
  if (!exit[0].count || !exit[1].count) failures.push('undo bar vanished before its exit animation')
  if (exit[exit.length - 1].count !== 0) failures.push('undo bar did not unmount')
  if (errors.length) failures.push('browser errors: ' + errors.join(' | '))
  result.failures = failures
  if (failures.length) { console.error('UNDO FAIL: ' + failures.join('; ')); process.exitCode = 1 }
  else console.log('PASS: pack undo bar enter/exit checks')
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error('AUDIT FAIL', error.message)
  if (result) console.log(JSON.stringify(result, null, 2))
  process.exitCode = 1
} finally {
  try { socket?.close() } catch {}
  try { chrome.kill('SIGTERM') } catch {}
  await sleep(200)
  try { chrome.kill('SIGKILL') } catch {}
  try { rmSync(profile, { recursive: true, force: true }) } catch {}
}
