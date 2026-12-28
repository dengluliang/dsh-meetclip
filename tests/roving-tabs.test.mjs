import test from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

const moduleUrl = pathToFileURL(path.resolve('client-src/interaction/roving-tabs.js')).href
const { installRovingTabs } = await import(moduleUrl)

const MANAGED = ['id', 'role', 'aria-controls', 'aria-labelledby', 'tabindex']

function selectorTokens(selector) {
  return selector.split(',').map((part) => {
    const value = part.trim()
    const tokens = []
    const tag = value.match(/^[A-Za-z][A-Za-z0-9-]*/)
    if (tag) tokens.push(tag[0].toUpperCase())
    const rest = value.slice(tag ? tag[0].length : 0)
    for (const token of rest.match(/\.[A-Za-z0-9_-]+|\[[^\]]+\]/g) || []) tokens.push(token)
    return tokens
  })
}

function tokenMatches(element, token) {
  if (/^[A-Z][A-Z0-9-]*$/.test(token)) return element.tagName === token
  if (token.startsWith('.')) {
    const classes = (element.getAttribute('class') || '').split(/\s+/).filter(Boolean)
    return classes.includes(token.slice(1))
  }
  const inner = token.slice(1, -1)
  const eq = inner.indexOf('=')
  if (eq < 0) return element.hasAttribute(inner.trim())
  const name = inner.slice(0, eq).trim()
  let value = inner.slice(eq + 1).trim()
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1)
  }
  return element.getAttribute(name) === value
}

function matches(element, selector) {
  return selectorTokens(selector).some((tokens) => tokens.length > 0 && tokens.every((token) => tokenMatches(element, token)))
}

class FakeElement {
  constructor(tag, ownerDocument) {
    this.nodeType = 1
    this.tagName = tag.toUpperCase()
    this.ownerDocument = ownerDocument
    this.parentNode = null
    this.childNodes = []
    this._attributes = new Map()
  }

  getAttribute(name) {
    return this._attributes.has(name) ? this._attributes.get(name) : null
  }

  setAttribute(name, value) {
    const next = String(value)
    this._attributes.set(name, next)
    this.ownerDocument._recordWrite(name)
    this.ownerDocument._mutation({ type: 'attributes', target: this, attributeName: name })
  }

  removeAttribute(name) {
    if (!this._attributes.delete(name)) return
    this.ownerDocument._recordWrite(name)
    this.ownerDocument._mutation({ type: 'attributes', target: this, attributeName: name })
  }

  hasAttribute(name) {
    return this._attributes.has(name)
  }

  get tabIndex() {
    const raw = this.getAttribute('tabindex')
    if (raw !== null) return Number(raw)
    return ['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(this.tagName) ? 0 : -1
  }

  set tabIndex(value) {
    this.setAttribute('tabindex', String(value))
  }

  get isConnected() {
    let node = this
    while (node.parentNode) node = node.parentNode
    return node === this.ownerDocument
  }

  matches(selector) {
    return matches(this, selector)
  }

  closest(selector) {
    let node = this
    while (node && node.nodeType === 1) {
      if (node.matches(selector)) return node
      node = node.parentNode
    }
    return null
  }

  querySelectorAll(selector) {
    const found = []
    const visit = (node) => {
      for (const child of node.childNodes) {
        if (matches(child, selector)) found.push(child)
        visit(child)
      }
    }
    visit(this)
    return found
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null
  }

  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child)
    child.parentNode = this
    this.childNodes.push(child)
    this.ownerDocument._mutation({ type: 'childList', target: this, addedNodes: [child], removedNodes: [] })
    return child
  }

  removeChild(child) {
    const index = this.childNodes.indexOf(child)
    if (index < 0) return child
    this.childNodes.splice(index, 1)
    child.parentNode = null
    this.ownerDocument._mutation({ type: 'childList', target: this, addedNodes: [], removedNodes: [child] })
    return child
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this)
  }

  contains(node) {
    for (let current = node; current; current = current.parentNode) {
      if (current === this) return true
    }
    return false
  }

  focus() {
    this.ownerDocument.activeElement = this
  }

  click() {
    this.clicked = (this.clicked || 0) + 1
  }
}

class FakeMutationObserver {
  constructor(callback) {
    this.callback = callback
    this.root = null
    this.options = null
  }

  observe(root, options) {
    this.root = root
    this.options = options
    this.root.ownerDocument._observers.add(this)
    this.root.ownerDocument._pending = []
  }

  disconnect() {
    this.root?.ownerDocument._observers.delete(this)
    this.root = null
  }
}

class FakeDocument {
  constructor() {
    this.nodeType = 9
    this.parentNode = null
    this.body = new FakeElement('body', this)
    this.body.parentNode = this
    this.activeElement = null
    this._listeners = new Map()
    this._observers = new Set()
    this._pending = []
    this._scheduled = false
    this._writes = []
  }

  querySelectorAll(selector) {
    return this.body.querySelectorAll(selector)
  }

  querySelector(selector) {
    return this.body.querySelector(selector)
  }

  getElementById(id) {
    return this.body.querySelectorAll('[id]').find((element) => element.getAttribute('id') === id) || null
  }

  addEventListener(type, handler) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set())
    this._listeners.get(type).add(handler)
  }

  removeEventListener(type, handler) {
    this._listeners.get(type)?.delete(handler)
  }

  dispatch(event) {
    for (const handler of this._listeners.get(event.type) || []) handler(event)
  }

  _recordWrite(name) {
    this._writes.push(name)
  }

  _mutation(record) {
    this._pending.push(record)
    if (this._scheduled) return
    this._scheduled = true
    queueMicrotask(() => {
      this._scheduled = false
      const pending = this._pending
      this._pending = []
      for (const observer of Array.from(this._observers)) {
        if (!observer.root) continue
        const records = pending.filter((item) => {
          if (!observer.root.contains(item.target)) return false
          if (item.type === 'attributes') {
            if (!observer.options.attributes) return false
            const filter = observer.options.attributeFilter
            return !filter || filter.includes(item.attributeName)
          }
          return Boolean(observer.options.childList)
        })
        if (records.length) observer.callback(records, observer)
      }
    })
  }
}

function setupDom() {
  const document = new FakeDocument()
  const previous = { document: globalThis.document, MutationObserver: globalThis.MutationObserver }
  globalThis.document = document
  globalThis.MutationObserver = FakeMutationObserver
  return {
    document,
    async flush() {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await new Promise((resolve) => setTimeout(resolve, 0))
    },
    restore() {
      globalThis.document = previous.document
      globalThis.MutationObserver = previous.MutationObserver
    }
  }
}

function node(document, tag, attributes = {}, children = []) {
  const element = new FakeElement(tag, document)
  for (const [name, value] of Object.entries(attributes)) {
    if (value === true) element.setAttribute(name, '')
    else if (value !== false && value !== null && value !== undefined) element.setAttribute(name, String(value))
  }
  for (const child of children) element.appendChild(child)
  return element
}

function tab(document, label, selected = false) {
  return node(document, 'button', {
    type: 'button',
    role: 'tab',
    'aria-selected': selected ? 'true' : 'false',
    'data-active': selected ? 'true' : 'false'
  }, [])
}

function select(tabs, next) {
  for (const item of tabs) {
    const active = item === next
    item.setAttribute('aria-selected', active ? 'true' : 'false')
    item.setAttribute('data-active', active ? 'true' : 'false')
  }
}

function managedWrites(document) {
  return document._writes.filter((name) => MANAGED.includes(name))
}

test('detail tabs share the body, keep keyboard behavior, and clean up', async () => {
  const env = setupDom()
  try {
    const { document } = env
    const content = tab(document, '内容', true)
    const minutes = tab(document, '纪要')
    const list = node(document, 'div', { class: 'mc-detail-tabs', role: 'tablist' }, [content, minutes])
    const body = node(document, 'div', { class: 'mc-detail-body' }, [node(document, 'button')])
    const root = node(document, 'div', { class: 'mc-detail' }, [list, body])
    document.body.appendChild(root)
    const dispose = installRovingTabs()
    await env.flush()

    assert.ok(content.getAttribute('id'))
    assert.ok(minutes.getAttribute('id'))
    assert.notEqual(content.getAttribute('id'), minutes.getAttribute('id'))
    assert.equal(content.getAttribute('aria-controls'), body.getAttribute('id'))
    assert.equal(minutes.getAttribute('aria-controls'), body.getAttribute('id'))
    assert.equal(body.getAttribute('role'), 'tabpanel')
    assert.equal(body.getAttribute('aria-labelledby'), content.getAttribute('id'))
    assert.equal(body.getAttribute('tabindex'), null)
    assert.equal(content.getAttribute('tabindex'), '0')
    assert.equal(minutes.getAttribute('tabindex'), '-1')

    content.setAttribute('aria-selected', 'false')
    content.setAttribute('data-active', 'false')
    minutes.setAttribute('aria-selected', 'true')
    minutes.setAttribute('data-active', 'true')
    await env.flush()
    assert.equal(body.getAttribute('aria-labelledby'), minutes.getAttribute('id'))
    assert.equal(minutes.getAttribute('tabindex'), '0')
    assert.equal(content.getAttribute('tabindex'), '-1')

    document._writes = []
    body.appendChild(node(document, 'span'))
    await env.flush()
    assert.deepEqual(managedWrites(document), [])

    let prevented = false
    let stopped = false
    document.dispatch({
      type: 'keydown',
      key: 'ArrowRight',
      target: content,
      preventDefault() { prevented = true },
      stopPropagation() { stopped = true }
    })
    assert.equal(prevented, true)
    assert.equal(stopped, true)
    assert.equal(document.activeElement, minutes)
    assert.equal(minutes.clicked, 1)
    for (const key of ['Enter', ' ']) {
      let handled = false
      document.dispatch({
        type: 'keydown',
        key,
        target: minutes,
        preventDefault() { handled = true },
        stopPropagation() {}
      })
      assert.equal(handled, false)
    }

    dispose()
    assert.equal(content.getAttribute('id'), null)
    assert.equal(minutes.getAttribute('id'), null)
    assert.equal(content.getAttribute('aria-controls'), null)
    assert.equal(minutes.getAttribute('aria-controls'), null)
    assert.equal(body.getAttribute('role'), null)
    assert.equal(body.getAttribute('aria-labelledby'), null)
    assert.equal(body.getAttribute('tabindex'), null)
    assert.equal(content.getAttribute('tabindex'), null)
    assert.equal(minutes.getAttribute('tabindex'), null)
  } finally {
    env.restore()
  }
})

test('settings panes are paired by visibility, not by DOM order', async () => {
  const env = setupDom()
  try {
    const { document } = env
    const order = ['models', 'account', 'capture', 'feishu', 'libraries', 'backup', 'about']
    const paneOrder = ['models', 'account', 'libraries', 'capture', 'backup', 'feishu', 'about']
    const tabs = new Map(order.map((id) => [id, tab(document, id, id === 'models')]))
    const panes = new Map(paneOrder.map((id) => [id, node(document, 'div', { class: 'mc-settings-pane', hidden: id !== 'models' }, [node(document, 'button')])]))
    const list = node(document, 'nav', { class: 'mc-settings-tabs', role: 'tablist' }, order.map((id) => tabs.get(id)))
    const shell = node(document, 'div', { class: 'mc-settings-shell' }, [list, ...paneOrder.map((id) => panes.get(id))])
    document.body.appendChild(shell)
    const dispose = installRovingTabs()
    await env.flush()

    assert.equal(tabs.get('models').getAttribute('aria-controls'), panes.get('models').getAttribute('id'))
    assert.equal(panes.get('models').getAttribute('role'), 'tabpanel')
    assert.equal(panes.get('models').getAttribute('aria-labelledby'), tabs.get('models').getAttribute('id'))
    assert.equal(panes.get('models').getAttribute('tabindex'), null)
    for (const id of order.slice(1)) {
      assert.equal(tabs.get(id).getAttribute('aria-controls'), null, `${id} must not be guessed`)
      assert.equal(panes.get(id).getAttribute('role'), null, `${id} pane must not be guessed`)
    }

    select([...tabs.values()], tabs.get('capture'))
    panes.get('models').setAttribute('hidden', '')
    panes.get('capture').removeAttribute('hidden')
    await env.flush()

    assert.equal(tabs.get('capture').getAttribute('aria-controls'), panes.get('capture').getAttribute('id'))
    assert.equal(panes.get('capture').getAttribute('role'), 'tabpanel')
    assert.equal(panes.get('capture').getAttribute('aria-labelledby'), tabs.get('capture').getAttribute('id'))
    assert.equal(panes.get('capture').getAttribute('tabindex'), null)
    assert.equal(panes.get('models').getAttribute('role'), 'tabpanel')
    assert.equal(tabs.get('capture').getAttribute('aria-controls') === panes.get('libraries').getAttribute('id'), false)

    dispose()
    for (const id of ['models', 'capture']) {
      assert.equal(tabs.get(id).getAttribute('aria-controls'), null)
      assert.equal(tabs.get(id).getAttribute('id'), null)
      assert.equal(panes.get(id).getAttribute('role'), null)
      assert.equal(panes.get(id).getAttribute('aria-labelledby'), null)
      assert.equal(panes.get(id).getAttribute('tabindex'), null)
    }
    assert.equal(panes.get('models').hasAttribute('hidden'), true)
    assert.equal(panes.get('capture').hasAttribute('hidden'), false)
  } finally {
    env.restore()
  }
})

test('home view tabs and filter chips follow lazily mounted feed/scatter regions', async () => {
  const env = setupDom()
  try {
    const { document } = env
    const feed = tab(document, '信息流', true)
    const scatter = tab(document, '散落')
    const seg = node(document, 'div', { class: 'mc-home-seg', role: 'tablist' }, [feed, scatter])
    const all = tab(document, '全部', true)
    const live = tab(document, '直播')
    const chips = node(document, 'div', { class: 'mc-home-chips', role: 'tablist' }, [all, live])
    const dock = node(document, 'div', { class: 'mc-home-dock' }, [seg, chips])
    const scroll = node(document, 'div', { class: 'mc-home-scroll' }, [node(document, 'input')])
    const home = node(document, 'div', { class: 'mc-home' }, [scroll, dock])
    document.body.appendChild(home)
    const dispose = installRovingTabs()
    await env.flush()

    assert.equal(feed.getAttribute('aria-controls'), scroll.getAttribute('id'))
    assert.equal(scatter.getAttribute('aria-controls'), null)
    assert.equal(scroll.getAttribute('role'), 'tabpanel')
    assert.equal(scroll.getAttribute('aria-labelledby'), feed.getAttribute('id'))
    assert.equal(scroll.getAttribute('tabindex'), null)
    assert.equal(all.getAttribute('aria-controls'), null)
    assert.equal(live.getAttribute('aria-controls'), null)

    const wall = node(document, 'div', { class: 'mc-home-wall' }, [node(document, 'button')])
    scroll.appendChild(wall)
    await env.flush()
    assert.equal(all.getAttribute('aria-controls'), wall.getAttribute('id'))
    assert.equal(live.getAttribute('aria-controls'), wall.getAttribute('id'))
    assert.equal(wall.getAttribute('role'), 'tabpanel')
    assert.equal(wall.getAttribute('aria-labelledby'), all.getAttribute('id'))
    assert.equal(wall.getAttribute('tabindex'), null)

    select([feed, scatter], scatter)
    scroll.remove()
    const world = node(document, 'div', { class: 'mc-scatter-world' }, [node(document, 'button')])
    const canvas = node(document, 'div', { class: 'mc-scatter' }, [world])
    home.appendChild(canvas)
    await env.flush()

    assert.equal(scatter.getAttribute('aria-controls'), canvas.getAttribute('id'))
    assert.equal(feed.getAttribute('aria-controls'), null)
    assert.equal(canvas.getAttribute('role'), 'tabpanel')
    assert.equal(canvas.getAttribute('aria-labelledby'), scatter.getAttribute('id'))
    assert.equal(canvas.getAttribute('tabindex'), null)
    assert.equal(all.getAttribute('aria-controls'), world.getAttribute('id'))
    assert.equal(live.getAttribute('aria-controls'), world.getAttribute('id'))
    assert.equal(world.getAttribute('role'), 'tabpanel')
    assert.equal(world.getAttribute('aria-labelledby'), all.getAttribute('id'))
    assert.equal(world.getAttribute('tabindex'), null)
    assert.equal(scroll.getAttribute('role'), null)
    assert.equal(wall.getAttribute('role'), null)

    select([all, live], live)
    await env.flush()
    assert.equal(world.getAttribute('aria-labelledby'), live.getAttribute('id'))

    dispose()
    assert.equal(feed.getAttribute('id'), null)
    assert.equal(all.getAttribute('id'), null)
    assert.equal(canvas.getAttribute('role'), null)
    assert.equal(world.getAttribute('role'), null)
    assert.equal(all.getAttribute('aria-controls'), null)
  } finally {
    env.restore()
  }
})

test('records filter keeps the group role and aria-label and only adds controls', async () => {
  const env = setupDom()
  try {
    const { document } = env
    const all = tab(document, '全部', true)
    const live = tab(document, '直播')
    const filters = node(document, 'div', { class: 'mc-filters', role: 'tablist' }, [all, live])
    const list = node(document, 'div', { class: 'mc-list', role: 'group', 'aria-label': '记录列表' })
    const workspace = node(document, 'div', { class: 'mc-workspace' }, [filters, list])
    document.body.appendChild(workspace)
    const dispose = installRovingTabs()
    await env.flush()

    assert.equal(all.getAttribute('aria-controls'), list.getAttribute('id'))
    assert.equal(live.getAttribute('aria-controls'), list.getAttribute('id'))
    assert.equal(list.getAttribute('role'), 'group')
    assert.equal(list.getAttribute('aria-labelledby'), null)
    assert.equal(list.getAttribute('aria-label'), '记录列表')
    assert.equal(list.getAttribute('tabindex'), null)

    select([all, live], live)
    await env.flush()
    assert.equal(list.getAttribute('role'), 'group')
    assert.equal(list.getAttribute('aria-labelledby'), null)
    assert.equal(list.getAttribute('tabindex'), null)

    dispose()
    assert.equal(list.getAttribute('role'), 'group')
    assert.equal(list.getAttribute('aria-label'), '记录列表')
    assert.equal(list.getAttribute('id'), null)
    assert.equal(list.getAttribute('tabindex'), null)
    assert.equal(list.getAttribute('aria-labelledby'), null)
    assert.equal(all.getAttribute('aria-controls'), null)
  } finally {
    env.restore()
  }
})

test('business-owned ids, tabindex and labels are never overwritten or removed', async () => {
  const env = setupDom()
  try {
    const { document } = env
    const first = node(document, 'button', { id: 'biz-tab', role: 'tab', 'aria-selected': 'true' })
    const second = tab(document, 'second')
    const list = node(document, 'div', { class: 'mc-new-tabs', role: 'tablist' }, [first, second])
    const body = node(document, 'div', { class: 'mc-new-body', id: 'biz-panel', role: 'region', 'aria-labelledby': 'biz-label', tabindex: '-1' })
    const modal = node(document, 'div', { class: 'mc-new-modal' }, [list, body])
    document.body.appendChild(modal)
    const dispose = installRovingTabs()
    await env.flush()

    assert.equal(first.getAttribute('id'), 'biz-tab')
    assert.equal(body.getAttribute('id'), 'biz-panel')
    assert.equal(first.getAttribute('aria-controls'), 'biz-panel')
    assert.equal(second.getAttribute('aria-controls'), 'biz-panel')
    assert.equal(body.getAttribute('aria-labelledby'), 'biz-label')
    assert.equal(body.getAttribute('tabindex'), '-1')

    dispose()
    assert.equal(first.getAttribute('id'), 'biz-tab')
    assert.equal(body.getAttribute('id'), 'biz-panel')
    assert.equal(body.getAttribute('aria-labelledby'), 'biz-label')
    assert.equal(body.getAttribute('tabindex'), '-1')
    assert.equal(body.getAttribute('role'), 'region')
    assert.equal(first.getAttribute('aria-controls'), null)
    assert.equal(second.getAttribute('aria-controls'), null)
  } finally {
    env.restore()
  }
})

test('removing a tablist restores a shared panel that stays mounted', async () => {
  const env = setupDom()
  try {
    const { document } = env
    const all = tab(document, '全部', true)
    const live = tab(document, '直播')
    const filters = node(document, 'div', { class: 'mc-filters', role: 'tablist' }, [all, live])
    const list = node(document, 'div', { class: 'mc-list', role: 'group' })
    const workspace = node(document, 'div', { class: 'mc-workspace' }, [filters, list])
    document.body.appendChild(workspace)
    const dispose = installRovingTabs()
    await env.flush()
    assert.equal(list.getAttribute('role'), 'group')
    assert.equal(all.getAttribute('aria-controls'), list.getAttribute('id'))

    filters.remove()
    await env.flush()
    assert.equal(list.getAttribute('role'), 'group')
    assert.equal(list.getAttribute('id'), null)
    assert.equal(list.getAttribute('tabindex'), null)
    assert.equal(list.getAttribute('aria-labelledby'), null)
    assert.equal(all.getAttribute('aria-controls'), null)
    assert.equal(all.getAttribute('tabindex'), null)
    dispose()
  } finally {
    env.restore()
  }
})

test('inspector panel replacement moves the association to the newly selected tab', async () => {
  const env = setupDom()
  try {
    const { document } = env
    const quotes = tab(document, '金句', true)
    const info = tab(document, '信息')
    const shots = tab(document, '截图')
    const tabs = node(document, 'div', { class: 'mc-inspector-tabs', role: 'tablist' }, [quotes, info, shots])
    let body = node(document, 'div', { class: 'mc-inspector-body' }, [node(document, 'button')])
    const inspector = node(document, 'aside', { class: 'mc-inspector' }, [tabs, body])
    document.body.appendChild(inspector)
    const dispose = installRovingTabs()
    await env.flush()

    assert.equal(quotes.getAttribute('aria-controls'), body.getAttribute('id'))
    assert.equal(info.getAttribute('aria-controls'), null)
    assert.equal(shots.getAttribute('aria-controls'), null)
    assert.equal(body.getAttribute('role'), 'tabpanel')
    assert.equal(body.getAttribute('aria-labelledby'), quotes.getAttribute('id'))
    assert.equal(body.getAttribute('tabindex'), null)

    const oldBody = body
    oldBody.remove()
    body = node(document, 'div', { class: 'mc-inspector-body' }, [node(document, 'button')])
    inspector.appendChild(body)
    select([quotes, info, shots], info)
    await env.flush()

    assert.equal(quotes.getAttribute('aria-controls'), null)
    assert.equal(info.getAttribute('aria-controls'), body.getAttribute('id'))
    assert.equal(shots.getAttribute('aria-controls'), null)
    assert.equal(body.getAttribute('role'), 'tabpanel')
    assert.equal(body.getAttribute('aria-labelledby'), info.getAttribute('id'))
    assert.equal(body.getAttribute('tabindex'), null)
    assert.equal(oldBody.getAttribute('role'), null)
    assert.equal(oldBody.getAttribute('id'), null)
    assert.equal(oldBody.getAttribute('aria-labelledby'), null)
    assert.equal(oldBody.getAttribute('tabindex'), null)

    dispose()
    assert.equal(body.getAttribute('role'), null)
    assert.equal(info.getAttribute('aria-controls'), null)
  } finally {
    env.restore()
  }
})

test('tabpanel semantics respect existing aria-label and add tabindex only without focusable descendants', async () => {
  const env = setupDom()
  try {
    const { document } = env
    const content = tab(document, '内容', true)
    const list = node(document, 'div', { class: 'mc-detail-tabs', role: 'tablist' }, [content])
    // Synthetic empty panel state: real detail bodies contain focusable
    // children (covered above) and therefore must not receive tabindex=0.
    // An empty role may be filled in; aria-label is business-owned and must win.
    const body = node(document, 'div', { class: 'mc-detail-body', role: '', 'aria-label': '内容区域' })
    const root = node(document, 'div', { class: 'mc-detail' }, [list, body])
    document.body.appendChild(root)
    const dispose = installRovingTabs()
    await env.flush()

    assert.equal(content.getAttribute('aria-controls'), body.getAttribute('id'))
    assert.equal(body.getAttribute('role'), 'tabpanel')
    assert.equal(body.getAttribute('aria-label'), '内容区域')
    assert.equal(body.getAttribute('aria-labelledby'), null)
    assert.equal(body.getAttribute('tabindex'), '0')

    const button = node(document, 'button')
    body.appendChild(button)
    await env.flush()
    assert.equal(body.getAttribute('tabindex'), null)
    assert.equal(body.getAttribute('role'), 'tabpanel')
    assert.equal(body.getAttribute('aria-labelledby'), null)
    assert.equal(content.getAttribute('aria-controls'), body.getAttribute('id'))

    button.remove()
    await env.flush()
    assert.equal(body.getAttribute('tabindex'), '0')

    dispose()
    assert.equal(body.getAttribute('role'), '')
    assert.equal(body.getAttribute('aria-label'), '内容区域')
    assert.equal(body.getAttribute('aria-labelledby'), null)
    assert.equal(body.getAttribute('tabindex'), null)
  } finally {
    env.restore()
  }
})

test('search scope group and unknown tablists do not receive tabpanel guesses', async () => {
  const env = setupDom()
  try {
    const { document } = env
    const chip = node(document, 'button', { type: 'button', 'aria-pressed': 'true', tabindex: '0' })
    const filters = node(document, 'div', { class: 'mc-ui-search-filters', role: 'group' }, [chip])
    const results = node(document, 'div', { class: 'mc-ui-search-results' })
    const search = node(document, 'div', {}, [filters, results])
    const unknownTabs = [tab(document, 'one', true), tab(document, 'two')]
    const unknown = node(document, 'div', { class: 'mc-unknown-tabs', role: 'tablist' }, unknownTabs)
    document.body.appendChild(search)
    document.body.appendChild(unknown)
    const dispose = installRovingTabs()
    await env.flush()

    assert.equal(filters.getAttribute('role'), 'group')
    assert.equal(chip.getAttribute('id'), null)
    assert.equal(chip.getAttribute('aria-controls'), null)
    assert.equal(results.getAttribute('role'), null)
    assert.equal(results.getAttribute('id'), null)
    assert.equal(unknownTabs[0].getAttribute('id'), null)
    assert.equal(unknownTabs[0].getAttribute('aria-controls'), null)
    assert.equal(unknownTabs[0].getAttribute('tabindex'), '0')
    assert.equal(unknownTabs[1].getAttribute('tabindex'), '-1')

    dispose()
    assert.equal(unknownTabs[0].getAttribute('tabindex'), null)
    assert.equal(unknownTabs[1].getAttribute('tabindex'), null)
    assert.equal(chip.getAttribute('tabindex'), '0')
  } finally {
    env.restore()
  }
})
