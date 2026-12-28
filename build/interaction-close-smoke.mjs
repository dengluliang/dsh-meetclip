import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const port = Number(process.env.MC_CLOSE_PORT || 9397)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const profile = mkdtempSync(path.join(tmpdir(), 'mc-close-smoke-'))
const chrome = spawn(chromePath, ['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files','--no-first-run','--force-device-scale-factor=1','--disable-background-timer-throttling','--disable-renderer-backgrounding',`--user-data-dir=${profile}`,'--window-size=1440,1000',`--remote-debugging-port=${port}`,'about:blank'], { stdio: 'ignore' })
const arg = (v) => JSON.stringify(v)
let socket, seq = 1
const pending = new Map()
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = seq++; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })) })
const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value }
const count = (sel) => evaluate(`document.querySelectorAll(${arg(sel)}).length`)
async function waitFor(fn, label, timeout = 8000) { const start = Date.now(); let last; while (Date.now() - start < timeout) { try { if (await fn()) return true } catch (e) { last = e } await sleep(40) } throw new Error('timeout: ' + label + (last ? ' (' + last.message + ')' : '')) }
async function navigate(file, scene, ready) { const url = scene ? `${pathToFileURL(path.join(here, file)).href}?scene=${scene}` : pathToFileURL(path.join(here, file)).href; await send('Page.navigate', { url }); await waitFor(async () => evaluate(`!document.getElementById('ERR') && !!document.querySelector(${arg(ready)})`), `${file} ${scene || ''}`) }
async function pointOf(selector, textNeedle = null) { return evaluate(`(() => { const els = Array.from(document.querySelectorAll(${arg(selector)})); const el = ${textNeedle ? `els.find((row) => (row.textContent || '').includes(${arg(textNeedle)}))` : 'els[0]'}; if (!el) throw new Error('missing ' + ${arg(selector)}); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`) }
async function click(selector, textNeedle = null) { const p = await pointOf(selector, textNeedle); await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p }); await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...p, button: 'left', buttons: 1, clickCount: 1 }); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...p, button: 'left', buttons: 0, clickCount: 1 }) }
async function press(name, modifiers = 0, fast = false) { const meta = { Escape: ['Escape', 27], k: ['KeyK', 75], Enter: ['Enter', 13], Delete: ['Delete', 46] }[name]; const p = { key: name, code: meta[0], windowsVirtualKeyCode: meta[1], nativeVirtualKeyCode: meta[1], modifiers }; await send('Input.dispatchKeyEvent', { type: 'keyDown', ...p, ...(name === 'Enter' ? { text: '\r' } : {}) }); await send('Input.dispatchKeyEvent', { type: 'keyUp', ...p }); if (!fast) await sleep(100) }
async function showFeed() { if (await count('.mc-home.is-scatter') !== 1) return; await evaluate(`(() => { const tab=[...document.querySelectorAll('[role="tab"]')].find(el=>el.textContent.trim()==='信息流'); if(!tab) throw new Error('feed tab'); tab.click(); return true })()`); await waitFor(async () => (await count('.mc-home.is-feed')) === 1, 'feed') }
async function samples(label, selector, close) { const before = await evaluate(`(() => { const el=document.querySelector(${arg(selector)}); const cs=el && getComputedStyle(el); return el ? { state: el.getAttribute('data-state'), animationName: cs.animationName, duration: cs.animationDuration, animations: el.getAnimations?.().length } : null })()`); await close(); const out = []; let prev = 0; for (const t of [0, 40, 120, 220, 400, 800]) { if (t > prev) await sleep(t - prev); prev = t; out.push({ t, count: await count(selector) }) } if (label.includes('加号')) { const dbg = await evaluate(`(() => { const els=[...document.querySelectorAll(${arg(selector)})]; return els.map(el => { const cs=getComputedStyle(el); return { state: el.getAttribute('data-state'), display: cs.display, animationName: cs.animationName, opacity: cs.opacity, current: document.querySelector('.mc-home-capture')?.getAttribute('data-menu'), html: el.outerHTML.slice(0,120) } }) })()`); console.error('DEBUG-MENU', JSON.stringify(dbg)) } return { label, before, after: out } }
const results = []
try {
  await waitFor(async () => { const r = await fetch(`http://127.0.0.1:${port}/json/list`); return r.ok }, 'devtools', 15000)
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((x) => x.type === 'page' && x.webSocketDebuggerUrl)
  socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { socket.addEventListener('open', res, { once: true }); socket.addEventListener('error', rej, { once: true }) })
  socket.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
  await send('Page.enable'); await send('Runtime.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

  await navigate('journey-preview.html', 'home', '.mc-home-plus')
  await click('[aria-label="使用指南"]'); await waitFor(async () => (await count('.mc-ui-dialog.mc-help-dialog')) === 1, 'help opens')
  results.push(await samples('journey preview · Help 对话框', '.mc-ui-dialog.mc-help-dialog', async () => { await press('Escape', 0, true) }))

  await navigate('journey-preview.html', 'home', '.mc-home-plus')
  await press('k', 4); await waitFor(async () => (await count('.mc-ui-search-dialog')) === 1, 'search opens')
  results.push(await samples('journey preview · 全局搜索', '.mc-ui-search-dialog', async () => { await press('Escape', 0, true) }))

  await navigate('journey-preview.html', 'home', '.mc-home-plus'); await showFeed()
  await click('.mc-topbar-nav button', '记录'); await waitFor(async () => (await count('.mc-item')) > 0, 'records ready')
  await evaluate(`document.querySelector('.mc-item').focus()`); await press('Escape', 0, true).catch(() => {})
  await press('Delete', 0, true); await waitFor(async () => (await count('.mc-ui-dialog--confirm')) === 1, 'confirm opens')
  results.push(await samples('journey preview · 记录删除确认框', '.mc-ui-dialog--confirm', async () => { await click('.mc-ui-dialog--confirm button', '取消') }))
  await press('Escape', 0, true)

  await navigate('journey-preview.html', 'home', '.mc-home-plus'); await showFeed()
  await click('[data-testid="hero-new-capture"]'); await waitFor(async () => (await count('.mc-home-menu [role="menuitem"]')) === 4, 'menu opens')
  results.push(await samples('journey preview · 首页加号菜单', '.mc-home-menu[role="menu"]', async () => { await press('Escape', 0, true) }))

  await navigate('journey-preview.html', 'home', '.mc-home-plus'); await showFeed()
  await click('[data-testid="hero-new-capture"]'); await waitFor(async () => (await count('.mc-home-menu [role="menuitem"]')) === 4, 'menu opens')
  await click('.mc-home-menu [role="menuitem"]', '视频链接'); await waitFor(async () => (await count('.mc-capture-inline')) === 1, 'inline opens')
  results.push(await samples('journey preview · 内联采集面板', '.mc-capture-inline', async () => { await press('Escape', 0, true) }))

  await navigate('interaction-layer-preview.html', null, '#open-dialog')
  await click('#open-dialog'); await waitFor(async () => (await count('.mc-ui-dialog')) === 1, 'layer dialog opens')
  results.push(await samples('layer fixture · 常驻 Dialog（对照）', '.mc-ui-dialog', async () => { await press('Escape', 0, true) }))

  const failures = []
  for (const row of results) {
    const last = row.after[row.after.length - 1]
    if (last.count !== 0) failures.push(row.label + ' did not unmount after 800ms')
    const beforeState = row.before
    if (beforeState && beforeState.animations === 0) failures.push(row.label + ' had no exit/entrance animation while open')
  }
  if (failures.length) { console.error('CLOSE FAIL: ' + failures.join('; ')); process.exitCode = 1 } else console.log('PASS: close timing and exit animation checks')
  console.log(JSON.stringify({ results, failures }, null, 2))
} catch (e) { console.error('AUDIT FAIL', e.message); process.exitCode = 1 }
finally { try { socket?.close() } catch {}; try { chrome.kill('SIGTERM') } catch {}; await sleep(200); try { chrome.kill('SIGKILL') } catch {}; try { rmSync(profile, { recursive: true, force: true }) } catch {} }
