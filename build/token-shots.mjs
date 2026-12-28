// 字号 / 间距 / z-index 归并前后的对照截图。
// 用法：node build/token-shots.mjs before   →  build/token-shots/before/*.png
//       （改完 CSS 重建预览包后）node build/token-shots.mjs after
// 其它页面靠既有 shot 脚本生成，这里只挑「每个面板各一张」的固定清单。
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const label = process.argv[2] || 'before'
const out = path.join(here, 'token-shots', label)
mkdirSync(out, { recursive: true })

const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

// 尺寸照抄各自 *-preview-shot.mjs，保证和仓库既有截图可比。
const PAGES = [
  ['settings-preview.html', '1080,1180'],
  ['backup-preview.html', '1080,1500'],
  ['notes-preview.html', '1080,900'],
  ['meeting-preview.html', '900,820'],
  ['libraries-preview.html', '1040,2100'],
  ['about-preview.html', '1080,980'],
  ['detail-preview.html', '1200,1400'],
  ['home-active-preview.html', '1440,1000'],
  ['scatter-preview.html', '1440,1000'],
  ['setup-preview.html', '1000,900'],
  ['clipboard-suggest-preview.html', '1440,1000'],
  ['batch-retry-preview.html', '1220,900']
]

const theme = process.argv.includes('--light') ? '?theme=light' : ''
for (const [page, size] of PAGES) {
  const name = `${page.replace('.html', '')}${theme ? '-light' : ''}.png`
  const target = path.join(out, name)
  const profile = mkdtempSync(path.join(tmpdir(), 'dsh-token-'))
  try {
    const result = spawnSync(chrome, [
      '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-crash-reporter',
      '--disable-breakpad', '--hide-scrollbars', '--allow-file-access-from-files',
      '--no-first-run', '--force-prefers-reduced-motion', '--force-device-scale-factor=2',
      `--user-data-dir=${profile}`, `--window-size=${size}`,
      '--virtual-time-budget=4000', `--screenshot=${target}`,
      `file://${path.join(here, page)}${theme}`
    ], { stdio: 'pipe' })
    console.log(result.status === 0 ? 'ok  ' : 'FAIL', name)
  } finally {
    rmSync(profile, { recursive: true, force: true })
  }
}
