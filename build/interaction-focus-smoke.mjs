import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
const port = Number(process.env.MC_FOCUS_PORT || 9396)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const profile = mkdtempSync(path.join(tmpdir(), 'mc-focus-smoke-'))
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files','--no-first-run','--force-device-scale-factor=1','--disable-background-timer-throttling',`--user-data-dir=${profile}`,'--window-size=1440,1000',`--remote-debugging-port=${port}`,'about:blank'], { stdio: 'ignore' })
const arg = (v) => JSON.stringify(v)
let socket, seq = 1; const pending = new Map()
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = seq++; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })) })
const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value }
const count = (s) => evaluate(`document.querySelectorAll(${arg(s)}).length`)
async function waitFor(fn, label, timeout = 8000) { const start = Date.now(); while (Date.now() - start < timeout) { try { if (await fn()) return true } catch {} await sleep(30) } throw new Error('timeout: ' + label) }
async function navigate(file, scene, ready) { const url = scene ? `${pathToFileURL(path.join(here, file)).href}?scene=${scene}` : pathToFileURL(path.join(here, file)).href; await send('Page.navigate', { url }); await waitFor(async () => evaluate(`!document.getElementById('ERR') && !!document.querySelector(${arg(ready)})`), file) }
async function pointOf(selector, textNeedle = null) { return evaluate(`(() => { const els = Array.from(document.querySelectorAll(${arg(selector)})); const el = ${textNeedle ? `els.find((row) => (row.textContent || '').includes(${arg(textNeedle)}))` : 'els[0]'}; if (!el) throw new Error('missing ' + ${arg(selector)}); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`) }
async function click(selector, textNeedle = null, button = 'left') { const p = await pointOf(selector, textNeedle); await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p }); await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...p, button, buttons: button === 'right' ? 2 : 1, clickCount: 1 }); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...p, button, buttons: 0, clickCount: 1 }) }
async function press(name) { const meta = { Escape: ['Escape', 27], Enter: ['Enter', 13], k: ['KeyK', 75] }[name]; const p = { key: name, code: meta[0], windowsVirtualKeyCode: meta[1], nativeVirtualKeyCode: meta[1] }; await send('Input.dispatchKeyEvent', { type: 'keyDown', ...p }); await send('Input.dispatchKeyEvent', { type: 'keyUp', ...p }) }
const active = () => evaluate(`(() => { const el = document.activeElement; return el ? { tag: el.tagName, id: el.id || '', cls: String(el.className || '').slice(0, 80), text: (el.textContent || '').trim().slice(0, 40) } : null })()`)
async function showFeed() { if (await count('.mc-home.is-scatter') !== 1) return; await evaluate(`(() => { const tab=[...document.querySelectorAll('[role="tab"]')].find(el=>el.textContent.trim()==='信息流'); if(!tab) throw new Error('feed tab'); tab.click(); return true })()`); await waitFor(async () => (await count('.mc-home.is-feed')) === 1, 'feed') }
const results = {}
try {
  await waitFor(async () => { const r = await fetch(`http://127.0.0.1:${port}/json/list`); return r.ok }, 'devtools', 15000)
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((x) => x.type === 'page' && x.webSocketDebuggerUrl)
  socket = new WebSocket(target.webSocketDebuggerUrl); await new Promise((res, rej) => { socket.addEventListener('open', res, { once: true }); socket.addEventListener('error', rej, { once: true }) })
  socket.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
  await send('Page.enable'); await send('Runtime.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

  // 1. menu → dialog → close: where does focus return?
  await navigate('interaction-layer-preview.html', null, '#open-menu')
  await click('#open-menu'); await waitFor(async () => (await count('[role="menu"]')) === 1, 'menu')
  const triggerFocusedBefore = await active()
  await click('[role="menuitem"]', '打开弹窗'); await waitFor(async () => (await count('.mc-ui-dialog')) === 1, 'dialog')
  await waitFor(async () => (await active()).id === 'dialog-input', 'dialog focus').catch(() => {})
  const focusInDialog = await active()
  await press('Escape'); await waitFor(async () => (await count('.mc-ui-dialog')) === 0, 'dialog close'); await sleep(300)
  results.menuDialogCloseFocus = { triggerFocusedBefore, focusInDialog, afterClose: await active() }
  results.menuDialogCloseFocus.leftoverMenus = await evaluate(`Array.from(document.querySelectorAll('[role="menu"]')).map((el) => ({ state: el.getAttribute('data-state'), cls: el.className, opacity: getComputedStyle(el).opacity, animation: getComputedStyle(el).animationName }))`)

  // 2. imperative context menu close focus
  await navigate('interaction-layer-preview.html', null, '#legacy-ctx-area')
  await evaluate(`document.querySelector('#legacy-ctx-area').focus()`)
  const beforeCtx = await active()
  await click('#legacy-ctx-area', null, 'right'); await waitFor(async () => (await count('.mc-ui-menu')) === 1, 'ctx menu')
  const inCtx = await active()
  await press('Escape'); await waitFor(async () => (await count('.mc-ui-menu')) === 0, 'ctx close'); await sleep(300)
  results.contextMenuCloseFocus = { before: beforeCtx, inMenu: inCtx, afterClose: await active() }

  // 3. inline capture + context menu: does one Esc close both?
  await navigate('journey-preview.html', 'home', '.mc-home-plus'); await showFeed(); await sleep(400)
  await click('[data-testid="hero-new-capture"]'); await waitFor(async () => (await count('.mc-home-menu [role="menuitem"]')) === 4, 'plus menu')
  await click('.mc-home-menu [role="menuitem"]', '视频链接'); await waitFor(async () => (await count('.mc-capture-inline')) === 1, 'inline capture')
  await click('.mc-home-card', null, 'right'); await waitFor(async () => (await count('.mc-ui-menu')) === 1, 'context menu')
  const beforeEsc = { menu: await count('.mc-ui-menu'), inline: await count('.mc-capture-inline') }
  await press('Escape'); await sleep(250)
  results.inlineCapturePlusContextMenuEsc = { before: beforeEsc, afterOneEsc: { menu: await count('.mc-ui-menu'), inline: await count('.mc-capture-inline') } }
  const failures = []
  if (results.menuDialogCloseFocus.afterClose?.id !== 'open-menu') failures.push('menu→dialog close did not focus the trigger')
  if (results.contextMenuCloseFocus.afterClose?.id !== 'legacy-ctx-area') failures.push('context menu close did not focus the anchor')
  if (results.inlineCapturePlusContextMenuEsc.afterOneEsc?.menu !== 0 || results.inlineCapturePlusContextMenuEsc.afterOneEsc?.inline !== 1) failures.push('one Escape did not close only the menu')
  if ((results.menuDialogCloseFocus.leftoverMenus || []).length) failures.push('closing menu left a role=menu node behind')
  if (failures.length) { console.error('FOCUS FAIL: ' + failures.join('; ')); process.exitCode = 1 } else console.log('PASS: focus and Escape layering checks')
  console.log(JSON.stringify({ results, failures }, null, 2))
} catch (e) { console.error('AUDIT FAIL', e.message); process.exitCode = 1 }
finally { try { socket?.close() } catch {}; try { chrome.kill('SIGTERM') } catch {}; await sleep(200); try { chrome.kill('SIGKILL') } catch {}; try { rmSync(profile, { recursive: true, force: true }) } catch {} }
