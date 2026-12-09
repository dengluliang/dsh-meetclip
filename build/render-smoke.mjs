import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { installModuleLoader } from './loader-harness.mjs'

const require = createRequire(import.meta.url)
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

globalThis.window = {}
globalThis.styles = { insert() { return () => {} } }
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
globalThis.document = {
  visibilityState: 'visible',
  createElement: () => ({ canPlayType: () => '' })
}
globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '{}' })

const harness = installModuleLoader({ react: React })
vm.runInThisContext(fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8'))
const plugin = harness.entry.factory(harness.require)
if (typeof plugin.apply !== 'function') throw new Error('client plugin has no apply')

const slots = {}
const ctx = {
  get: () => undefined,
  effect: (callback) => callback(),
  slots: {
    inject: (_slot, callback) => callback(),
    register: (options, Component) => {
      slots[options.name] = { options, Component }
      return () => {}
    }
  }
}
plugin.apply(ctx)

const expected = ['main', 'sidebar.panellist', 'settings.section']
for (const name of expected) {
  if (!slots[name]) throw new Error(`slot not registered: ${name}`)
}

for (const [name, entry] of Object.entries(slots)) {
  const props = { t: (key) => key }
  if (name === 'settings.section') props.close = () => {}
  const html = renderToStaticMarkup(React.createElement(entry.Component, props))
  if (!html || html.length < 20) throw new Error(`slot ${name} rendered too little`)
  if (name === 'settings.section' && !html.includes('正在加载设置')) {
    throw new Error('settings section should render its placeholder before the chunk arrives')
  }
  console.log(`${name}: ${html.length} bytes html`)
}

// 设置页在按需 chunk 里：服务端渲染只看得到占位（effect 不跑），所以这里把 chunk
// 直接取出来单独渲染一遍，守住「内容真的还在、飞书与备份页还在」。
const { Settings } = await harness.load('client.settings.js')
const settingsHtml = renderToStaticMarkup(React.createElement(Settings, { t: (key) => key }))
if (!settingsHtml.includes('飞书')) throw new Error('settings page must expose the Feishu MCP tab')
if (!settingsHtml.includes('备份')) throw new Error('settings page must expose the backup tab')
console.log(`settings (lazy chunk): ${settingsHtml.length} bytes html`)

console.log('render smoke OK')
