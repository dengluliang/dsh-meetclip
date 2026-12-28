import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const profile=mkdtempSync(path.join(tmpdir(),'mc-residual-'))
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files','--no-first-run','--force-device-scale-factor=1','--disable-background-timer-throttling','--disable-renderer-backgrounding',`--user-data-dir=${profile}`,'--window-size=1440,1000','--remote-debugging-port=9398','about:blank'],{stdio:'ignore'})
let socket,seq=1;const pending=new Map();const errors=[]
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=seq++;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))})
const evaluate=async(expression)=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value}
async function waitFor(fn,label,timeout=8000){const start=Date.now();while(Date.now()-start<timeout){try{if(await fn())return true}catch{}await sleep(40)}throw new Error('timeout '+label)}
const count=(sel)=>evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`)
async function pointOf(sel){return evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(sel)}); if(!el) throw new Error('missing '+${JSON.stringify(sel)}); const r=el.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}})()`)}
async function click(sel){const p=await pointOf(sel);await send('Input.dispatchMouseEvent',{type:'mouseMoved',...p});await send('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'left',buttons:1,clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button:'left',buttons:0,clickCount:1})}
async function press(key,{modifiers=0,code=null,vk=null}={}){const codes={Escape:['Escape',27],Enter:['Enter',13],ArrowDown:['ArrowDown',40],Space:['Space',32],F10:['F10',121]};const [c,k]=[code||codes[key]?.[0]||key,vk||codes[key]?.[1]||0];await send('Input.dispatchKeyEvent',{type:'keyDown',key,code:c,windowsVirtualKeyCode:k,nativeVirtualKeyCode:k,modifiers});await send('Input.dispatchKeyEvent',{type:'keyUp',key,code:c,windowsVirtualKeyCode:k,nativeVirtualKeyCode:k,modifiers})}
async function navigate(file,scene,ready){const url=pathToFileURL(path.join(here,file)).href+(scene?`?scene=${scene}`:'');await send('Page.navigate',{url});await waitFor(async()=>evaluate(`!document.getElementById('ERR') && !!document.querySelector(${JSON.stringify(ready)})`),`${file} ${scene||''}`);await sleep(150)}
const results={}
try{
 await waitFor(async()=>{try{return (await fetch('http://127.0.0.1:9398/json/list')).ok}catch{return false}},'devtools',15000)
 const target=(await (await fetch('http://127.0.0.1:9398/json/list')).json()).find(x=>x.type==='page'&&x.webSocketDebuggerUrl)
 socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise((res,rej)=>{socket.addEventListener('open',res,{once:true});socket.addEventListener('error',rej,{once:true})})
 socket.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result)}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails?.exception?.description||m.params.exceptionDetails?.text)})
 await send('Page.enable');await send('Runtime.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false})

 // Popover exit
 await navigate('interaction-layer-preview.html',null,'#open-popover')
 await click('#open-popover'); await waitFor(async()=>evaluate(`document.querySelectorAll('.mc-ui-popover').length===1`),'popover open')
 await click('#popover-close')
 const pop=[];let prev=0
 for(const t of [0,60,140,240]){if(t>prev)await sleep(t-prev);prev=t;pop.push({t,count:await count('.mc-ui-popover')})}
 results.popoverExit=pop

 // Tooltip opens on hover and leaves
 await evaluate(`(()=>{const r=document.querySelector('#tooltip-trigger').getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}})()`).then(p=>send('Input.dispatchMouseEvent',{type:'mouseMoved',...p}))
 await waitFor(async()=>evaluate(`document.querySelectorAll('.mc-ui-tooltip').length===1`),'tooltip open',3000)
 results.tooltipStyled=await evaluate(`(()=>{const e=document.querySelector('.mc-ui-tooltip'); const cs=getComputedStyle(e); return {background:cs.backgroundColor, padding:cs.padding, animation:cs.animationName, rule:[...document.styleSheets].some(s=>[...s.cssRules].some(r=>r.cssText.includes('.mc-ui-tooltip[data-state="closed"]')))}})()`)
 await press('Escape'); await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:4,y:980}); await sleep(200)

 // ContextMenu key opens at the focused element, Esc closes
 await evaluate(`(()=>{const el=document.querySelector('#ctx-area'); el.focus(); const r=el.getBoundingClientRect(); window.__ctxCenter={x:r.left+r.width/2,y:r.top+r.height/2}; return true})()`)
 await press('F10',{modifiers:8})
 await waitFor(async()=>evaluate(`document.querySelectorAll('[role="menu"]').length===1`),'keyboard context menu')
 results.keyboardContextMenu=await evaluate(`(()=>{const m=document.querySelector('[role="menu"]').getBoundingClientRect(); const c=window.__ctxCenter; return {left:m.left,top:m.top,center:c,openedNearCenter: Math.abs(m.left-c.x)<180 && Math.abs(m.top-c.y)<220}})()`)
 await press('Escape'); await waitFor(async()=>evaluate(`document.querySelectorAll('[role="menu"]').length===0`),'ctx close')

 // Sortable pointer drag cancelled by Escape
 const orderBefore=await evaluate(`Array.from(document.querySelectorAll('[data-mc-ui-sortable-row]')).map(el=>el.getAttribute('data-id')).join(',')`)
 const handle=await pointOf('.mc-ui-drag-handle')
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',...handle})
 await send('Input.dispatchMouseEvent',{type:'mousePressed',...handle,button:'left',buttons:1,clickCount:1})
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:handle.x+4,y:handle.y+30,button:'left',buttons:1})
 await sleep(80)
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:handle.x+4,y:handle.y+60,button:'left',buttons:1})
 await sleep(120)
 const dragging=await evaluate(`document.querySelectorAll('[data-mc-ui-sortable-row][data-dragging="true"]').length`)
 await press('Escape'); await sleep(400)
 await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:handle.x+4,y:handle.y+60,button:'left',buttons:0,clickCount:1})
 const orderAfter=await evaluate(`Array.from(document.querySelectorAll('[data-mc-ui-sortable-row]')).map(el=>el.getAttribute('data-id')).join(',')`)
 results.pointerDragEscape={dragging,orderBefore,orderAfter,cancelled:orderBefore===orderAfter}

 // Journey: sort control changes order
 await navigate('journey-preview.html','home','.mc-home-plus')
 await evaluate(`(()=>{const el=[...document.querySelectorAll('.mc-home-seg [role=tab]')].find(e=>e.textContent.includes('信息流')); el.click(); return true})()`)
 await waitFor(async()=>evaluate(`document.querySelectorAll('.mc-home.is-feed').length===1`),'feed'); await sleep(500)
 const recent=await evaluate(`Array.from(document.querySelectorAll('.mc-home-cell')).map(el=>el.getAttribute('data-flip-id')).join('|')`)
 await evaluate(`(()=>{const sel=document.querySelector('.mc-home-sort'); const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; set.call(sel,'longest'); sel.dispatchEvent(new Event('change',{bubbles:true})); return true})()`)
 await sleep(400)
 const longest=await evaluate(`Array.from(document.querySelectorAll('.mc-home-cell')).map(el=>el.getAttribute('data-flip-id')).join('|')`)
 results.sortControl={changed:recent!==longest,recent:recent.slice(0,120),longest:longest.slice(0,120)}

 // Journey: NoteEditor unsaved confirm and exit
 await navigate('journey-preview.html','home','.mc-home-plus'); await sleep(200)
 await evaluate(`(()=>{const stage=document.querySelector('.mc-scatter'); const r=stage.getBoundingClientRect(); stage.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:r.left+30,clientY:r.top+220})); return true})()`)
 await waitFor(async()=>evaluate(`document.querySelectorAll('.mc-note-editor').length===1`),'note editor')
 results.noteFocusTry=await evaluate(`(()=>{const el=document.querySelector('.mc-note-editor-input'); el.focus(); return {active:document.activeElement?.className||document.activeElement?.tagName, disabled:el.disabled, rect:el.getBoundingClientRect().toJSON()}})()`)
 await sleep(120)
 await evaluate(`(()=>{const el=document.querySelector('.mc-note-editor-input'); const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set; set.call(el,'未保存的测试内容'); el.dispatchEvent(new Event('input',{bubbles:true})); return true})()`)
 await sleep(200)
 results.noteEditorTyped=await evaluate(`document.querySelector('.mc-note-editor-input')?.value`)
 results.noteEditorFocus=await evaluate(`document.activeElement?.className || document.activeElement?.tagName`)
 await press('Escape')
 await waitFor(async()=>evaluate(`document.querySelectorAll('.mc-ui-dialog--confirm').length===1`),'discard confirm')
 results.noteEditorConfirm={editorStillOpen:(await count('.mc-note-editor'))===1,dialogText:await evaluate(`document.querySelector('.mc-ui-dialog--confirm')?.innerText?.slice(0,80)`)}
 await evaluate(`(()=>{const b=[...document.querySelectorAll('.mc-ui-dialog--confirm button')].find(e=>e.textContent.includes('继续编辑')); b.click(); return true})()`)
 await waitFor(async()=>evaluate(`document.querySelectorAll('.mc-ui-dialog--confirm').length===0`),'confirm closed')
 const editorAfterKeep=await count('.mc-note-editor')
 await press('Escape')
 await waitFor(async()=>evaluate(`document.querySelectorAll('.mc-ui-dialog--confirm').length===1`),'discard confirm 2')
 await evaluate(`(()=>{const b=[...document.querySelectorAll('.mc-ui-dialog--confirm button')].find(e=>e.textContent.includes('放弃修改')); b.click(); return true})()`)
 const editorExit=[];prev=0
 for(const t of [0,80,200]){if(t>prev)await sleep(t-prev);prev=t;editorExit.push({t,count:await count('.mc-note-editor')})}
 results.noteEditorExit={editorAfterKeep,editorExit}

 const failures=[]
 if (results.popoverExit[results.popoverExit.length - 1].count !== 0) failures.push('popover exit did not unmount')
 if (!results.keyboardContextMenu.openedNearCenter) failures.push('keyboard context menu not near the focused element')
 if (!results.pointerDragEscape.cancelled) failures.push('pointer drag was not cancelled by Escape')
 if (!results.sortControl.changed) failures.push('sort control did not change order')
 if (!results.noteEditorConfirm.editorStillOpen) failures.push('note editor closed before confirmation')
 if (results.noteEditorExit.editorAfterKeep !== 1) failures.push('note editor was lost after 继续编辑')
 if (results.noteEditorExit.editorExit[results.noteEditorExit.editorExit.length - 1].count !== 0) failures.push('note editor did not unmount after 放弃修改')
 if (!results.tooltipStyled.rule) failures.push('tooltip closed-state animation rule missing')
 if (errors.length) failures.push('browser runtime errors: ' + errors.join(' | '))
 if (failures.length) {
   console.error('RESIDUAL FAIL:', failures.join('; '))
   process.exitCode = 1
 } else {
   console.log('PASS: residual interaction checks')
 }
 console.log(JSON.stringify({results,errors,failures},null,2))
}catch(e){console.error('AUDIT FAIL',e.message); console.error('PARTIAL', JSON.stringify(results)); process.exitCode=1}
finally{try{socket?.close()}catch{};try{chrome.kill('SIGTERM')}catch{};await sleep(200);try{chrome.kill('SIGKILL')}catch{};try{rmSync(profile,{recursive:true,force:true})}catch{}}
