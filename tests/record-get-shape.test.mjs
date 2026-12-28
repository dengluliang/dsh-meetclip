import test from 'node:test'
import assert from 'node:assert/strict'
import { registerTools } from '../src/host/tools.js'
import { ToolHost } from './tool-host-fixture.mjs'

function detail(count) {
  return {
    id: 's1',
    title: '测试记录',
    kind: 'live',
    status: 'done',
    duration: 5,
    source_url: 'https://live.douyin.com/1',
    created_at: 1,
    started_at: 1,
    transcripts: Array.from({ length: count }, (_, index) => ({
      start: index, end: index + 1, text: '转写', speaker: null
    })),
    marks: [],
    screenshots: [],
    notes: '',
    notes_version: 0,
    media_path: 'media.mp4',
    queue_position: null,
    speakers: {}
  }
}

function badJsonValues(value, path = 'root', found = []) {
  if (value === undefined) found.push(`${path}=undefined`)
  else if (typeof value === 'number' && (!Number.isFinite(value) || Object.is(value, -0))) {
    found.push(`${path}=${String(value)}`)
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) badJsonValues(item, `${path}.${key}`, found)
  }
  return found
}

function recordsGetTool(runtime) {
  const host = new ToolHost()
  registerTools({
    get: (name) => (name === 'tools' ? host.tools : undefined),
    effect: (callback) => callback()
  }, runtime)
  return host.definitions.find((definition) => definition.name === 'meetclip_records')
}

test('meetclip_records get 的短转写结果不再带 undefined next', async () => {
  let current = detail(1)
  const tool = recordsGetTool({ settings: { tools: true }, backend: { json: async () => current } })
  const short = await tool.execute({ action: 'get', session_id: 's1' }, {})
  assert.equal(short.ok, true)
  assert.equal('next' in short, false)
  assert.deepEqual(badJsonValues(short), [])

  current = detail(13)
  const long = await tool.execute({ action: 'get', session_id: 's1' }, {})
  assert.equal(long.ok, true)
  assert.match(long.next, /action=transcript/)
  assert.deepEqual(badJsonValues(long), [])
})
