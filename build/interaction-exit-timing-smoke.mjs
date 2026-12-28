import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const port = 9419
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const profile = mkdtempSync(path.join(tmpdir(), 'mc-reg-'))
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files',
  '--no-first-run','--disable-crash-reporter','--disable-breakpad','--force-device-scale-factor=1',
  '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding',
  `--user-data-dir=${profile}`,'--window-size=1440,1000',`--remote-debugging-port=${port}`,'about:blank'
], { stdio: 'ignore' })
let socket, seq = 1
const pending = new Map(); const errors = []
function send(method, params = {}) { return new Promise((resolve, reject) => { const id = seq++; pending.set(id,{resolve,reject}); socket.send(JSON.stringify({id,method,params})) }) }
async function evaluate(expression) { const r = await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true}); if(r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text); return r.result?.value }
const waitFor = async (fn,msg,t=8000)=>{const s=Date.now();while(Date.now()-s<t){try{if(await fn())return true}catch{}await sleep(20)}throw new Error(msg)}
const results = []
const assert = (cond, label) => { results.push({ ok: !!cond, label }); console.log((cond ? '  ok  ' : '  FAIL ') + label) }
const KEYS = {
  Escape: { code: 'Escape', key: 'Escape', keyCode: 27 },
  ArrowDown: { code: 'ArrowDown', key: 'ArrowDown', keyCode: 40 },
  ArrowRight: { code: 'ArrowRight', key: 'ArrowRight', keyCode: 39 },
  ArrowLeft: { code: 'ArrowLeft', key: 'ArrowLeft', keyCode: 37 },
  Enter: { code: 'Enter', key: 'Enter', keyCode: 13 },
  Space: { code: 'Space', key: ' ', keyCode: 32 }
}
async function pressKey(name, modifiers = 0) {
  const k = KEYS[name]
  const payload = { key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, nativeVirtualKeyCode: k.keyCode, modifiers }
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...payload })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...payload })
  // Headless Chrome hides the page on Escape (document.hidden=true), which freezes CSS animations; bring it back to keep exit animations measurable.
  if (name === 'Escape') await send('Page.bringToFront')
  await sleep(60)
}
const rectOf = (sel, text) => evaluate(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(sel)})]; const el = ${JSON.stringify(text)} ? els.find(e => (e.textContent||'').includes(${JSON.stringify(text)})) : els[0]; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 } })()`)
const click = async (sel, text) => {
  const p = await rectOf(sel, text)
  if (!p) throw new Error('missing click target ' + sel + ' ' + (text || ''))
  await send('Input.dispatchMouseEvent', { type:'mouseMoved', x:p.x, y:p.y, button:'none' })
  await send('Input.dispatchMouseEvent', { type:'mousePressed', x:p.x, y:p.y, button:'left', buttons:1, clickCount:1 })
  await send('Input.dispatchMouseEvent', { type:'mouseReleased', x:p.x, y:p.y, button:'left', buttons:0, clickCount:1 })
  await sleep(80)
}
const hoverAt = (x,y) => send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y,button:'none'})
function instrument(selector, key) {
  return evaluate(`(() => {
    const sel = ${JSON.stringify(selector)}
    window[${JSON.stringify('__trace_' + key)}] = []
    const start = performance.now()
    const snap = (label) => {
      const el = document.querySelector(sel)
      const cs = el ? getComputedStyle(el) : null
      window[${JSON.stringify('__trace_' + key)}].push({ label, t: Math.round(performance.now() - start), present: !!el, state: el?.getAttribute('data-state') ?? null, anim: cs?.animationName ?? null, dur: cs?.animationDuration ?? null })
    }
    const observer = new MutationObserver(() => snap('mut'))
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] })
    window[${JSON.stringify('__obs_' + key)}] = observer
    let n = 0
    const loop = () => { snap('raf' + (n++)); if (performance.now() - start < 700) requestAnimationFrame(loop) }
    requestAnimationFrame(loop)
    return true
  })()`)
}
function readTrace(key, unmounted) {
  return evaluate(`(() => { window[${JSON.stringify('__obs_' + key)}]?.disconnect(); const t = window[${JSON.stringify('__trace_' + key)}]; const firstClosed = t.find(x => x.state === 'closed'); const firstGone = t.find(x => !x.present); return { unmounted: ${unmounted}, states: [...new Set(t.map(x=>x.state))], anims: [...new Set(t.map(x=>x.anim))], firstClosed, firstGone, closedAt: firstClosed?.t ?? null, goneAt: firstGone?.t ?? null, exitMs: firstClosed && firstGone ? firstGone.t - firstClosed.t : null } })()`)
}

try {
  await waitFor(async()=>{const r=await fetch(`http://127.0.0.1:${port}/json/list`);if(!r.ok)return false;const l=await r.json();return l.find(i=>i.type==='page'&&i.webSocketDebuggerUrl)},'devtools',12000)
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  socket = new WebSocket(list.find(i=>i.type==='page').webSocketDebuggerUrl)
  await new Promise((res,rej)=>{socket.addEventListener('open',res,{once:true});socket.addEventListener('error',rej,{once:true})})
  socket.addEventListener('message',(ev)=>{const m=JSON.parse(ev.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);return}; if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description||m.params.exceptionDetails?.text)})
  await send('Page.enable');await send('Runtime.enable')
  await send('Page.navigate',{url:pathToFileURL(path.join(root,'build/interaction-layer-preview.html')).href})
  await waitFor(()=>evaluate('window.__layerPreviewReady===true'),'ready')
  await sleep(200)

  // --- Popover exit timing ---
  await click('#open-popover')
  await waitFor(async()=> evaluate(`!!document.querySelector('.mc-ui-popover[data-state="open"]')`), 'popover open')
  await sleep(220)
  await instrument('.mc-ui-popover', 'popover')
  await click('#open-popover')
  let popUnmounted = true
  try { await waitFor(async()=> evaluate(`document.querySelectorAll('.mc-ui-popover').length === 0`), 'popover unmounted', 1200) } catch { popUnmounted = false }
  const popTrace = await readTrace('popover', popUnmounted)
  console.log('popover trace:', JSON.stringify(popTrace))
  assert(popUnmounted, 'popover: unmounts after close')
  assert(popTrace.firstClosed && popTrace.firstClosed.anim === 'mcuiFadeOut', 'popover: closed state plays mcuiFadeOut')
  assert(popTrace.exitMs != null && popTrace.exitMs >= 120 && popTrace.exitMs <= 260, `popover: stays mounted for exit window then unmounts (${popTrace.exitMs}ms)`)
  await sleep(80)
  assert((await evaluate(`document.activeElement?.id || ''`)) === 'open-popover', `popover: focus remains/returns to trigger (active=${await evaluate(`document.activeElement?.id || document.activeElement?.tagName || ''`)})`)

  // --- Dialog exit timing + focus restore ---
  await click('#open-dialog')
  await waitFor(async()=> evaluate(`!!document.querySelector('.mc-ui-dialog[data-state="open"]')`), 'dialog open')
  await waitFor(async()=> evaluate(`document.activeElement?.id === 'dialog-input'`), 'dialog focus')
  await sleep(180)
  await instrument('.mc-ui-dialog', 'dialog')
  await pressKey('Escape')
  let dialogUnmounted = true
  try { await waitFor(async()=> evaluate(`document.querySelectorAll('.mc-ui-dialog').length === 0`), 'dialog unmounted', 1200) } catch { dialogUnmounted = false }
  const dialogTrace = await readTrace('dialog', dialogUnmounted)
  console.log('dialog trace:', JSON.stringify(dialogTrace))
  assert(dialogUnmounted, 'dialog: unmounts after close')
  assert(dialogTrace.firstClosed && dialogTrace.firstClosed.anim === 'mcuiDialogOut', 'dialog: closed state plays mcuiDialogOut')
  assert(dialogTrace.exitMs != null && dialogTrace.exitMs >= 120 && dialogTrace.exitMs <= 260, `dialog: exit window before unmount (${dialogTrace.exitMs}ms)`)
  await waitFor(async()=> evaluate(`document.activeElement?.id === 'open-dialog'`), 'dialog focus restores to opener', 2000)
  assert(true, 'dialog: focus restores to opener after unmount')

  // --- Menu exit timing + focus restore ---
  await click('#open-menu')
  await waitFor(async()=> evaluate(`document.querySelectorAll('.mc-ui-menu').length === 1`), 'menu open')
  await sleep(200)
  await instrument('.mc-ui-menu', 'menu')
  await pressKey('Escape')
  let menuUnmounted = true
  try { await waitFor(async()=> evaluate(`document.querySelectorAll('.mc-ui-menu').length === 0`), 'menu unmounted', 1200) } catch { menuUnmounted = false }
  const menuTrace = await readTrace('menu', menuUnmounted)
  console.log('menu trace:', JSON.stringify(menuTrace))
  assert(menuUnmounted, 'menu: unmounts after close')
  assert(menuTrace.firstClosed && menuTrace.firstClosed.anim === 'mcuiMenuOut', 'menu: closed state plays mcuiMenuOut')
  assert(menuTrace.exitMs != null && menuTrace.exitMs >= 80 && menuTrace.exitMs <= 240, `menu: exit window before unmount (${menuTrace.exitMs}ms)`)
  await waitFor(async()=> evaluate(`document.activeElement?.id === 'open-menu'`), 'menu focus restores to trigger', 2000)
  assert(true, 'menu: focus restores to trigger after close')

  // --- Submenu: Escape while open closes root cleanly and focus returns ---
  await click('#open-menu')
  await waitFor(async()=> evaluate(`document.querySelectorAll('.mc-ui-menu').length === 1`), 'menu open for submenu Escape')
  await sleep(200)
  const subTrigger = await rectOf('[role="menuitem"]', '更多操作')
  await hoverAt(subTrigger.x, subTrigger.y)
  await waitFor(async()=> evaluate(`!!document.querySelector('.mc-ui-menu--sub[data-state="open"]')`), 'submenu open')
  await sleep(160)
  await instrument('.mc-ui-menu--sub', 'subEsc')
  await pressKey('Escape')
  let allMenusGone = true
  try { await waitFor(async()=> evaluate(`document.querySelectorAll('.mc-ui-menu').length === 0`), 'all menus gone after submenu Escape', 1500) } catch { allMenusGone = false }
  const subEscTrace = await readTrace('subEsc', allMenusGone)
  console.log('submenu-root-Escape trace:', JSON.stringify(subEscTrace))
  await sleep(200)
  assert(allMenusGone && (await evaluate(`document.querySelectorAll('.mc-ui-menu').length`)) === 0, 'submenu: Escape closes root, both menus unmount (no stuck submenu)')
  await waitFor(async()=> evaluate(`document.activeElement?.id === 'open-menu'`), 'submenu escape restores menu focus', 2000)
  assert(true, 'submenu: focus returns to menu trigger after close')

  // --- Submenu: keyboard ArrowRight opens, ArrowLeft closes only submenu with exit animation ---
  await evaluate(`document.querySelector('#open-menu').focus()`)
  await pressKey('Enter')
  await waitFor(async()=> evaluate(`document.querySelectorAll('.mc-ui-menu').length === 1`), 'menu opens by keyboard')
  await waitFor(async()=> evaluate(`document.activeElement?.textContent?.includes('打开弹窗')`), 'first item focused')
  await pressKey('ArrowDown')
  await pressKey('ArrowDown')
  await waitFor(async()=> evaluate(`document.activeElement?.textContent?.includes('更多操作')`), 'submenu trigger focused')
  await pressKey('ArrowRight')
  await waitFor(async()=> evaluate(`!!document.querySelector('.mc-ui-menu--sub[data-state="open"]')`), 'submenu opens by ArrowRight')
  await waitFor(async()=> evaluate(`document.activeElement?.textContent?.includes('从子菜单打开搜索')`), 'submenu first item focused')
  await sleep(160)
  await instrument('.mc-ui-menu--sub', 'subKb')
  await pressKey('ArrowLeft')
  let subKbUnmounted = true
  try { await waitFor(async()=> evaluate(`document.querySelectorAll('.mc-ui-menu--sub').length === 0`), 'submenu closed by ArrowLeft', 2500) } catch { subKbUnmounted = false }
  const subKbTrace = await readTrace('subKb', subKbUnmounted)
  console.log('submenu-keyboard-close trace:', JSON.stringify(subKbTrace))
  assert(subKbUnmounted, 'submenu keyboard: ArrowLeft unmounts only the submenu')
  assert(subKbTrace.firstClosed && subKbTrace.firstClosed.anim === 'mcuiMenuOut', 'submenu keyboard: closed state plays mcuiMenuOut')
  assert((await evaluate(`document.querySelectorAll('.mc-ui-menu').length`)) === 1 && (await evaluate(`document.querySelector('.mc-ui-menu:not(.mc-ui-menu--sub)')?.getAttribute('data-state')`)) === 'open', 'submenu keyboard: root menu stays open')
  assert((await evaluate(`document.activeElement?.textContent?.includes('更多操作')`)), 'submenu keyboard: focus returns to submenu trigger')
  await pressKey('Escape')
  await waitFor(async()=> evaluate(`document.querySelectorAll('.mc-ui-menu').length === 0`), 'root menu closed by Escape')
  assert(true, 'root menu: Escape after submenu close still works')

  // --- Submenu: selecting an item opens the dialog ---
  await click('#open-menu')
  await waitFor(async()=> evaluate(`document.querySelectorAll('.mc-ui-menu').length === 1`), 'menu open for submenu action')
  await sleep(180)
  const subTrigger2 = await rectOf('[role="menuitem"]', '更多操作')
  await hoverAt(subTrigger2.x, subTrigger2.y)
  await waitFor(async()=> evaluate(`!!document.querySelector('.mc-ui-menu--sub[data-state="open"]')`), 'submenu open for action')
  await sleep(160)
  await click('.mc-ui-menu--sub [role="menuitem"]', '从子菜单打开搜索')
  await waitFor(async()=> evaluate(`!!document.querySelector('.mc-ui-search-dialog')`), 'submenu action opens search dialog', 3000)
  await waitFor(async()=> evaluate(`document.activeElement?.getAttribute('aria-label') === '搜索会摘'`), 'search focus', 2000)
  assert(true, 'submenu: item selection opens search dialog with focus')
  await sleep(300)
  const leftoverMenus = await evaluate(`document.querySelectorAll('.mc-ui-menu').length`)
  assert(leftoverMenus === 0, `submenu: menus unmount after action (leftover=${leftoverMenus})`)
  await pressKey('Escape')
  await waitFor(async()=> evaluate(`document.querySelectorAll('.mc-ui-search-dialog').length === 0`), 'search closes')
  await sleep(200)

  assert(errors.length === 0, `no browser runtime errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  const failed = results.filter(r => !r.ok)
  console.log(`\n${failed.length ? 'FAIL' : 'PASS'}: ${results.length - failed.length}/${results.length} regression timing checks`)
  if (failed.length) process.exitCode = 1
} catch (err) { console.error('REGRESSION FAIL:', err); process.exitCode = 1 }
finally { try{socket?.close()}catch{}; try{chrome.kill('SIGTERM')}catch{}; await sleep(250); try{chrome.kill('SIGKILL')}catch{}; try{rmSync(profile,{recursive:true,force:true})}catch{} }
