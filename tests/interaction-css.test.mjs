import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

function cssFiles(dir) {
  const files = []
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) files.push(...cssFiles(full))
    else if (name.endsWith('.css')) files.push(full)
  }
  return files
}

// A single missing `}` silently nests every following dialog/menu/tooltip
// rule inside the previous selector, and the UI still "works" without styles.
// Count braces while skipping comments and quoted strings so content values
// cannot confuse the check.
function braceBalance(css) {
  let depth = 0
  let quote = null
  for (let i = 0; i < css.length; i += 1) {
    const char = css[i]
    const next = css[i + 1]
    if (quote) {
      if (char === '\\') i += 1
      else if (char === quote) quote = null
      continue
    }
    if (char === '/' && next === '*') {
      const end = css.indexOf('*/', i + 2)
      assert.notEqual(end, -1, 'unterminated CSS comment')
      i = end + 1
      continue
    }
    if (char === '"' || char === "'") { quote = char; continue }
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      assert.ok(depth >= 0, 'unexpected closing brace in CSS')
    }
  }
  return depth
}

test('every client stylesheet has balanced braces', () => {
  const root = path.resolve('client-src')
  const files = cssFiles(root)
  assert.ok(files.length > 0)
  for (const file of files) {
    assert.equal(braceBalance(readFileSync(file, 'utf8')), 0, path.relative(root, file))
  }
})
