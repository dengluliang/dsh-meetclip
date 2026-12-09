// 真实端到端用的最小「DSH 宿主」：静态文件 + /meetclip/* 转发到本机 8321。
// 只做两件宿主真会做的事：把 /meetclip 前缀转发给插件后端、附上本地 API 凭证。
// 每个请求都记账，供 e2e-run.mjs 断言「点批量导入到底打了几次预读」。
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const PORT = Number(process.env.E2E_PORT || 8899)
const BACKEND = process.env.E2E_BACKEND || 'http://127.0.0.1:8321'
const TOKEN = fs.readFileSync('/Users/dengluliang/Documents/直播摘录/data/.api-token', 'utf8').trim()

const requests = []
const DATA_DIR = '/Users/dengluliang/Documents/直播摘录/data'
const STATE_DIR = '/Users/dengluliang/.dsh/meetclip'
const backendPid = (() => {
  try {
    return Number(JSON.parse(fs.readFileSync('/Users/dengluliang/.dsh/meetclip/backend.pid', 'utf8')).pid) || 0
  } catch {
    return 0
  }
})()
const STATIC = {
  '/': [path.join(here, 'real-e2e.html'), 'text/html; charset=utf-8'],
  '/client.js': [path.join(root, 'client.js'), 'text/javascript; charset=utf-8'],
  '/client.settings.js': [path.join(root, 'client.settings.js'), 'text/javascript; charset=utf-8'],
  '/client-hls.js': [path.join(root, 'client-hls.js'), 'text/javascript; charset=utf-8'],
  '/client-qrcode.js': [path.join(root, 'client-qrcode.js'), 'text/javascript; charset=utf-8'],
  '/real-e2e.js': [path.join(here, 'real-e2e.js'), 'text/javascript; charset=utf-8']
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`)

  if (url.pathname === '/__log') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(requests))
    return
  }
  if (url.pathname === '/__clear') {
    requests.length = 0
    res.writeHead(204).end()
    return
  }
  if (STATIC[url.pathname]) {
    const [file, type] = STATIC[url.pathname]
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' })
    res.end(fs.readFileSync(file))
    return
  }
  if (url.pathname.startsWith('/meetclip/')) {
    const target = url.pathname.slice('/meetclip'.length) + (url.search || '')
    requests.push({ method: req.method, path: target, at: Date.now() })

    // /app/status 由 DSH 插件 Host 提供（Node 侧），Python 后端没有这个路由。
    // 这里按 runtime.status() 的真实结构合成，其余一切照旧转发。
    if (target === '/app/status') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify({
        ok: true,
        version: '0.9.28',
        backend: {
          state: 'running', phase: 'ready', mode: 'managed', port: 8321, pid: backendPid,
          lastError: '', tokenPresent: true, version: 3, restarts: 0
        },
        cards: { ready: true },
        env: { ready: true, exists: true, mlx: true, version: '3.12', venvDir: '', venvPython: '', python: '', job: null },
        locations: {
          dataDir: DATA_DIR, stateDir: STATE_DIR, port: 8321,
          venvReady: true, dataDirWritable: true
        },
        library: { id: 'default', name: '未命名空间', dataDir: DATA_DIR, virtual: false },
        libraries: [{ id: 'default', name: '未命名空间', dataDir: DATA_DIR, virtual: false, active: true }],
        sharedDir: null,
        prefs: {},
        config: { backendMode: 'auto', autoStart: false, tools: true },
        ai: { baseUrl: '' }
      }))
      return
    }

    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length ? Buffer.concat(chunks) : undefined
    try {
      const upstream = await fetch(`${BACKEND}${target}`, {
        method: req.method,
        headers: {
          accept: req.headers.accept || '*/*',
          'x-meetclip-token': TOKEN,
          ...(req.headers['content-type'] ? { 'content-type': req.headers['content-type'] } : {})
        },
        body
      })
      res.writeHead(upstream.status, {
        'content-type': upstream.headers.get('content-type') || 'application/json',
        'cache-control': 'no-store'
      })
      res.end(Buffer.from(await upstream.arrayBuffer()))
    } catch (failure) {
      res.writeHead(502, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ detail: `proxy failed: ${failure?.message || failure}` }))
    }
    return
  }
  res.writeHead(404).end('not found')
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`e2e host listening on http://127.0.0.1:${PORT} → ${BACKEND}`)
})
