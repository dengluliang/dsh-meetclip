// 冒烟脚本用的浏览器模块表替身。
//
// 宿主（@deepseek-ai/dsh-client-modules）在页面里提供 window.__ModuleLoader__：
//   · 主入口  load({ id, factory })
//   · 按需    load({ id, chunk: 'client.<name>.js', factory })
//   其次 `require.async('./client.<name>.js')` 会去取同目录的 chunk 文件并物化。
//
// 这里的替身做同一件事，只是把「取文件」换成读仓库根目录下的同名产物、用同一个
// vm context 执行 —— 于是按需加载的设置/向导在测试里也是真的加载、真的渲染，
// 而不是只测到占位符。
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'

const requireFromHere = createRequire(import.meta.url)
let defaultReactModules = null

function defaultModule(name) {
  if (!defaultReactModules) {
    defaultReactModules = {
      'react/jsx-runtime': requireFromHere('react/jsx-runtime'),
      'react-dom': requireFromHere('react-dom'),
      'react-dom/client': requireFromHere('react-dom/client')
    }
  }
  if (!(name in defaultReactModules)) throw new Error(`unexpected runtime require: ${name}`)
  return defaultReactModules[name]
}

/**
 * 装好模块表，返回主入口与 require。
 * 必须在各脚本把 globalThis.window 建好之后调用（它会挂到那个对象上）。
 * @param {object} options
 * @param {*} options.react - 宿主 seed 里的 react 实例。
 * @param {string|URL} [options.clientFile] - 产物 client.js 的位置，chunk 相对它解析。
 */
export function installModuleLoader({ react, clientFile = new URL('../client.js', import.meta.url) } = {}) {
  const registrations = new Map()
  const owner = { entry: null }

  const loader = {
    load(registration) {
      if (registration.chunk) {
        registrations.set(registration.chunk, registration)
        return
      }
      owner.entry = registration
    }
  }
  globalThis.__ModuleLoader__ = loader
  if (globalThis.window) globalThis.window.__ModuleLoader__ = loader

  const runtimeRequire = (name) => {
    if (name === 'react') return react
    return defaultModule(name)
  }
  runtimeRequire.async = async (spec) => {
    const fileName = String(spec).replace(/^\.\//, '')
    if (!registrations.has(fileName)) {
      const target = new URL(fileName, clientFile)
      if (!fs.existsSync(target)) throw new Error(`按需 chunk 不存在：${fileName}（先跑 build/build-client.mjs）`)
      vm.runInThisContext(fs.readFileSync(target, 'utf8'), { filename: target.pathname })
      if (!registrations.has(fileName)) throw new Error(`按需 chunk 没有注册自己：${fileName}`)
    }
    return registrations.get(fileName).factory(runtimeRequire)
  }

  return {
    get entry() {
      if (!owner.entry) throw new Error('module loader was not called')
      return owner.entry
    },
    require: runtimeRequire,
    /** 直接把某个 chunk 取出来（SSR 冒烟要在同步渲染前先把它装上）。 */
    load: (fileName) => runtimeRequire.async(`./${fileName}`)
  }
}
