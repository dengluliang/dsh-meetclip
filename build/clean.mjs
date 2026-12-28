// 清理构建产物与缓存。默认只报告，加 --force 才真删。
//
//   node build/clean.mjs            # 干跑：列出会删什么、能省多少
//   node build/clean.mjs --force    # 真删
//   node build/clean.mjs --all      # 连上级工作区的 __pycache__ / .DS_Store 一起扫
//
// 清理范围全部可再生，删掉不影响插件运行与发布：
//   build/*.png             预览截图      ← node build/<name>-shot.mjs
//   build/journey-shots/    前后对比图    ← node build/journey-shots.mjs（保留该目录里的已跟踪文件）
//   build/*-preview.js      预览页打包    ← node build/build-<name>-preview.mjs
//   build/.live-dbg*        本地调试副本  ← 不恢复，按需重建
//   client.js.bak-*         改前端前的临时备份
//   **/__pycache__ **/*.pyc Python 字节码
//   **/.DS_Store            macOS 元数据
//
// 安全底线：git 跟踪的文件永不删除；会被跟踪文件占用的目录只清其中的未跟踪文件。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const force = process.argv.includes('--force')
const scanRoot = process.argv.includes('--all') ? path.resolve(root, '..') : root

// 不进入的目录：依赖、版本库、发布产物（dist 由 release.mjs 管，手工清理容易误删安装包）
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist'])

const tracked = loadTracked()
const staleFiles = [] // { path, bytes, reason }
const staleDirs = [] // { path, bytes, files, reason }

function loadTracked() {
  try {
    const out = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    return new Set(out.split('\0').filter(Boolean).map((rel) => path.resolve(root, rel)))
  } catch {
    return new Set() // 不在 git 仓库或没装 git：退化为纯路径规则
  }
}

function hasTrackedUnder(dir) {
  const prefix = dir + path.sep
  for (const file of tracked) if (file.startsWith(prefix)) return true
  return false
}

// 递归统计体积与文件数，不写全局状态
async function measure(target) {
  const stat = await fs.lstat(target)
  if (stat.isSymbolicLink()) return { bytes: 0, files: 0 }
  if (stat.isFile()) return { bytes: stat.size, files: 1 }
  if (!stat.isDirectory()) return { bytes: 0, files: 0 }
  let bytes = 0
  let files = 0
  for (const entry of await fs.readdir(target, { withFileTypes: true })) {
    const chunk = await measure(path.join(target, entry.name))
    bytes += chunk.bytes
    files += chunk.files
  }
  return { bytes, files }
}

// 整目录删除；目录里有跟踪文件时退化为只删其中的未跟踪文件
async function collectDir(full, reason) {
  if (hasTrackedUnder(full)) {
    for (const entry of await fs.readdir(full, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue
      const child = path.join(full, entry.name)
      if (tracked.has(child)) continue
      if (entry.isDirectory()) await collectDir(child, reason)
      else staleFiles.push({ path: child, bytes: (await fs.lstat(child)).size, reason })
    }
    return
  }
  const { bytes, files } = await measure(full)
  staleDirs.push({ path: full, bytes, files, reason })
}

async function walk(dir, inBuild = false) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue
    const full = path.join(dir, entry.name)
    if (tracked.has(full) && !entry.isDirectory()) continue

    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      if (entry.name === '__pycache__') { await collectDir(full, 'Python 缓存目录'); continue }
      if (inBuild && entry.name === 'journey-shots') { await collectDir(full, '对比图目录'); continue }
      await walk(full, dir === root && entry.name === 'build')
      continue
    }

    const name = entry.name
    const relative = path.relative(root, full)
    const bytes = (await fs.lstat(full)).size

    if (name === '.DS_Store') { staleFiles.push({ path: full, bytes, reason: 'macOS 元数据' }); continue }
    if (name.endsWith('.pyc')) { staleFiles.push({ path: full, bytes, reason: 'Python 字节码' }); continue }

    // build/ 只做浅层匹配，避免误伤 build/node_modules 与已跟踪源码
    if (inBuild && !relative.slice('build/'.length).includes('/')) {
      if (name.endsWith('.png')) { staleFiles.push({ path: full, bytes, reason: '预览截图' }); continue }
      if (name.endsWith('-preview.js')) { staleFiles.push({ path: full, bytes, reason: '预览页打包' }); continue }
      if (name === 'real-e2e.js') { staleFiles.push({ path: full, bytes, reason: 'e2e 打包' }); continue }
      if (name.startsWith('.live-dbg')) { staleFiles.push({ path: full, bytes, reason: '调试副本' }); continue }
    }
    if (dir === root && name.startsWith('client.js.bak-')) {
      staleFiles.push({ path: full, bytes, reason: '前端临时备份' })
    }
  }
}

await walk(scanRoot)

const totalBytes = [...staleFiles, ...staleDirs].reduce((sum, item) => sum + item.bytes, 0)
const totalFiles = staleFiles.length + staleDirs.reduce((sum, item) => sum + item.files, 0)

console.log(`扫描根目录：${scanRoot}`)
if (!totalFiles) {
  console.log('工作区已是干净的，没有需要清理的产物。')
  process.exit(0)
}

// 同类合并成一行，不按绝对路径铺满屏幕
const buckets = new Map()
for (const item of [...staleFiles, ...staleDirs]) {
  const bucket = buckets.get(item.reason) || { files: 0, bytes: 0 }
  bucket.files += item.files ?? 1
  bucket.bytes += item.bytes
  buckets.set(item.reason, bucket)
}

console.log('')
for (const [reason, bucket] of buckets) {
  console.log(`  ${reason}  ${String(bucket.files).padStart(4)} 个文件  ${format(bucket.bytes)}`)
}
console.log('')
console.log(`合计 ${totalFiles} 个文件、${format(totalBytes)}`)

if (!force) {
  console.log('')
  for (const item of staleFiles.slice(0, 15)) console.log(`  · ${path.relative(scanRoot, item.path)}`)
  for (const item of staleDirs) console.log(`  · ${path.relative(scanRoot, item.path)}/`)
  const listed = Math.min(staleFiles.length, 15) + staleDirs.length
  if (totalFiles > listed) console.log(`  · … 其余 ${totalFiles - listed} 个未列出`)
  console.log('')
  console.log('这是干跑。加 --force 才会真删。')
  process.exit(0)
}

for (const item of staleDirs) await fs.rm(item.path, { recursive: true, force: true })
for (const item of staleFiles) await fs.rm(item.path, { force: true })
console.log(`已删除 ${staleDirs.length + staleFiles.length} 项，释放约 ${format(totalBytes)}。`)

function format(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}
