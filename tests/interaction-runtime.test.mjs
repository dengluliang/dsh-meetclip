import test from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

const file = pathToFileURL(path.resolve('client-src/interaction/runtime.js')).href

test('runtime queues notifications until the main notifier is installed and shares it across copies', async () => {
  delete globalThis.__meetclip_interaction_runtime_v1__
  try {
    const main = await import(`${file}?chunk=main`)
    const settings = await import(`${file}?chunk=settings`)
    assert.equal(main.getInteractionRuntime(), settings.getInteractionRuntime())
    // A lazy chunk can emit before the main chunk's host has loaded Sonner.
    settings.notify.success('early', { action: { label: 'undo' } })
    const runtime = main.getInteractionRuntime()
    assert.equal(runtime.pending.length, 1)
    const seen = []
    const dispose = main.installNotifier({
      success: (message, options) => { seen.push({ method: 'success', message, options }) },
      error: (message) => { seen.push({ method: 'error', message }) },
      info: () => {},
      loading: () => {},
      dismiss: () => {}
    })
    assert.equal(seen.length, 1)
    assert.equal(seen[0].message, 'early')
    assert.equal(runtime.pending.length, 0)
    settings.notify.error('late')
    assert.equal(seen.length, 2)
    dispose()
    assert.equal(runtime.notifier, null)
    settings.notify.info('queued-again')
    assert.equal(runtime.pending.length, 1)
  } finally {
    delete globalThis.__meetclip_interaction_runtime_v1__
  }
})
