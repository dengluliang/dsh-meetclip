import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const profile=mkdtempSync(path.join(tmpdir(),'mc-stress-smoke-'))
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files','--no-first-run','--force-device-scale-factor=1','--disable-background-timer-throttling','--disable-renderer-backgrounding',`--user-data-dir=${profile}`,'--window-size=1440,1000','--remote-debugging-port=9394','about:blank'],{stdio:'ignore'})
let socket,seq=1;const pending=new Map();const errors=[]
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=seq++;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))})
const evaluate=async(expression)=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value}
async function waitFor(fn,label,timeout=20000){const start=Date.now();while(Date.now()-start<timeout){try{if(await fn())return true}catch{}await sleep(25)}throw new Error('timeout '+label)}
const INIT = `(() => {
 const count = Number(new URLSearchParams(location.search).get('count') || 0)
 let realFetch
 Object.defineProperty(globalThis, 'fetch', {
  configurable: true,
  get() { return realFetch },
  set(value) {
   realFetch = function(url, opts) {
    return Promise.resolve(value(url, opts)).then(async (res) => {
     if (count > 0 && String(url).includes('/api/home') && res && typeof res.text === 'function') {
      const raw = await res.text(); let data; try { data = JSON.parse(raw) } catch { return res }
      const base = (data.items || [])
      if (base.length) {
       data.items = Array.from({ length: count }, (_, i) => { const row = base[i % base.length]; return { ...row, id: 'stress-' + i, title: (row.title || '记录') + ' #' + i } })
       data.stats = { ...(data.stats || {}), total: count }
      }
      return { ok: res.ok, status: res.status, text: async () => JSON.stringify(data) }
     }
     return res
    })
   }
  }
 })
 try { Object.defineProperty(document, 'startViewTransition', { value: undefined, configurable: true }) } catch {}
 window.__rafLog = []; window.__t0 = performance.now()
 const loop = (t) => { window.__rafLog.push(t); requestAnimationFrame(loop) }
 requestAnimationFrame(loop)
})()`
const STATS = (from,to) => `(() => {
 const log = window.__rafLog.filter((t) => t >= ${from} && t <= ${to})
 const gaps = []; for (let i = 1; i < log.length; i += 1) gaps.push(log[i] - log[i-1])
 gaps.sort((a,b) => a-b)
 const q = (p) => gaps.length ? Math.round(gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * p))] * 10) / 10 : 0
 return { frames: gaps.length, medianGapMs: q(0.5), p95GapMs: q(0.95), maxGapMs: q(0.999), over33ms: gaps.filter((g) => g > 33).length }
})()`
try{
 await sleep(900)
 const target=(await (await fetch('http://127.0.0.1:9394/json/list')).json()).find(x=>x.type==='page'&&x.webSocketDebuggerUrl)
 socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise((res,rej)=>{socket.addEventListener('open',res,{once:true});socket.addEventListener('error',rej,{once:true})})
 socket.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails?.exception?.description||m.params.exceptionDetails?.text)})
 await send('Page.enable');await send('Runtime.enable');await send('Page.addScriptToEvaluateOnNewDocument',{source: INIT})
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false})
 await send('Emulation.setCPUThrottlingRate',{rate:Number(process.env.MC_STRESS_CPU || 4)})
 const out={}
 for (const count of [60, 500]) {
  const url=pathToFileURL(path.join(here,'journey-preview.html')).href+`?scene=home&count=${count}`
  const started=Date.now(); await send('Page.navigate',{url})
  await waitFor(async()=>evaluate(`document.querySelectorAll('.mc-scatter-card').length >= 1`),`scatter ${count}`)
  await sleep(500)
  const readyMs=Date.now()-started
  const readyAt=await evaluate(`performance.now()`)
  const loadFrames=await evaluate(STATS('window.__t0', String(readyAt)))
  await sleep(1200)
  await evaluate(`(()=>{ window.__toggleStart = performance.now(); const el=[...document.querySelectorAll('.mc-home-seg [role=tab]')].find(e=>e.textContent.includes('信息流')); el.click(); return true })()`)
  await waitFor(async()=>evaluate(`document.querySelectorAll('.mc-home.is-feed').length===1 && document.querySelectorAll('.mc-home-cell').length >= ${count}`),`feed ${count}`)
  const feedAt=await evaluate(`performance.now()`)
  const feedFrames=await evaluate(STATS('window.__toggleStart', String(feedAt)))
  await sleep(300)
  await evaluate(`(()=>{ window.__scatterStart = performance.now(); const el=[...document.querySelectorAll('.mc-home-seg [role=tab]')].find(e=>e.textContent.includes('散落')); el.click(); return true })()`)
  await waitFor(async()=>evaluate(`document.querySelectorAll('.mc-scatter-card').length >= 1`),`scatter again ${count}`)
  await sleep(500)
  const scatterAt=await evaluate(`performance.now()`)
  await sleep(200)
  const scatterFrames=await evaluate(STATS('window.__scatterStart', String(scatterAt)))
  out[count]={cards:count,rendered:await evaluate(`document.querySelectorAll('.mc-scatter-card').length`),readyMs,loadFrames,feedFrames,scatterFrames}
 }
 console.log(JSON.stringify({out,errors},null,2))
}catch(e){console.error('STRESS FAIL',e.message);process.exitCode=1}
finally{try{socket?.close()}catch{};try{chrome.kill('SIGTERM')}catch{};await sleep(200);try{chrome.kill('SIGKILL')}catch{};try{rmSync(profile,{recursive:true,force:true})}catch{}}
