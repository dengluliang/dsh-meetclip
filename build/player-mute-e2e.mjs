// 播放条喇叭按钮的端到端验证：真 Chrome + 真媒体文件。
// 覆盖：点喇叭静音/有声切换、静音时滑杆归零、滑杆归零算静音、再点恢复上一次音量。
// 用法：node build/player-mute-e2e.mjs [--shot]
import { build } from 'esbuild'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const chromePath = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const ffmpeg = process.env.FFMPEG_BIN || '/opt/homebrew/bin/ffmpeg'
const shots = process.argv.includes('--shot')
const SID = 'mute-e2e'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function run(bin, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    child.stderr.on('data', (chunk) => { err += chunk })
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${bin} exit ${code}\n${err}`))))
  })
}

// 最小真实的详情页：一条点播记录 + 一个带音轨的 MP4，不依赖直播/后端。
const PAGE_SOURCE = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { SessionDetail } from './client-src/components/SessionDetail.jsx'
import { translator } from './client-src/lib/i18n.js'
import { installStyles } from './client-src/lib/styles.js'
import css from './client-src/styles.css'

installStyles(css)

const SID = ${JSON.stringify(SID)}
const base = {
  id: SID, title: '播放器喇叭验证', kind: 'meeting', status: 'done',
  created_at: Math.floor(Date.now() / 1000) - 600, started_at: Math.floor(Date.now() / 1000) - 600,
  duration: 6, has_video: true, recording: false, processing: false, queued: false,
  media_path: 'media.mp4', live_preview_path: null, source_url: '',
  live: null, transcripts: [
    { id: 1, session_id: SID, start: 0, end: 3, speaker: null, text: '第一段转写内容。' },
    { id: 2, session_id: SID, start: 3, end: 6, speaker: null, text: '第二段转写内容。' }
  ],
  marks: [], screenshots: [], speakers: {}, notes_version: 0,
  minutes: { state: 'idle', version: 0 }, minutes_scenario: 'meeting', minutes_notes_version: 0,
  aligned: true, asr_status: 'done', stream_quality: ''
}
const json = (data) => ({ ok: true, status: 200, text: async () => JSON.stringify(data) })
window.fetch = async (input) => {
  const target = String(input && input.url ? input.url : input)
  if (target.includes('/api/sessions/' + SID)) return json(base)
  if (target.includes('/app/status')) {
    return json({ backend: { state: 'running', phase: 'ready' }, env: { ready: true }, locations: {} })
  }
  return json({})
}
window.EventSource = class { constructor() { this.closed = false } close() { this.closed = true } }

const t = translator('zh-CN')
createRoot(document.getElementById('root')).render(
  React.createElement('div', { className: 'mc-root', style: { height: '100vh' } },
    React.createElement('div', { className: 'mc-workspace' },
      React.createElement('section', { className: 'mc-content' },
        React.createElement(SessionDetail, {
          sessionId: SID,
          summary: { id: SID, title: base.title, duration: base.duration, status: 'done', kind: 'meeting' },
          t, backendStopped: false, onBackendRefresh: () => {}, focus: null,
          onChanged: () => {}, onDeleted: () => {}, onCreated: () => {}
        })
      )
    )
  )
)
`

const THEME = `
  :root { --dsw-alias-bg-base: #f7f6f3; --dsw-alias-bg-layer-1: #fff; --dsw-alias-bg-layer-2: #fff;
    --dsw-alias-label-primary: #1d1d1f; --dsw-alias-label-secondary: #6b6b70; --dsw-alias-label-tertiary: #929298;
    --dsw-alias-label-caption: #b0b0b5; --dsw-alias-label-primary-inverted: #fff;
    --dsw-alias-border-l1: rgba(0,0,0,.07); --dsw-alias-border-l2: rgba(0,0,0,.1); --dsw-alias-border-l4: rgba(0,0,0,.16);
    --dsw-alias-brand-primary: #1d1d1f; --dsw-alias-button-primary-fill: #1d1d1f; --dsw-alias-button-primary-hover: #333;
    --dsw-alias-interactive-bg-hover: rgba(0,0,0,.045); --dsw-alias-interactive-bg-active: rgba(0,0,0,.075);
    --dsw-alias-state-success-primary: #2f9d62; --dsw-alias-state-warn-primary: #c58a20;
    --dsw-alias-state-error-primary: #d24b45; --dsw-alias-state-idle-primary: #b5b5ba;
    --dsw-elevation-soft: 0 10px 30px -18px rgba(0,0,0,.28);
    --mc-panel-bg: #fff; --mc-line: rgba(0,0,0,.08); }
  html, body { margin: 0; height: 100%; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; }
  #root { height: 100vh; }
`

const STATE = `(() => {
  const video = document.querySelector('.mc-media video')
  const button = document.querySelector('.mc-player-mute')
  const slider = document.querySelector('.mc-player-volume input')
  const box = button?.getBoundingClientRect()
  return {
    present: Boolean(video),
    volume: video ? +video.volume.toFixed(2) : null,
    muted: video ? video.muted : null,
    paused: video ? video.paused : null,
    slider: slider ? Number(slider.value) : null,
    pressed: button?.getAttribute('aria-pressed') || null,
    label: button?.getAttribute('aria-label') || null,
    glyphMuted: Boolean(document.querySelector('.mc-player-mute path[d="m12 7.2 3.8 3.8M15.8 7.2 12 11"]')),
    box: box ? { x: box.left + box.width / 2, y: box.top + box.height / 2, w: Math.round(box.width), h: Math.round(box.height) } : null
  }
})()`

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.seq = 0
    this.pending = new Map()
    this.events = []
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data)
      if (!message.id) {
        if (message.method === 'Runtime.consoleAPICalled' || message.method === 'Runtime.exceptionThrown') {
          this.events.push(JSON.stringify(message.params).slice(0, 400))
        }
        return
      }
      const entry = this.pending.get(message.id)
      if (!entry) return
      this.pending.delete(message.id)
      if (message.error) entry.reject(new Error(JSON.stringify(message.error)))
      else entry.resolve(message.result)
    }
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.seq
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async eval(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'evaluate failed')
    return result.result?.value
  }
  async click(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
  }
}

async function openPage(origin) {
  const userDataDir = fs.mkdtempSync('/tmp/meetclip-mute-e2e-chrome-')
  const port = 9500 + Math.floor(Math.random() * 400)
  const chrome = spawn(chromePath, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--mute-audio',
    '--no-first-run', '--no-default-browser-check', '--window-size=1180,900',
    `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, origin
  ], { stdio: 'ignore' })
  let target = null
  for (let i = 0; i < 100 && !target; i++) {
    await sleep(200)
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((res) => res.json())
      target = list.find((item) => item.type === 'page' && item.webSocketDebuggerUrl)
    } catch {}
  }
  if (!target) {
    try { chrome.kill('SIGKILL') } catch {}
    throw new Error('没有拿到 Chrome 调试页')
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  const cdp = new Cdp(ws)
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  return {
    cdp,
    async close() {
      try { ws.close() } catch {}
      try { chrome.kill('SIGKILL') } catch {}
      fs.rmSync(userDataDir, { recursive: true, force: true })
    }
  }
}

const work = fs.mkdtempSync('/tmp/meetclip-mute-e2e-')
const mediaFile = path.join(work, 'media.mp4')
console.log('· 生成测试片源')
await run(ffmpeg, [
  '-hide_banner', '-loglevel', 'error', '-y',
  '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25',
  '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
  '-t', '6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', mediaFile
])

const bundled = await build({
  stdin: { contents: PAGE_SOURCE, resolveDir: root, sourcefile: 'mute-e2e-page.jsx', loader: 'jsx' },
  absWorkingDir: root,
  nodePaths: [path.join(here, 'node_modules')],
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  loader: { '.css': 'text' },
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  inject: [path.join(root, 'client-src', 'react-shim.js')],
  define: { 'process.env.NODE_ENV': '"production"' },
  minify: false,
  logLevel: 'error'
})
const pageJs = bundled.outputFiles[0].text

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    res.end(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>MeetClip 喇叭 E2E</title>
<style>${THEME}</style></head><body><div id="root"></div><script>${pageJs}</script></body></html>`)
    return
  }
  if (url.pathname === `/meetclip/api/files/${SID}/media.mp4`) {
    const stat = fs.statSync(mediaFile)
    const headers = { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'cache-control': 'no-store' }
    const range = req.headers.range
    if (range) {
      const match = /bytes=(\d*)-(\d*)/.exec(range)
      const start = match && match[1] ? Number(match[1]) : 0
      const end = match && match[2] ? Number(match[2]) : stat.size - 1
      res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${stat.size}`, 'content-length': end - start + 1 })
      fs.createReadStream(mediaFile, { start, end }).pipe(res)
      return
    }
    res.writeHead(200, { ...headers, 'content-length': stat.size })
    fs.createReadStream(mediaFile).pipe(res)
    return
  }
  res.writeHead(404, { 'content-type': 'text/plain' })
  res.end('not found')
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${server.address().port}`
console.log('· 页面地址', origin)

const results = []
function check(name, ok, detail) {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'} · ${name}${detail ? ` · ${JSON.stringify(detail)}` : ''}`)
}

async function waitFor(cdp, expression, timeoutMs, label) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (await cdp.eval(expression)) return true
    await sleep(150)
  }
  throw new Error(`等待超时：${label}；${JSON.stringify(await cdp.eval(STATE))}`)
}

async function screenshot(cdp, file) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(file, Buffer.from(data, 'base64'))
  console.log('  shot', file)
}

const page = await openPage(origin)
try {
  await waitFor(page.cdp, `!!document.querySelector('.mc-media video')`, 15000, '播放器挂载')
  await sleep(300)

  const idle = await page.cdp.eval(STATE)
  check('默认有声：按钮未按下、滑杆 100%',
    idle.muted === false && idle.volume === 1 && idle.slider === 1 && idle.pressed === 'false' && idle.label === '静音', idle)
  check('喇叭是独立的 24×24 按钮', idle.box?.w === 24 && idle.box?.h === 24, idle.box)

  await page.cdp.click(idle.box.x, idle.box.y)
  await waitFor(page.cdp, `(() => { const v = document.querySelector('.mc-media video'); return v && v.muted && document.querySelector('.mc-player-mute')?.getAttribute('aria-pressed') === 'true' })()`, 3000, '点喇叭后静音')
  const muted = await page.cdp.eval(STATE)
  check('点喇叭静音：元素 muted=true，滑杆归零、图标变斜杠',
    muted.muted === true && muted.volume === 1 && muted.slider === 0 && muted.glyphMuted && muted.pressed === 'true', muted)
  if (shots) await screenshot(page.cdp, path.join(here, 'player-mute-on.png'))

  await page.cdp.click(muted.box.x, muted.box.y)
  await waitFor(page.cdp, `(() => { const v = document.querySelector('.mc-media video'); return v && !v.muted && Number(document.querySelector('.mc-player-volume input')?.value) > 0.5 })()`, 3000, '再点喇叭恢复声音')
  const resumed = await page.cdp.eval(STATE)
  check('再点喇叭恢复声音，原音量（1.0）还在',
    resumed.muted === false && resumed.volume === 1 && resumed.slider === 1 && !resumed.glyphMuted, resumed)

  const play = await page.cdp.eval(`(() => { const b = document.querySelector('.mc-player-play'); if (!b) return null; const box = b.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 } })()`)
  await page.cdp.click(play.x, play.y)
  await waitFor(page.cdp, `(() => { const v = document.querySelector('.mc-media video'); return v && !v.paused && v.currentTime > 0.2 })()`, 8000, '开始播放')

  await page.cdp.click(resumed.box.x, resumed.box.y)
  await waitFor(page.cdp, `(() => { const v = document.querySelector('.mc-media video'); return v && v.muted && document.querySelector('.mc-player-mute')?.getAttribute('aria-pressed') === 'true' })()`, 3000, '播放中点喇叭静音')
  const playingMuted = await page.cdp.eval(STATE)
  check('播放中静音不会暂停播放', playingMuted.muted === true && playingMuted.paused === false, playingMuted)

  await page.cdp.click(playingMuted.box.x, playingMuted.box.y)
  await waitFor(page.cdp, `(() => { const v = document.querySelector('.mc-media video'); return v && !v.muted && Number(document.querySelector('.mc-player-volume input')?.value) > 0.5 })()`, 3000, '播放中恢复声音')
  const playingResumed = await page.cdp.eval(STATE)
  check('播放中再点喇叭恢复声音且继续播放', playingResumed.muted === false && playingResumed.paused === false && playingResumed.slider > 0.5, playingResumed)

  const slider = await page.cdp.eval(`(() => { const el = document.querySelector('.mc-player-volume input'); const box = el.getBoundingClientRect(); return { x: box.left + 1, y: box.top + box.height / 2 } })()`)
  await page.cdp.click(slider.x, slider.y)
  await waitFor(page.cdp, `(() => { const v = document.querySelector('.mc-media video'); return v && v.volume === 0 && document.querySelector('.mc-player-mute')?.getAttribute('aria-pressed') === 'true' })()`, 3000, '滑杆归零')
  const zero = await page.cdp.eval(STATE)
  check('滑杆拖到 0 算静音：图标斜杠、按钮按下、播放不中断',
    zero.volume === 0 && zero.slider === 0 && zero.glyphMuted && zero.pressed === 'true' && zero.paused === false, zero)

  await page.cdp.click(zero.box.x, zero.box.y)
  await waitFor(page.cdp, `(() => { const v = document.querySelector('.mc-media video'); return v && v.volume > 0.5 && Number(document.querySelector('.mc-player-volume input')?.value) > 0.5 })()`, 3000, '音量归零后点喇叭')
  const restored = await page.cdp.eval(STATE)
  check('音量归零后点喇叭恢复上一次音量（1.0）',
    restored.volume === 1 && restored.muted === false && restored.slider === 1 && restored.pressed === 'false', restored)
  if (shots) await screenshot(page.cdp, path.join(here, 'player-mute-restored.png'))
} finally {
  await page.close()
  server.close()
  fs.rmSync(work, { recursive: true, force: true })
}

const passed = results.filter(Boolean).length
console.log(`\n${passed}/${results.length} passed`)
if (passed !== results.length) process.exitCode = 1
