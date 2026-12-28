import assert from 'node:assert/strict'
import test from 'node:test'

import { registerTools } from '../src/host/tools.js'

function setup(response = { total: 1, has_more: false, quotes: [] }) {
  const definitions = []
  const calls = []
  const ctx = {
    get: (name) => (name === 'tools'
      ? { register: (definition) => { definitions.push(definition); return () => {} } }
      : undefined),
    effect: (callback) => callback()
  }
  const runtime = {
    settings: { tools: true },
    backend: {
      json: async (pathname, options) => {
        calls.push({ pathname, options })
        return response
      }
    }
  }
  registerTools(ctx, runtime)
  const tool = definitions.find((definition) => definition.name === 'meetclip_quotes')
  assert.ok(tool, 'meetclip_quotes should be registered')
  return { tool, calls }
}

test('meetclip_quotes lists recent favorite quotes with a bounded default page', async () => {
  const { tool, calls } = setup({
    total: 1,
    has_more: false,
    quotes: [{
      id: 12, session_id: 's1', session_title: '冬季用车答疑', kind: 'live',
      ts: 70, ts_end: 84, text: '开个两三个小时就休息一下。', scope: 'sentence',
      created_at: 1766000000
    }]
  })
  const result = await tool.execute({ action: 'list' }, {})
  assert.equal(calls[0].pathname, '/api/quotes?limit=20&offset=0')
  assert.equal(result.ok, true)
  assert.equal(result.total, 1)
  assert.equal(result.has_more, false)
  assert.equal(result.quotes[0].session_title, '冬季用车答疑')
  assert.equal(result.quotes[0].ts, 70)
  assert.equal(result.quotes[0].text, '开个两三个小时就休息一下。')
  assert.equal(tool.isConcurrencySafe(), true)
})

test('meetclip_quotes forwards session_id, query and paging', async () => {
  const { tool, calls } = setup({ total: 0, has_more: false, quotes: [] })
  await tool.execute({
    action: 'list', session_id: 's1', query: '补能', limit: 500, offset: 10
  }, {})
  const url = calls[0].pathname
  assert.match(url, /^\/api\/quotes\?/)
  assert.match(url, /session_id=s1/)
  assert.match(url, /query=%E8%A1%A5%E8%83%BD/)
  assert.match(url, /limit=100/)
  assert.match(url, /offset=10/)
})

test('meetclip_quotes rejects unsupported actions', async () => {
  const { tool, calls } = setup()
  const result = await tool.execute({ action: 'delete' }, {})
  assert.equal(result.ok, false)
  assert.equal(result.code, 'bad_action')
  assert.equal(calls.length, 0)
})
