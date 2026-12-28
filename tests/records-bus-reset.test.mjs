import test from 'node:test'
import assert from 'node:assert/strict'

// records-bus uses document.visibilityState in its polling tick and fetch in
// the API layer; both are stubbed so the race can be tested without a browser.
globalThis.document = { visibilityState: 'visible' }

const requests = []
globalThis.fetch = (url) => new Promise((resolve) => {
  requests.push({ url: String(url), resolve })
})

function respond(request, rows) {
  request.resolve({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(rows)
  })
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

test('resetRecords drops in-flight results from the previous library and refetches', async () => {
  const {
    __resetRecordsForTest, getRecords, resetRecords, subscribeRecords
  } = await import('../client-src/lib/records-bus.js')
  __resetRecordsForTest()
  requests.length = 0

  const states = []
  const unsubscribe = subscribeRecords((state) => states.push(state))
  try {
    // Subscription starts polling and fires the first request for the old library.
    assert.equal(requests.length, 1)
    assert.match(requests[0].url, /\/sessions/)

    resetRecords()
    assert.deepEqual(getRecords().sessions, [])
    assert.equal(getRecords().loading, true)
    assert.equal(requests.length, 2, 'reset must start a fresh request')

    // The old request resolves after the switch; its rows must not reappear.
    respond(requests[0], [{ id: 'old-library-record' }])
    await flush()
    assert.deepEqual(getRecords().sessions, [], 'stale generation result is ignored')

    respond(requests[1], [{ id: 'new-library-record' }])
    await flush()
    assert.deepEqual(getRecords().sessions.map((row) => row.id), ['new-library-record'])
    assert.equal(getRecords().loading, false)
    assert.equal(getRecords().error, '')
  } finally {
    unsubscribe()
    __resetRecordsForTest()
    requests.length = 0
  }
})
