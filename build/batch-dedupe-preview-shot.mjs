// 用无头 Chrome 给「批量加入新链接自动去重」预览截图。
// 用法：node build/build-batch-dedupe-preview.mjs && node build/batch-dedupe-preview-shot.mjs
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const html = path.join(here, 'batch-dedupe-preview.html')

const shots = [
  { file: 'batch-dedupe-preview-mixed.png', query: '' },
  { file: 'batch-dedupe-preview-all.png', query: '?all=1' }
]

for (const shot of shots) {
  const output = path.join(here, shot.file)
  const profile = mkdtempSync(path.join(tmpdir(), 'dsh-batch-dedupe-'))
  try {
    const result = spawnSync(chrome, [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-crash-reporter',
      '--disable-breakpad',
      '--hide-scrollbars',
      '--allow-file-access-from-files',
      '--no-first-run',
      '--force-prefers-reduced-motion',
      '--force-device-scale-factor=1',
      `--user-data-dir=${profile}`,
      '--window-size=1080,1200',
      '--virtual-time-budget=6000',
      `--screenshot=${output}`,
      `file://${html}${shot.query}`
    ], { stdio: 'inherit' })
    if (result.status !== 0) throw new Error(`Chrome exited with ${result.status}`)
    console.log(`screenshot written: ${output}`)
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
}
