// 按需加载（宿主 package-local chunk）的契约：名子、注册头、清单、失败姿态。
//
// 宿主只认 `client.<name>.js` 这一种文件名，且必须和 client.js 同目录；
// 名字同时出现在运行时（client-src/lib/chunks.js 的 SPECS）、构建脚本
// （build/build-client.mjs 的 CHUNKS）、打包清单（package.json files）
// 和更新完整性检查（src/host/update.js）四处 —— 这里钉住它们不会走散。
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { chunkFile, loadChunk } from '../client-src/lib/chunks.js'

const settingsChunk = chunkFile('settings')

test('按需 chunk 的文件名符合宿主的 CLIENT_CHUNK 规则', () => {
  assert.equal(settingsChunk, 'client.settings.js')
  // 宿主：/^client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js$/，并排除 client.node.*
  assert.match(settingsChunk, /^client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js$/)
  assert.equal(chunkFile('nope'), '', '表里没有的 chunk 应当返回空串')
})

test('同一份清单出现在构建脚本、打包清单与更新完整性检查里', async () => {
  const build = await readFile(new URL('../build/build-client.mjs', import.meta.url), 'utf8')
  assert.ok(build.includes(`file: '${settingsChunk}'`), '构建脚本没有产出这个 chunk')

  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.ok(manifest.files.includes(settingsChunk), 'npm 包里没有带上这个 chunk')

  const update = await readFile(new URL('../src/host/update.js', import.meta.url), 'utf8')
  assert.ok(update.includes(settingsChunk), '升级后的完整性检查没有验这个 chunk')
})

test('产物 client.settings.js 以 chunk 形式注册自己', async () => {
  const source = await readFile(new URL(`../${settingsChunk}`, import.meta.url), 'utf8')
  // id 仍写包名，靠 chunk 字段区分成另一个模块（宿主按 `包名/文件名` 记账）。
  assert.match(source, /window\.__ModuleLoader__\.load\(\{/)
  assert.match(source, /id: "@meetclip\/dsh-meetclip",\s*chunk: "client\.settings\.js",/)
  assert.match(source, /factory\(require\)/)
})

test('没有宿主 require.async 时只报错，不会同步炸掉界面', async () => {
  // Node 里跑 ESM，没有宿主的 require；预览页把组件直接打进 iife，也是这种处境。
  await assert.rejects(loadChunk('settings'), /require\.async/)
  await assert.rejects(loadChunk('nope'), /未知的按需模块/)
})
