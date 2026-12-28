import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const profile=mkdtempSync(path.join(tmpdir(),'mc-state-smoke-'))
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files','--no-first-run','--force-device-scale-factor=1','--disable-background-timer-throttling',`--user-data-dir=${profile}`,'--window-size=1440,1000','--remote-debugging-port=9395','about:blank'],{stdio:'ignore'})
let socket,seq=1;const pending=new Map();const logs=[]
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=seq++;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))})
const evaluate=async(expression)=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value}
async function waitFor(fn,label,timeout=8000){const start=Date.now();while(Date.now()-start<timeout){try{if(await fn())return true}catch{}await sleep(30)}throw new Error('timeout '+label)}
async function clickText(sel,text){const p=await evaluate(`(()=>{const el=[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>(e.textContent||'').includes(${JSON.stringify(text)})); if(!el) throw new Error('missing ${text}'); const r=el.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);await send('Input.dispatchMouseEvent',{type:'mouseMoved',...p});await send('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'left',buttons:1,clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button:'left',buttons:0,clickCount:1})}
try{
 await waitFor(async()=>{try{return (await fetch('http://127.0.0.1:9395/json/list')).ok}catch{return false}},'devtools',15000)
 const target=(await (await fetch('http://127.0.0.1:9395/json/list')).json()).find(x=>x.type==='page'&&x.webSocketDebuggerUrl)
 socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise((res,rej)=>{socket.addEventListener('open',res,{once:true});socket.addEventListener('error',rej,{once:true})})
 socket.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown')logs.push(m.params.exceptionDetails?.exception?.description||m.params.exceptionDetails?.text)})
 await send('Page.enable');await send('Runtime.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false})
 await send('Page.navigate',{url:pathToFileURL(path.join(here,'journey-preview.html')).href+'?scene=home'})
 await waitFor(async()=>evaluate(`!!document.querySelector('.mc-home-plus')`),'home'); await sleep(300)
 await evaluate(`(()=>{const el=[...document.querySelectorAll('.mc-home-seg [role=tab]')].find(e=>e.textContent.includes('信息流')); if(!el) throw new Error('mode tab missing'); el.click(); return true})()`); await sleep(250)
 // filter, sort, scroll
 const filter=await evaluate(`(()=>{const els=[...document.querySelectorAll('.mc-home-chips [role=tab]')].filter(e=>e.textContent.includes('会议')); if(!els.length) return null; els[0].click(); return els[0].textContent})()`)
 await sleep(200)
 await evaluate(`(()=>{const sel=document.querySelector('.mc-home-sort'); if(sel){sel.value='longest';sel.dispatchEvent(new Event('change',{bubbles:true}))} const sc=document.querySelector('.mc-home-scroll'); if(sc) sc.scrollTop=160; return {sort:sel?.value,scroll:sc?.scrollTop}})()`)
 await sleep(300)
 const before=await evaluate(`({mode:[...document.querySelectorAll('.mc-home [role=tab]')].find(e=>e.getAttribute('aria-selected')==='true')?.textContent||'', chips:[...document.querySelectorAll('.mc-home-chip')].map(e=>({text:e.textContent,active:e.getAttribute('data-active')})), sort:document.querySelector('.mc-home-sort')?.value, scroll:document.querySelector('.mc-home-scroll')?.scrollTop})`)
 before.filter=filter
 await clickText('.mc-topbar-nav button','记录'); await waitFor(async()=>evaluate(`!!document.querySelector('.mc-workspace')`),'records'); await sleep(300)
 const workspace=await evaluate(`!!document.querySelector('.mc-workspace')`)
 await clickText('.mc-topbar-nav button','首页'); await sleep(400)
 const after=await evaluate(`({home:!!document.querySelector('.mc-home'), mode:document.querySelector('.mc-home-seg [aria-selected=true]')?.textContent||'', filter:document.querySelector('.mc-home-chips [aria-selected=true]')?.textContent||'', sort:document.querySelector('.mc-home-sort')?.value, scroll:document.querySelector('.mc-home-scroll')?.scrollTop})`)
 const failures=[]
 if (!workspace) failures.push('records view did not open')
 if (!after.home) failures.push('home view did not come back')
 if (after.sort !== 'longest') failures.push('home sort was not retained')
 if (after.mode !== before.mode) failures.push(`home mode changed: ${before.mode} -> ${after.mode}`)
 if (after.filter !== before.filter) failures.push(`filter changed: ${before.filter} -> ${after.filter}`)
 if (logs.length) failures.push('browser errors: ' + logs.join(' | '))
 if (failures.length) { console.error('STATE FAIL: ' + failures.join('; ')); process.exitCode = 1 } else console.log('PASS: view state retention checks')
 console.log(JSON.stringify({ before, workspace, after, errors: logs, failures }, null, 2))
}catch(e){console.error('FAIL',e.message);process.exitCode=1}
finally{try{socket?.close()}catch{};try{chrome.kill('SIGTERM')}catch{};await sleep(200);try{chrome.kill('SIGKILL')}catch{};try{rmSync(profile,{recursive:true,force:true})}catch{}}
