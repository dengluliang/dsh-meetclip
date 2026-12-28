import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

function filesIn(dir, predicate, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) filesIn(full, predicate, out)
    else if (predicate(name)) out.push(full)
  }
  return out
}

const clientRoot = path.resolve('client-src')
const sourceFiles = filesIn(clientRoot, (name) => /\.[jt]sx?$/.test(name))
const outsideInteraction = sourceFiles.filter((file) => !file.startsWith(path.join(clientRoot, 'interaction') + path.sep))
const read = (file) => readFileSync(file, 'utf8')
const rel = (file) => path.relative(clientRoot, file)

test('business code does not attach its own window/document keydown or subscribe Esc directly', () => {
  for (const file of outsideInteraction) {
    assert.doesNotMatch(read(file), /addEventListener\(\s*['"](?:keydown|keyup|keypress)['"]/, rel(file))
  }
})

test('business code does not import interaction primitive libraries directly', () => {
  const forbidden = /from\s+['"](?:@radix-ui\/|@floating-ui\/|@dnd-kit\/|@number-flow\/|sonner|cmdk)/
  for (const file of outsideInteraction) {
    assert.doesNotMatch(read(file), forbidden, rel(file))
  }
})

test('only the interaction host imports Sonner, so there is a single Toaster owner', () => {
  const owners = sourceFiles.filter((file) => /sonner/i.test(read(file))).map(rel)
  assert.deepEqual(owners, ['interaction/host.jsx'])
})

test('legacy interaction shells and hand-written modal layers are gone', () => {
  const forbidden = /mc-modal-layer|mc-context\b|mc-home-plus-menu|mc-search-modal|mc-lib-menu-head|mc-lib-item\b/
  for (const file of sourceFiles) assert.doesNotMatch(read(file), forbidden, rel(file))
  const dialogs = sourceFiles.filter((file) => {
    if (file.startsWith(path.join(clientRoot, 'interaction') + path.sep)) return false
    return read(file).includes('role="dialog"')
  }).map(rel)
  assert.deepEqual(dialogs.sort(), ['components/capture/CaptureInline.jsx', 'components/home/HomePage.jsx'])
})

test('the plugin registers a left sidebar entry and its matching main panel', () => {
  const entry = read(path.join(clientRoot, 'index.jsx'))
  assert.match(entry, /slots\.inject\('sidebar\.panellist'[\s\S]*id: 'meetclip'[\s\S]*MeetClipIcon/)
  assert.match(entry, /slots\.inject\('main'[\s\S]*name: 'main',\s*key: 'meetclip'/)
})
