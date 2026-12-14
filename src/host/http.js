/**
 * 兼容两代 DSH 的浏览器信任守卫。
 *
 * DSH 0.2.2-rc.2 起 Connection 移除了 `requestRejection`：WebServer 在进入
 * handler 前解析路由的 `auth` 策略（本插件全部声明 `required`），由
 * Connection 完成 Host/Origin 与凭据准入，并把已准入的 Peer 作为 handler
 * 第三个参数传入。收到 Peer 即表示该请求已通过宿主准入，不能再调
 * `connection.admit` 二次鉴权（会重复认证并产生需要释放的 Peer）。
 *
 * 旧版 DSH 的路由默认匿名、没有 Peer，只能走 `requestRejection`；保留这条
 * 分支让旧 Host 的行为不变。新版 Host 没有该方法、也没传 Peer（自定义载体
 * 或匿名路由）时以宿主裁决为准放行，不再自行回 403。
 */
export function requireBrowser(ctx, req, peer) {
  if (peer) return null
  const connection = ctx.get('connection')
  if (!connection) return 503
  if (typeof connection.requestRejection !== 'function') return null
  try {
    const rejection = connection.requestRejection({ headers: req.headers })
    return rejection || null
  } catch {
    return 403
  }
}

export function jsonResponse(res, status, value, headers = {}) {
  if (res.headersSent) {
    res.end()
    return
  }
  const body = Buffer.from(JSON.stringify(value))
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(body.length),
    'cache-control': 'no-store',
    ...headers
  })
  res.end(body)
}

export async function readJsonBody(req, limit = 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) {
      const error = new Error('request body too large')
      error.status = 413
      throw error
    }
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    const error = new Error('invalid JSON body')
    error.status = 400
    throw error
  }
}
