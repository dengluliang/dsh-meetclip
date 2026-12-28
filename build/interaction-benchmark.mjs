// Interaction baseline benchmark for the isolated refactor workspace.
//
// It renders the real Panel (and real interaction components) from the journey
// preview, with in-page fetch mocks, in headless Chrome. This is deliberately
// separate from production e2e: the harness is deterministic and can be run
// before and after the interaction-layer migration on the same machine.
//
// Usage: node build/interaction-benchmark.mjs [--no-build]
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const port = Number(process.env.BENCH_PORT || 9391)
const CPU_THROTTLE = Number(process.env.BENCH_CPU_THROTTLE || 4)
const SAMPLES = Number(process.env.BENCH_SAMPLES || 12)
const LOAD_SAMPLES = Number(process.env.BENCH_LOAD_SAMPLES || 5)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

if (!process.argv.includes('--no-build')) {
  const result = spawnSync(process.execPath, [path.join(here, 'build-journey-preview.mjs')], {
    cwd: root, stdio: ['ignore', 'ignore', 'inherit']
  })
  if (result.status !== 0) throw new Error('journey preview build failed')
}

const profile = mkdtempSync(path.join(tmpdir(), 'meetclip-bench-'))
const chrome = spawn(chromePath, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--allow-file-access-from-files', '--no-first-run', '--disable-crash-reporter',
  '--disable-breakpad', '--force-device-scale-factor=1',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  `--user-data-dir=${profile}`, '--window-size=1440,1000',
  `--remote-debugging-port=${port}`, 'about:blank'
], { stdio: 'ignore' })

let socket
let seq = 1
const pending = new Map()
const pageErrors = []

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = seq++
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const response = await send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true, userGesture: true
  })
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text)
  }
  return response.result?.value
}

async function waitFor(fn, message, timeout = 12000, interval = 60) {
  const started = Date.now()
  let last
  while (Date.now() - started < timeout) {
    try {
      const value = await fn()
      if (value) return value
    } catch (failure) {
      last = failure
    }
    await sleep(interval)
  }
  throw new Error(`${message}${last ? ` (${last.message})` : ''}`)
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b)
  if (!sorted.length) return 0
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  return Number(sorted[Math.max(0, index)].toFixed(3))
}

function stats(samples) {
  const values = samples.map((value) => Number(value))
  return {
    samples: samples.length,
    median: percentile(values, 50),
    p95: percentile(values, 95),
    min: Number(Math.min(...values).toFixed(3)),
    max: Number(Math.max(...values).toFixed(3)),
    raw: values.map((value) => Number(value.toFixed(3)))
  }
}

const pageUrl = pathToFileURL(path.join(here, 'journey-preview.html')).href + '?scene=home'
const result = {
  generatedAt: new Date().toISOString(),
  environment: {
    chrome: (() => {
      const out = spawnSync(chromePath, ['--version'], { encoding: 'utf8' })
      return (out.stdout || '').trim()
    })(),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    viewport: '1440x1000',
    cpuThrottleRate: CPU_THROTTLE,
    samplesPerScenario: SAMPLES,
    loadSamples: LOAD_SAMPLES,
    harness: 'build/journey-preview.html?scene=home (real Panel, mocked fetch, generated from current client-src)'
  },
  scenarios: {}
}

try {
  await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`)
    if (!response.ok) return null
    const list = await response.json()
    return list.find((item) => item.type === 'page' && item.webSocketDebuggerUrl) || null
  }, 'Chrome DevTools endpoint', 15000)
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const target = list.find((item) => item.type === 'page' && item.webSocketDebuggerUrl)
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
      pageErrors.push(message.params.exceptionDetails?.exception?.description || message.params.exceptionDetails?.text || 'runtime exception')
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      pageErrors.push(message.params.args.map((item) => item.value ?? item.description ?? '').join(' '))
    }
  })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false
  })
  await send('Emulation.setCPUThrottlingRate', { rate: CPU_THROTTLE })

  const loadSamples = []
  for (let index = 0; index < LOAD_SAMPLES; index += 1) {
    const started = Date.now()
    await send('Page.navigate', { url: pageUrl })
    await waitFor(async () => evaluate(`!!document.querySelector('.mc-home-card') && !!document.querySelector('.mc-root')`), `home ready (load ${index + 1})`)
    loadSamples.push(Date.now() - started)
    await sleep(260)
  }
  result.scenarios.initialHomeReadyMs = stats(loadSamples.slice(1))

  // Warm the page once and run each scenario in-page. The page stays mounted
  // across all samples, so V8, the module loader and fetch mocks are warm.
  await waitFor(async () => evaluate(`!!document.querySelector('[data-testid="topbar-search"]')`), 'search trigger ready')
  const idleSamples = []
  const search = await evaluate(`(async () => {
    const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const until = async (fn) => { while (!fn()) await new Promise((resolve) => setTimeout(resolve, 4)); };
    const samples = [];
    for (let i = 0; i < ${SAMPLES}; i += 1) {
      const t0 = performance.now();
      document.querySelector('[data-testid="topbar-search"]').click();
      await until(() => document.querySelector('.mc-ui-dialog[data-state="open"]'));
      await raf(); await raf();
      const open = performance.now() - t0;
      const t1 = performance.now();
      (document.activeElement || document).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await until(() => !document.querySelector('.mc-ui-dialog[data-state="open"]'));
      await raf();
      const close = performance.now() - t1;
      samples.push({ open, close });
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    return samples;
  })()`)
  result.scenarios.searchOpenCloseMs = {
    open: stats(search.slice(1).map((row) => row.open)),
    close: stats(search.slice(1).map((row) => row.close))
  }

  const help = await evaluate(`(async () => {
    const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const until = async (fn) => { while (!fn()) await new Promise((resolve) => setTimeout(resolve, 4)); };
    const samples = [];
    for (let i = 0; i < ${SAMPLES}; i += 1) {
      const t0 = performance.now();
      document.querySelector('button[aria-label="使用指南"]').click();
      await until(() => document.querySelector('.mc-ui-dialog[data-state="open"]'));
      await raf(); await raf();
      const open = performance.now() - t0;
      const t1 = performance.now();
      (document.activeElement || document).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await until(() => !document.querySelector('.mc-ui-dialog[data-state="open"]'));
      await raf();
      const close = performance.now() - t1;
      samples.push({ open, close });
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    return samples;
  })()`)
  result.scenarios.helpDialogOpenCloseMs = {
    open: stats(help.slice(1).map((row) => row.open)),
    close: stats(help.slice(1).map((row) => row.close))
  }

  const nav = await evaluate(`(async () => {
    const raf = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const until = async (fn) => { while (!fn()) await new Promise((resolve) => setTimeout(resolve, 4)); };
    const button = (label) => Array.from(document.querySelectorAll('.mc-topbar-nav button')).find((el) => el.textContent.trim() === label);
    const samples = [];
    for (let i = 0; i < ${SAMPLES}; i += 1) {
      const t0 = performance.now();
      button('记录').click();
      await until(() => { const el = document.querySelector('.mc-workspace'); return el && !el.closest('[hidden]'); });
      await raf(); await raf();
      const toLibrary = performance.now() - t0;
      const t1 = performance.now();
      button('首页').click();
      await until(() => { const el = document.querySelector('.mc-home'); return el && !el.closest('[hidden]'); });
      await raf(); await raf();
      const toHome = performance.now() - t1;
      samples.push({ toLibrary, toHome });
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    return samples;
  })()`)
  result.scenarios.topbarViewSwitchMs = {
    toLibrary: stats(nav.slice(1).map((row) => row.toLibrary)),
    toHome: stats(nav.slice(1).map((row) => row.toHome))
  }
  void idleSamples

  result.pageErrors = pageErrors
  const evidenceDir = path.join(root, 'evidence')
  mkdirSync(evidenceDir, { recursive: true })
  // BENCH_OUT lets follow-up phases keep their own result without
  // overwriting the Phase 0 baseline evidence used for comparison.
  const outputName = process.env.BENCH_OUT || 'baseline-performance.json'
  writeFileSync(path.join(evidenceDir, outputName), JSON.stringify(result, null, 2) + '\n')
  console.log(JSON.stringify(result.scenarios, null, 2))
  if (pageErrors.length) console.log('Page errors:', pageErrors)
  console.log(`${outputName} written`)
} finally {
  try { socket?.close() } catch {}
  try { chrome.kill('SIGTERM') } catch {}
  await sleep(250)
  try { chrome.kill('SIGKILL') } catch {}
  try { rmSync(profile, { recursive: true, force: true }) } catch {}
}
