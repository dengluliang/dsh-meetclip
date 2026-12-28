// C1 + F3: filter changes keep exiting cards as inert ghosts, and the scatter
// camera survives a mode switch without replaying the whole staggered entrance.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const port = Number(process.env.MC_VIEW_PORT || 9423)
const profile = mkdtempSync(path.join(tmpdir(), 'mc-view-motion-'))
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
  await waitFor(async () => evaluate(`!!document.querySelector('.mc-home-plus')`), 'home ready')
  await sleep(500)

  // F3: zoom/pan the scatter camera, switch to feed and back.
  const cameraBefore = await evaluate(`document.querySelector('.mc-scatter-world')?.style.transform || ''`)
  const box = await evaluate(`(() => { const r = document.querySelector('.mc-scatter').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: box.x, y: box.y, deltaX: 0, deltaY: -240 })
  await sleep(600)
  const cameraMoved = await evaluate(`document.querySelector('.mc-scatter-world')?.style.transform || ''`)
  await evaluate(`(() => { const el = [...document.querySelectorAll('.mc-home-seg [role=tab]')].find((node) => node.textContent.includes('信息流')); if (!el) throw new Error('feed tab missing'); el.click(); return true })()`)
  await waitFor(async () => (await count('.mc-home.is-feed')) === 1, 'feed visible')
  await sleep(350)
  const savedCamera = await evaluate(`sessionStorage.getItem('meetclip.scatter.cam.v1')`)
  await evaluate(`(() => { const el = [...document.querySelectorAll('.mc-home-seg [role=tab]')].find((node) => node.textContent.includes('散落')); if (!el) throw new Error('scatter tab missing'); el.click(); return true })()`)
  await waitFor(async () => (await count('.mc-scatter-world')) === 1, 'scatter visible again')
  await sleep(200)
  const scatterReturn = await evaluate(`(() => {
    const world = document.querySelector('.mc-scatter-world')
    const cards = [...document.querySelectorAll('.mc-scatter-card')]
    return {
      transform: world?.style.transform || '',
      activeCardAnimations: cards.reduce((total, card) => total + card.getAnimations().length, 0)
    }
  })()`)

  // C1: switch to feed, apply a filter, and watch the ghosts come and go.
  await evaluate(`(() => { const el = [...document.querySelectorAll('.mc-home-seg [role=tab]')].find((node) => node.textContent.includes('信息流')); el.click(); return true })()`)
  await waitFor(async () => (await count('.mc-home.is-feed')) === 1, 'feed visible for filter')
  await sleep(400)
  const cellsBefore = await count('.mc-home-cell')
  const clickedFilter = await evaluate(`(() => {
    const el = [...document.querySelectorAll('.mc-home-chips [role=tab]')].find((node) => node.textContent.includes('会议'))
    if (!el) return null
    el.click()
    return el.textContent.trim()
  })()`)
  await waitFor(async () => (await count('.mc-home-cell[data-mc-leaving="true"]')) >= 1, 'filter exit ghost', 3000)
  const ghostsDuring = await count('.mc-home-cell[data-mc-leaving="true"]')
  const ghostsInert = await evaluate(`(() => [...document.querySelectorAll('.mc-home-cell[data-mc-leaving="true"]')].every((el) => el.getAttribute('aria-hidden') === 'true' || el.inert === true || getComputedStyle(el).pointerEvents === 'none'))()`)
  await waitFor(async () => (await count('.mc-home-cell[data-mc-leaving="true"]')) === 0, 'filter ghosts unmount', 3000)
  const cellsAfter = await count('.mc-home-cell')

  const failures = []
  if (!cameraBefore || cameraMoved === cameraBefore) failures.push('scatter camera did not move')
  if (!savedCamera) failures.push('scatter camera was not saved')
  if (scatterReturn.transform !== cameraMoved) failures.push('scatter camera was not restored')
  if (scatterReturn.activeCardAnimations !== 0) failures.push('scatter entrance replayed on return')
  if (!clickedFilter) failures.push('meeting filter missing')
  if (ghostsDuring < 1) failures.push('filtered-out cards disappeared without a ghost')
  if (!ghostsInert) failures.push('exit ghosts were still interactive')
  if (cellsAfter >= cellsBefore) failures.push('filter did not remove any cards')
  if (errors.length) failures.push('browser errors: ' + errors.join(' | '))
  result = {
    scatter: { cameraBefore, cameraMoved, savedCamera, returned: scatterReturn },
    filter: { clickedFilter, cellsBefore, ghostsDuring, ghostsInert, cellsAfter },
    errors,
    failures
  }
  if (failures.length) { console.error('VIEW MOTION FAIL: ' + failures.join('; ')); process.exitCode = 1 }
  else console.log('PASS: view motion checks (C1, F3)')
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error('VIEW MOTION ERROR', error.message)
  process.exitCode = 1
} finally {
  try { socket?.close() } catch {}
  try { chrome.kill('SIGTERM') } catch {}
  await sleep(200)
  try { chrome.kill('SIGKILL') } catch {}
  try { rmSync(profile, { recursive: true, force: true }) } catch {}
}
