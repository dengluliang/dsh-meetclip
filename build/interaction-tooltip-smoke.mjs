import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const port = 9418
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const profile = mkdtempSync(path.join(tmpdir(), 'mc-tip-fix-'))
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files',
  '--no-first-run','--disable-crash-reporter','--disable-breakpad','--force-device-scale-factor=1',
  `--user-data-dir=${profile}`,'--window-size=1440,1000',`--remote-debugging-port=${port}`,'about:blank'
], { stdio: 'ignore' })
let socket, seq = 1
const pending = new Map(); const errors = []
function send(method, params = {}) { return new Promise((resolve, reject) => { const id = seq++; pending.set(id,{resolve,reject}); socket.send(JSON.stringify({id,method,params})) }) }
async function evaluate(expression) { const r = await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true}); if(r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text); return r.result?.value }
const waitFor = async (fn,msg,t=8000)=>{const s=Date.now();while(Date.now()-s<t){try{if(await fn())return true}catch{}await sleep(20)}throw new Error(msg)}
const results = []
const assert = (cond, label) => { results.push({ ok: !!cond, label }); console.log((cond ? '  ok  ' : '  FAIL ') + label) }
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
  const vp = await evaluate(`({ w: innerWidth, h: innerHeight })`)
  const hover = async (x,y) => send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y,button:'none'})
  const trigger = await evaluate(`(() => { const r = document.querySelector('#tooltip-trigger').getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 } })()`)
  const tipState = () => evaluate(`(() => { const el = document.querySelector('.mc-ui-tooltip'); const cs = el ? getComputedStyle(el) : null; return { present: !!el, state: el?.getAttribute('data-state') ?? null, anim: cs?.animationName ?? null, dur: cs?.animationDuration ?? null } })()`)

  // 1. Single move out of viewport: new window-leave safety closes it and plays fadeOut.
  await hover(trigger.x, trigger.y)
  await waitFor(async()=> (await tipState()).present, 'open for viewport-leave test', 3000)
  await sleep(150)
  await hover(8, 960)
  await waitFor(async()=> (await tipState()).state === 'closed', 'closed after leaving viewport', 500)
  const closedInfo = await tipState()
  assert(closedInfo.present && closedInfo.anim === 'mcuiFadeOut' && closedInfo.dur === '0.1s', `viewport-leave: closed state plays mcuiFadeOut 0.1s (${JSON.stringify(closedInfo)})`)
  const tGone = Date.now()
  await waitFor(async()=> !(await tipState()).present, 'unmount after viewport-leave fadeOut', 1000)
  const goneMs = Date.now() - tGone
  assert(goneMs <= 250, `viewport-leave: tooltip unmounts after exit animation (${goneMs}ms after observing closed)`)
  await hover(400, 700)

  // 2. In-viewport leave still uses Radix's hoverable grace area: second move closes.
  await hover(trigger.x, trigger.y)
  await waitFor(async()=> (await tipState()).present, 'open for in-viewport test', 3000)
  await sleep(150)
  await hover(400, 700)
  await sleep(60)
  const firstMove = await tipState()
  assert(firstMove.present && firstMove.state === 'delayed-open', 'in-viewport single synthetic move: Radix grace area waits for another pointermove (still delayed-open)')
  await hover(430, 710)
  await waitFor(async()=> (await tipState()).state === 'closed', 'closed after second move', 500)
  const inViewClosed = await tipState()
  assert(inViewClosed.present && inViewClosed.anim === 'mcuiFadeOut', 'in-viewport leave: closed state plays mcuiFadeOut')
  await waitFor(async()=> !(await tipState()).present, 'unmount after in-viewport fadeOut', 1000)
  assert(true, 'in-viewport leave: tooltip unmounts after exit animation')

  // 3. Hover onto content keeps it open; leaving content closes.
  await hover(trigger.x, trigger.y)
  await waitFor(async()=> (await tipState()).present, 'open for hoverable content test', 3000)
  const tipRect = await evaluate(`(() => { const r = document.querySelector('.mc-ui-tooltip').getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 } })()`)
  await hover(tipRect.x, tipRect.y)
  await sleep(250)
  const onContent = await tipState()
  assert(onContent.present && onContent.state === 'delayed-open', 'hoverable content: pointer over tooltip keeps it open')
  await hover(400, 700); await sleep(50); await hover(430, 710)
  await waitFor(async()=> !(await tipState()).present, 'unmount after leaving content', 1000)
  assert(true, 'hoverable content: leaving tooltip closes and unmounts')

  // 4. Focus open, blur closes; focus open, Escape closes.
  await evaluate(`document.querySelector('#tooltip-trigger').focus()`)
  await waitFor(async()=> (await tipState()).present, 'open on focus', 3000)
  assert((await tipState()).state === 'instant-open', 'focus open state is instant-open')
  await evaluate(`document.querySelector('#open-dialog').focus()`)
  await waitFor(async()=> !(await tipState()).present, 'close on blur', 1000)
  assert(true, 'blur closes tooltip')
  await evaluate(`document.querySelector('#tooltip-trigger').focus()`)
  await waitFor(async()=> (await tipState()).present, 'open on focus again', 3000)
  await send('Input.dispatchKeyEvent', { type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27, nativeVirtualKeyCode:27 })
  await send('Input.dispatchKeyEvent', { type:'keyUp', key:'Escape', code:'Escape', windowsVirtualKeyCode:27, nativeVirtualKeyCode:27 })
  await waitFor(async()=> !(await tipState()).present, 'close on Escape', 1000)
  assert(true, 'Escape closes tooltip')

  // 5. Reopen after close still works (controlled state did not get stuck).
  await hover(trigger.x, trigger.y)
  await waitFor(async()=> (await tipState()).present, 'reopen after closes', 3000)
  assert((await tipState()).state === 'delayed-open', 'reopen after close works (delayed-open)')
  await hover(8, 960)
  await waitFor(async()=> !(await tipState()).present, 'close again', 1000)

  assert(errors.length === 0, `no browser runtime errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  const failed = results.filter(r => !r.ok)
  console.log(`\n${failed.length ? 'FAIL' : 'PASS'}: ${results.length - failed.length}/${results.length} tooltip checks`)
  if (failed.length) process.exitCode = 1
} catch (err) { console.error('VERIFY FAIL:', err); process.exitCode = 1 }
finally { try{socket?.close()}catch{}; try{chrome.kill('SIGTERM')}catch{}; await sleep(250); try{chrome.kill('SIGKILL')}catch{}; try{rmSync(profile,{recursive:true,force:true})}catch{} }
