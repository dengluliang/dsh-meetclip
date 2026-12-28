import test from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

const file = pathToFileURL(path.resolve('build/spikes/runtime-bridge.js')).href

test('two independently evaluated plugin chunks share one interaction runtime', async () => {
  delete globalThis.__meetclip_interaction_runtime_v1__
  try {
    const first = await import(`${file}?chunk=main`)
    const second = await import(`${file}?chunk=settings`)
    assert.notEqual(first, second)
    const a = first.getSpikeRuntime()
    const b = second.getSpikeRuntime()
    assert.equal(a, b)
    a.initialize('main')
    b.notifications.push('from-settings')
    assert.equal(first.getSpikeRuntime().notifications[0], 'from-settings')
    assert.equal(first.getSpikeRuntime().owner, 'main')
  } finally {
    delete globalThis.__meetclip_interaction_runtime_v1__
  }
})
