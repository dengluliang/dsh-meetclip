// 按需 chunk：设置页 / 设置弹层 / 首次配置向导。
// 由 build/build-client.mjs 单独打成 client.settings.js，和 client.js 放在同目录；
// 插件里用 require.async('./client.settings.js') 取（见 client-src/lib/chunks.js）。
// 这三个界面只在用户真正打开设置时才会渲染，彼此又共享同一批依赖（登录卡、备份面板、
// 模型连接表单都是设置页的子组件），所以合成一个 chunk 比拆三个更省。
export { Settings } from '../components/Settings.jsx'
export { SettingsDialog } from '../components/SettingsDialog.jsx'
export { SetupWizard } from '../components/SetupWizard.jsx'
