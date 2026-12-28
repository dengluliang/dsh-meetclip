// 真实端到端：不加任何 fetch mock，直接吃 DSH 宿主转发的真实后端数据。
// 仅模拟宿主（Cordis slots）与浏览器外壳，页面、组件、剪贴板 API 全是真的。
import React from 'react'
import { createRoot } from 'react-dom/client'
import { translator } from '../client-src/lib/i18n.js'

// 宿主的 require.async：按 <包名>/client.<name>.js 取同目录的 chunk。
// 这里照抄宿主的做法 —— 插一个 <script>，等它自己 __ModuleLoader__.load 注册，
// 再从注册表里物化。设置面板走的就是这条路径。
const runtimeRequire = (name) => {
  if (name === 'react') return React
  throw new Error(`unexpected require ${name}`)
}
runtimeRequire.async = async (spec) => {
  const file = String(spec).replace(/^\.\//, '')
  if (!window.__chunks.has(file)) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = `./${file}`
      script.onload = resolve
      script.onerror = () => reject(new Error(`按需 chunk 加载失败：${file}`))
      document.head.append(script)
    })
    if (!window.__chunks.has(file)) throw new Error(`按需 chunk 没有注册自己：${file}`)
  }
  return window.__chunks.get(file).factory(runtimeRequire)
}

const plugin = window.__entry.factory(runtimeRequire)
const slots = {}
plugin.apply({
  get: () => undefined,
  effect: (callback) => callback(),
  slots: {
    inject: (_slot, callback) => callback(),
    register: (options, Component) => {
      slots[options.name] = Component
      return () => {}
    }
  }
})


createRoot(document.getElementById('root')).render(
  React.createElement(
    'div',
    { style: { height: '100vh', overflow: 'hidden' } },
    React.createElement(slots.main, { t: translator('zh-CN') })
  )
)
