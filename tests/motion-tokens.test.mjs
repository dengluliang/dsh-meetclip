import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

const MIGRATED = [
  'client-src/styles.css',
  'client-src/backup.css',
  'client-src/libraries.css',
  'client-src/update.css',
  'client-src/interaction/interaction.css'
]

// The migrated stylesheets must not grow new hard-coded timings.
const MOTION_DECL = /(?<![\w-])(transition|animation)(-duration|-timing-function)?\s*:\s*([^;{}]*);/g
const RAW_TIME = /(?<![\w.-])-?(?:\d*\.)?\d+(?:ms|s)\b/g
const RAW_EASE = /cubic-bezier\(|steps\(|linear\(|(?<![\w-])(?:ease-in-out|ease-in|ease-out|ease|linear)(?![\w(-])/g
const DUR_VAR = /var\(--mc-dur-[a-z0-9-]+\)/g

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, ' ')
}

function rootBlock(css) {
  const start = css.indexOf(':root {')
  assert.notEqual(start, -1, 'styles.css must define the motion tokens on :root')
  let depth = 0
  for (let i = start; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1
    else if (css[i] === '}') {
      depth -= 1
      if (depth === 0) return css.slice(start, i + 1)
    }
  }
  assert.fail('unterminated :root block')
}

function tokenDefinitions(styles) {
  const tokens = new Map()
  const block = rootBlock(stripComments(styles))
  for (const match of block.matchAll(/(--mc-(?:dur|ease)(?:-[a-z0-9-]+)?)\s*:\s*([^;]+);/g)) {
    tokens.set(match[1], match[2].trim())
  }
  return tokens
}

// Split a shorthand value on top-level commas (cubic-bezier arguments and
// var() fallbacks contain commas that must not start a new layer).
function splitLayers(value) {
  const layers = []
  let depth = 0
  let start = 0
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === '(') depth += 1
    else if (value[i] === ')') depth -= 1
    else if (value[i] === ',' && depth === 0) {
      layers.push(value.slice(start, i))
      start = i + 1
    }
  }
  layers.push(value.slice(start))
  return layers
}

const cssByFile = new Map(MIGRATED.map((file) => [file, stripComments(read(file))]))
const styles = cssByFile.get('client-src/styles.css')
const tokens = tokenDefinitions(styles)

test('motion tokens are global and cover every duration/easing in the migrated stylesheets', () => {
  assert.ok(tokens.size > 0)
  for (const [name, value] of tokens) {
    if (name.startsWith('--mc-dur-')) {
      assert.match(value, /^-?\d*\.?\d+(?:ms|s)$/, `${name} must be a duration`)
    }
  }

  for (const [file, css] of cssByFile) {
    for (const match of css.matchAll(MOTION_DECL)) {
      const suffix = match[2] || ''
      const value = match[3]

      for (const name of value.matchAll(/var\((--[a-z0-9-]+)\)/g)) {
        assert.ok(
          name[1].startsWith('--mc-dur-') || name[1].startsWith('--mc-ease'),
          `${file}: motion value must use a motion token, found ${name[1]}`
        )
        assert.ok(tokens.has(name[1]), `${file} uses undefined ${name[1]}`)
      }

      for (const layer of splitLayers(value)) {
        if (suffix !== '-timing-function') {
          const rawTimes = [...layer.matchAll(RAW_TIME)]
          const durationVars = [...layer.matchAll(DUR_VAR)]
          if (suffix === '-duration') {
            assert.equal(rawTimes.length, 0, `${file}: literal duration in "${match[0].trim()}"`)
          } else if (rawTimes.length > 0) {
            // In a shorthand the first time is the duration and the second is
            // the delay. Delays may stay literal; durations may not.
            assert.ok(durationVars.length > 0, `${file}: literal duration in "${match[0].trim()}"`)
            const firstDurationEnd = durationVars[0].index + durationVars[0][0].length
            for (const time of rawTimes) {
              assert.ok(time.index > firstDurationEnd, `${file}: literal duration before delay in "${match[0].trim()}"`)
            }
          }
        }

        const withoutVars = layer.replace(/var\([^)]*\)/g, 'VAR')
        assert.equal(
          [...withoutVars.matchAll(RAW_EASE)].length,
          0,
          `${file}: literal easing in "${match[0].trim()}"`
        )
      }
    }
  }
})

test('motion tokens are declared on :root so portaled layers inherit them', () => {
  assert.match(styles, /:root \{[\s\S]*?--mc-dur-fast: 140ms;/)
  assert.match(styles, /:root \{[\s\S]*?--mc-dur-base: 220ms;/)
  assert.match(styles, /:root \{[\s\S]*?--mc-ease: cubic-bezier\(\.22, \.82, \.24, 1\);/)
  // Tokens must not live only inside the app shell: Dialog/Menu portals mount
  // under <body>, outside .mc-root, and still need these variables.
  assert.doesNotMatch(styles, /\.mc-root\s*\{[^}]*--mc-dur-/, '.mc-root must not be the only token scope')
})

test('duration tiers keep their documented values (no silent timing drift)', () => {
  const expected = {
    '--mc-dur-instant': '0.001ms',
    '--mc-dur-none': '0ms',
    '--mc-dur-xs': '100ms',
    '--mc-dur-120': '120ms',
    '--mc-dur-fast': '140ms',
    '--mc-dur-150': '150ms',
    '--mc-dur-sm': '160ms',
    '--mc-dur-180': '180ms',
    '--mc-dur-200': '200ms',
    '--mc-dur-base': '220ms',
    '--mc-dur-md': '240ms',
    '--mc-dur-slow': '340ms',
    '--mc-dur-380': '380ms',
    '--mc-dur-480': '480ms',
    '--mc-dur-xl': '560ms',
    '--mc-dur-800': '800ms',
    '--mc-dur-900': '900ms',
    '--mc-dur-loop': '1100ms',
    '--mc-dur-pulse': '1400ms',
    '--mc-dur-shimmer': '1600ms'
  }
  for (const [name, value] of Object.entries(expected)) {
    assert.equal(tokens.get(name), value, `${name} changed`)
  }

  const expectedEase = {
    '--mc-ease': 'cubic-bezier(.22,.82,.24,1)',
    '--mc-ease-default': 'ease',
    '--mc-ease-in-out': 'ease-in-out',
    '--mc-ease-linear': 'linear',
    '--mc-ease-decelerate': 'cubic-bezier(.2,.8,.2,1)',
    '--mc-ease-spring': 'cubic-bezier(.2,1.1,.3,1)',
    '--mc-ease-bounce': 'cubic-bezier(.2,1.25,.4,1)',
    '--mc-ease-overshoot': 'cubic-bezier(.2,.9,.25,1.2)'
  }
  for (const [name, value] of Object.entries(expectedEase)) {
    assert.equal(tokens.get(name)?.replace(/\s+/g, ''), value, `${name} changed`)
  }
})
