// F1-a regression: a kept-alive but hidden detail view must not own global
// shortcuts; switching back must restore them without remounting.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const port = Number(process.env.MC_HIDDEN_PORT || 9415)
const profile = mkdtempSync(path.join(tmpdir(), 'mc-hidden-smoke-'))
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
const visible = (selector) => evaluate(`(() => {
  const el = document.querySelector(${JSON.stringify(selector)})
  if (!el) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
})()`)
async function pressMetaF() {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70, nativeVirtualKeyCode: 70, modifiers: 4 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70, nativeVirtualKeyCode: 70, modifiers: 4 })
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
  await waitFor(async () => visible('.mc-home'), 'home visible')
  await evaluate(`(() => { const el = [...document.querySelectorAll('.mc-topbar-nav button')].find((node) => node.textContent.trim() === '记录'); if (!el) throw new Error('nav missing'); el.click(); return true })()`)
  await waitFor(async () => (await count('.mc-view-slot:not([hidden]) .mc-list .mc-item')) >= 1, 'records rows')
  await evaluate(`document.querySelector('.mc-view-slot:not([hidden]) .mc-list .mc-item').click()`)
  await waitFor(async () => (await count('.mc-view-slot:not([hidden]) .mc-detail')) === 1, 'detail mounts', 8000)
  await sleep(200)

  // Hide the records view: the kept-alive detail must not consume ⌘F.
  await evaluate(`(() => { const el = [...document.querySelectorAll('.mc-topbar-nav button')].find((node) => node.textContent.trim() === '首页'); el.click(); return true })()`)
  await waitFor(async () => visible('.mc-home'), 'home visible again')
  await sleep(120)
  const hiddenDetailStillMounted = await count('.mc-view-slot[hidden] .mc-detail')
  await evaluate(`document.querySelector('.mc-topbar-nav button')?.focus()`)
  await pressMetaF()
  await sleep(250)
  const findbarWhileHidden = await count('.mc-findbar')

  await evaluate(`(() => { const el = [...document.querySelectorAll('.mc-topbar-nav button')].find((node) => node.textContent.trim() === '记录'); el.click(); return true })()`)
  await waitFor(async () => visible('.mc-view-slot:not([hidden]) .mc-detail'), 'records visible again')
  await sleep(120)
  await evaluate(`document.querySelector('.mc-topbar-nav button')?.focus()`)
  await pressMetaF()
  await waitFor(async () => (await count('.mc-findbar')) === 1, 'visible findbar', 3000)
  await sleep(120)
  const tabSemantics = await evaluate(`(() => {
    const list = document.querySelector('.mc-view-slot:not([hidden]) .mc-list')
    const tabs = [...document.querySelectorAll('.mc-view-slot:not([hidden]) .mc-filters [role="tab"]')]
    return {
      listRole: list?.getAttribute('role'),
      listLabel: list?.getAttribute('aria-label'),
      listLabelledby: list?.getAttribute('aria-labelledby'),
      listTabindex: list?.getAttribute('tabindex'),
      controls: tabs.map((tab) => {
        const id = tab.getAttribute('aria-controls')
        return { id, targetClass: id ? document.getElementById(id)?.className : '', exists: Boolean(id && document.getElementById(id)) }
      })
    }
  })()`)
  await clickEscape()
  await sleep(320)
  const findbarAfterEscape = await count('.mc-findbar')

  async function clickEscape() {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
  }

  const failures = []
  if (hiddenDetailStillMounted !== 1) failures.push('hidden detail was not kept alive')
  if (findbarWhileHidden !== 0) failures.push('hidden detail consumed ⌘F')
  if (findbarAfterEscape !== 0) failures.push('findbar did not close on Escape')
  if (tabSemantics.listRole !== 'group') failures.push('records list role changed from group')
  if (tabSemantics.listLabel !== '记录列表') failures.push('records list aria-label lost')
  if (tabSemantics.listLabelledby) failures.push('records list labelledby overrides its label')
  if (tabSemantics.listTabindex !== null) failures.push('records list gained an unnecessary tab stop')
  if (!tabSemantics.controls.length || tabSemantics.controls.some((entry) => !entry.exists || !String(entry.targetClass).includes('mc-list'))) failures.push('filter tabs do not all control the list')
  if (errors.length) failures.push('browser errors: ' + errors.join(' | '))
  result = {
    detailMountedHidden: hiddenDetailStillMounted,
    homeFindbarAfterMetaF: findbarWhileHidden,
    recordsFindbarAfterMetaF: 1,
    findbarAfterEscape,
    tabSemantics,
    errors,
    failures
  }
  if (failures.length) { console.error('HIDDEN FAIL: ' + failures.join('; ')); process.exitCode = 1 }
  else console.log('PASS: hidden-view shortcut gating checks')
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
