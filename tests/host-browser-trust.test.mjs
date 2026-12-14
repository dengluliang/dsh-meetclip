import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { requireBrowser } from '../src/host/http.js'
import { makeBackendProxy, registerAppRoutes } from '../src/host/routes.js'

const PEER = {
  id: 'peer-test',
  signal: { aborted: false },
  dispose: async () => {}
}

const BROWSER_REQUEST = {
  headers: { origin: 'http://127.0.0.1:65108' },
  method: 'GET',
  url: '/meetclip/app/status'
}

function response() {
  return {
    headersSent: false,
    status: 0,
    headers: null,
    body: '',
    writeHead(status, headers) {
      this.status = status
      this.headers = headers
      this.headersSent = true
    },
    end(body) {
      this.body = body ? Buffer.from(body).toString('utf8') : ''
    }
  }
}

function request({ method = 'GET', url = '/', headers = {} } = {}) {
  const stream = new Readable({ read() { this.push(null) } })
  stream.method = method
  stream.url = url
  stream.headers = headers
  return stream
}

function context(connection) {
  const routes = new Map()
  const ctx = {
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => {}
      }
    },
    get(name) {
      return name === 'connection' ? connection : undefined
    },
    effect(callback) {
      return callback()
    }
  }
  return { ctx, routes }
}

test('旧 Host：仍按 connection.requestRejection 的返回值拒绝或放行', () => {
  const legacy = (value) => ({ get: () => ({ requestRejection: () => value }) })
  assert.equal(requireBrowser(legacy(null), BROWSER_REQUEST), null)
  assert.equal(requireBrowser(legacy(401), BROWSER_REQUEST), 401)
  assert.equal(requireBrowser(legacy(403), BROWSER_REQUEST), 403)

  const throwing = { get: () => ({ requestRejection() { throw new Error('boom') } }) }
  assert.equal(requireBrowser(throwing, BROWSER_REQUEST), 403)
})

test('新 Host：已准入 Peer 直接放行，不再调用 requestRejection/admit', () => {
  let admitCalls = 0
  const modern = {
    get: () => ({
      admit() {
        admitCalls += 1
        return { peer: PEER }
      }
    })
  }
  assert.equal(requireBrowser(modern, BROWSER_REQUEST, PEER), null)
  assert.equal(admitCalls, 0)

  // WebServer 是默认 required 的裁判：没有 requestRejection 的 Host 不能因为
  // 守卫自身缺 API 就回 403（0.9.29 面板「请求来源不被信任」的回归点）。
  assert.equal(requireBrowser(modern, BROWSER_REQUEST), null)
})

test('没有 connection 时按旧语义 503，但有已准入 Peer 时以 Peer 为准', () => {
  const empty = { get: () => undefined }
  assert.equal(requireBrowser(empty, BROWSER_REQUEST), 503)
  assert.equal(requireBrowser(empty, BROWSER_REQUEST, PEER), null)
})

test('makeBackendProxy：新 Host 带 Peer 时转发一次', async () => {
  const forwarded = []
  const runtime = {
    backend: {
      async forward(req, res) {
        forwarded.push(req.url)
        res.writeHead(204, {})
        res.end()
      }
    }
  }
  const ctx = { get: () => ({ admit: () => ({ peer: PEER }) }) }
  const res = response()
  await makeBackendProxy(ctx, runtime)(request({ url: '/meetclip/api/sessions' }), res, PEER)
  assert.equal(res.status, 204)
  assert.deepEqual(forwarded, ['/meetclip/api/sessions'])
})

test('makeBackendProxy：旧 Host 拒绝时不转发并回原文案', async () => {
  const forwarded = []
  const runtime = {
    backend: {
      async forward() {
        forwarded.push('forward')
      }
    }
  }
  const res = response()
  const ctx = { get: () => ({ requestRejection: () => 403 }) }
  await makeBackendProxy(ctx, runtime)(request({ url: '/meetclip/api/sessions' }), res)
  assert.equal(res.status, 403)
  assert.equal(JSON.parse(res.body).detail, '请求来源不被信任')
  assert.deepEqual(forwarded, [])
})

test('makeBackendProxy：没有 connection 且没有 Peer 时 503', async () => {
  const runtime = { backend: { forward: async () => assert.fail('不应转发') } }
  const res = response()
  await makeBackendProxy({ get: () => undefined }, runtime)(request({ url: '/meetclip/api/sessions' }), res)
  assert.equal(res.status, 503)
})

test('registerAppRoutes：新 Host 的 status 路由声明 required 并返回 200', async () => {
  const runtime = {
    attach() {},
    status: async () => ({ ok: true })
  }
  const { ctx, routes } = context({ admit: () => ({ peer: PEER }) })
  registerAppRoutes(ctx, runtime)

  const route = routes.get('/meetclip/app/status')
  assert.equal(route.auth, 'required')

  const withPeer = response()
  await route.handler(request({ url: '/meetclip/app/status' }), withPeer, PEER)
  assert.equal(withPeer.status, 200)
  assert.equal(JSON.parse(withPeer.body).ok, true)

  const withoutPeer = response()
  await route.handler(request({ url: '/meetclip/app/status' }), withoutPeer)
  assert.equal(withoutPeer.status, 200)
})
