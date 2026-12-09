/**
 * 低频界面的按需加载。
 *
 * 宿主（@deepseek-ai/dsh-client-modules）给每个插件留了一条 package-local chunk
 * 契约：额外入口的产物命名为 `client.<name>.js`，和 `client.js` 放在同一目录，
 * 宿主按 `/plugins/<包名>/client.<name>.js?rev=<rev>` 提供；插件内用
 *
 *   require.async('./client.<name>.js')
 *
 * 取回（`require` 是 factory 拿到的那个，`.async` 由宿主注入）。chunk 自己再用
 * `window.__ModuleLoader__.load({ id, chunk: 'client.<name>.js', factory })` 注册，
 * 模块表按 `包名/client.<name>.js` 记账，因此同一 chunk 只会真的请求一次。
 *
 * 为什么要拆：设置 / 首次配置向导 / 备份三块合计 ~90 KiB，占首屏 11%，
 * 但只有打开设置时才用得上。拆出去以后首屏不再解析它们。
 */
const SPECS = {
  settings: './client.settings.js'
}

const cache = new Map()

/** chunk 的产物文件名（构建脚本与宿主完整性检查共用同一份清单）。 */
export function chunkFile(name) {
  const spec = SPECS[name]
  return spec ? spec.replace(/^\.\//, '') : ''
}

/**
 * 取出一个 chunk 的导出。失败会清掉缓存 —— 一次网络抖动不该把设置永久钉死，
 * 下次打开设置时会重试。
 * @param {string} name - {@link SPECS} 里的键。
 * @returns {Promise<object>} chunk 的导出对象。
 */
export function loadChunk(name) {
  const hit = cache.get(name)
  if (hit) return hit
  const spec = SPECS[name]
  if (!spec) return Promise.reject(new Error(`未知的按需模块：${name}`))
  // 预览页与冒烟脚本把组件直接打成一个 iife，那里没有宿主的 require.async。
  if (typeof require !== 'function' || typeof require.async !== 'function') {
    return Promise.reject(new Error('缺少宿主的 require.async，无法加载按需模块'))
  }
  const pending = require.async(spec).catch((error) => {
    cache.delete(name)
    throw error
  })
  cache.set(name, pending)
  return pending
}

/**
 * 预热：鼠标移到顶栏「设置」上就开始取，点下去时正好已经在手上。
 * 比空闲定时预取更有分寸 —— 用户没打算开设置就不下载。
 */
export function prefetchChunk(name) {
  loadChunk(name).catch(() => {})
}
