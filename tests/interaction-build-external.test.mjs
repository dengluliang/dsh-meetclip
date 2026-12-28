import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from '../build/node_modules/esbuild/lib/main.js'
import { CLIENT_EXTERNALS } from '../build/client-externals.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('ReactDOM stays outside the plugin bundle even when bundled libraries import it', async () => {
  const result = await build({
    absWorkingDir: root,
    entryPoints: ['build/spikes/interaction-imports.jsx'],
    nodePaths: [path.join(root, 'build', 'node_modules')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'browser',
    target: 'es2020',
    jsx: 'automatic',
    external: CLIENT_EXTERNALS,
    metafile: true,
    outfile: 'spike-out.js',
    logLevel: 'silent'
  })
  const output = result.outputFiles.find((file) => file.path.endsWith('.js')).text
  const inputs = Object.keys(result.metafile.inputs)
  assert.ok(inputs.some((name) => name.includes('node_modules/sonner/')), 'sonner must be bundled')
  assert.ok(inputs.some((name) => name.includes('node_modules/cmdk/')), 'cmdk must be bundled')
  assert.ok(!inputs.some((name) => /node_modules\/(react|react-dom|scheduler)\//.test(name)), 'React/ReactDOM must stay external')
  assert.match(output, /require\(["']react-dom\/client["']\)/)
  assert.match(output, /require\(["']react-dom["']\)/)
})
