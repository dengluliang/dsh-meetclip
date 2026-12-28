// One owner for tablist semantics across the plugin. Every business view keeps
// its existing onClick state updates; this module adds roving tabindex,
// Left/Right/Home/End and the tab <-> tabpanel relationships those views do
// not carry in their own markup.
//
// Panel relationships are deliberately rule-based. A tablist whose panels
// cannot be identified from the rendered DOM is left alone instead of guessing
// from index (Settings' pane order differs from its tab order, for example).
// Panel semantics are conservative: an existing role, aria-label, tabindex or
// aria-labelledby belongs to business markup and is never overwritten.

const TAB_SELECTOR = '[role="tab"]'
const TABLIST_SELECTOR = '[role="tablist"]'

// `single`: every tab controls the same, persistently rendered region (filters
// and dialogs whose body swaps in place).
// `view`: the selected tab owns one of several lazily mounted view regions.
// `settings`: panes stay mounted but are matched to tabs by observing which
// pane React un-hides when a tab becomes selected; no index/order assumptions.
const PANEL_RULES = [
  { selector: '.mc-settings-tabs', kind: 'settings', scope: '.mc-settings-shell' },
  { selector: '.mc-detail-tabs', kind: 'single', scope: '.mc-detail', panels: '.mc-detail-body' },
  { selector: '.mc-home-seg', kind: 'view', scope: '.mc-home', panels: '.mc-home-scroll, .mc-scatter' },
  { selector: '.mc-home-chips', kind: 'single', scope: '.mc-home', panels: '.mc-home-wall, .mc-scatter-world' },
  { selector: '.mc-filters', kind: 'single', scope: '.mc-workspace', panels: '.mc-list' },
  { selector: '.mc-new-tabs', kind: 'single', scope: '.mc-new-modal', panels: '.mc-new-body' },
  { selector: '.mc-inspector-tabs', kind: 'view', scope: '.mc-inspector', panels: '.mc-inspector-body' }
]

function tabsOf(list) {
  return Array.from(list.querySelectorAll(TAB_SELECTOR)).filter((tab) => tab.closest(TABLIST_SELECTOR) === list)
}

function selectedTab(tabs) {
  return tabs.find((tab) => tab.getAttribute('aria-selected') === 'true' || tab.getAttribute('data-active') === 'true')
    || tabs.find((tab) => tab.tabIndex === 0)
    || tabs[0]
}

function explicitSelectedTab(tabs) {
  const active = tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true' || tab.getAttribute('data-active') === 'true')
  return active.length === 1 ? active[0] : null
}

function ruleFor(list) {
  if (typeof list.matches !== 'function') return null
  return PANEL_RULES.find((rule) => list.matches(rule.selector)) || null
}

// Elements that make a panel reachable without the panel itself being a tab
// stop. The selector intentionally errs on the inclusive side (disabled or
// hidden descendants still count): skipping tabindex=0 is always safe.
const FOCUSABLE_SELECTOR = [
  'a[href]', 'area[href]', 'button', 'input', 'select', 'textarea', 'summary',
  'iframe', 'audio[controls]', 'video[controls]',
  '[tabindex]', '[role="button"]', '[role="link"]', '[role="checkbox"]', '[role="radio"]',
  '[role="switch"]', '[role="slider"]', '[role="textbox"]', '[role="combobox"]',
  '[role="tab"]', '[role="menuitem"]', '[role="option"]'
].join(', ')

function hasFocusableDescendant(panel) {
  if (panel.querySelector(FOCUSABLE_SELECTOR)) return true
  for (const node of panel.querySelectorAll('[contenteditable]')) {
    if (node.getAttribute('contenteditable') !== 'false') return true
  }
  return false
}

// Attribute ownership. Only attributes this module wrote are ever restored or
// removed; attributes owned by business markup are left untouched.
function setOwned(ownership, state, element, name, value, options = null) {
  let records = ownership.get(element)
  let record = records?.get(name)
  const current = element.getAttribute(name)
  if (record) {
    if (current === record.value) {
      if (current !== value) {
        element.setAttribute(name, value)
        record.value = value
      }
      return value
    }
    // Someone rewrote the attribute after us; hand ownership back to them.
    records.delete(name)
    if (!records.size) {
      ownership.delete(element)
      records = null
    }
    record = null
  }
  if (current === value) return value
  if (current !== null && !(options?.allowEmpty && current === '')) return current
  if (!records) {
    records = new Map()
    ownership.set(element, records)
  }
  element.setAttribute(name, value)
  records.set(name, { original: current, value, owner: state })
  return value
}

function releaseOwnedAttr(ownership, element, name, state = null) {
  const records = ownership.get(element)
  const record = records?.get(name)
  if (!record || (state && record.owner !== state)) return
  if (element.getAttribute(name) === record.value) {
    if (record.original === null) element.removeAttribute(name)
    else element.setAttribute(name, record.original)
  }
  records.delete(name)
  if (!records.size) ownership.delete(element)
}

function releaseOwned(ownership, element, state = null) {
  const records = ownership.get(element)
  if (!records) return
  for (const name of Array.from(records.keys())) releaseOwnedAttr(ownership, element, name, state)
}

function ensureId(ownership, state, element, prefix, counter) {
  const records = ownership.get(element)
  const record = records?.get('id')
  const current = element.getAttribute('id')
  if (record && current === record.value) return current
  if (record) {
    records.delete('id')
    if (!records.size) ownership.delete(element)
  }
  if (current) return current
  let id = ''
  do {
    id = `${prefix}-${++counter.value}`
  } while (document.getElementById(id))
  setOwned(ownership, state, element, 'id', id)
  return id
}

function createState(list) {
  return {
    list,
    pairs: new Map(),
    tabStops: new Map(),
    tabs: new Set(),
    panels: new Set()
  }
}

function syncRoving(state, tabs, selected) {
  const current = new Set(tabs)
  for (const [tab, record] of Array.from(state.tabStops)) {
    if (current.has(tab)) continue
    if (tab.getAttribute('tabindex') === record.value) {
      if (record.original === null) tab.removeAttribute('tabindex')
      else tab.setAttribute('tabindex', record.original)
    }
    state.tabStops.delete(tab)
  }
  for (const tab of tabs) {
    if (!state.tabStops.has(tab)) {
      state.tabStops.set(tab, { original: tab.getAttribute('tabindex'), value: null })
    }
    const record = state.tabStops.get(tab)
    const value = tab === selected ? '0' : '-1'
    if (tab.getAttribute('tabindex') !== value) tab.setAttribute('tabindex', value)
    record.value = value
  }
}

function desiredFor(list, rule, tabs, state, selected) {
  const tabPanels = new Map()
  const panelLabels = new Map()
  if (!tabs.length) return { tabPanels, panelLabels }
  const scope = list.closest(rule.scope)
  if (!scope) return { tabPanels, panelLabels }

  if (rule.kind === 'settings') {
    const panes = Array.from(scope.querySelectorAll('.mc-settings-pane'))
    const tabSet = new Set(tabs)
    const paneSet = new Set(panes)
    for (const [tab, pane] of Array.from(state.pairs)) {
      if (!tabSet.has(tab) || !paneSet.has(pane)) state.pairs.delete(tab)
    }
    const active = explicitSelectedTab(tabs)
    if (active && panes.length) {
      const visible = panes.filter((pane) => !pane.hasAttribute('hidden'))
      if (visible.length === 1) {
        const pane = visible[0]
        for (const [tab, bound] of Array.from(state.pairs)) {
          if (bound === pane && tab !== active) state.pairs.delete(tab)
        }
        state.pairs.set(active, pane)
      }
    }
    for (const [tab, pane] of state.pairs) {
      tabPanels.set(tab, pane)
      panelLabels.set(pane, tab)
    }
    return { tabPanels, panelLabels }
  }

  const panels = Array.from(scope.querySelectorAll(rule.panels))
  if (panels.length !== 1) return { tabPanels, panelLabels }
  if (rule.kind === 'view') {
    const active = explicitSelectedTab(tabs)
    if (!active) return { tabPanels, panelLabels }
    tabPanels.set(active, panels[0])
    panelLabels.set(panels[0], active)
    return { tabPanels, panelLabels }
  }
  const label = selected || tabs[0]
  for (const tab of tabs) tabPanels.set(tab, panels[0])
  panelLabels.set(panels[0], label)
  return { tabPanels, panelLabels }
}

function syncA11y(ownership, state, tabs, desired, rule, counter) {
  if (!rule) {
    for (const tab of state.tabs) releaseOwned(ownership, tab, state)
    state.tabs.clear()
    for (const panel of state.panels) releaseOwned(ownership, panel, state)
    state.panels.clear()
    return
  }

  const current = new Set(tabs)
  for (const tab of Array.from(state.tabs)) {
    if (current.has(tab)) continue
    releaseOwned(ownership, tab, state)
    state.tabs.delete(tab)
  }
  for (const tab of tabs) {
    ensureId(ownership, state, tab, 'mc-tab', counter)
    state.tabs.add(tab)
    const panel = desired.tabPanels.get(tab)
    if (panel) {
      const panelId = ensureId(ownership, state, panel, 'mc-tabpanel', counter)
      setOwned(ownership, state, tab, 'aria-controls', panelId)
    } else {
      releaseOwnedAttr(ownership, tab, 'aria-controls', state)
    }
  }

  for (const panel of Array.from(state.panels)) {
    if (desired.panelLabels.has(panel)) continue
    releaseOwned(ownership, panel, state)
    state.panels.delete(panel)
  }
  for (const [panel, labelTab] of desired.panelLabels) {
    const labelId = ensureId(ownership, state, labelTab, 'mc-tab', counter)
    ensureId(ownership, state, panel, 'mc-tabpanel', counter)
    const role = panel.getAttribute('role')
    const isTabpanel = role === null || role === '' || role === 'tabpanel'
    if (isTabpanel) {
      // Only fill in an empty/missing role; an existing role always wins.
      setOwned(ownership, state, panel, 'role', 'tabpanel', { allowEmpty: true })
      if (panel.hasAttribute('aria-label')) {
        releaseOwnedAttr(ownership, panel, 'aria-labelledby', state)
      } else {
        setOwned(ownership, state, panel, 'aria-labelledby', labelId)
      }
      if (hasFocusableDescendant(panel)) {
        const record = ownership.get(panel)?.get('tabindex')
        if (record?.owner === state) releaseOwnedAttr(ownership, panel, 'tabindex', state)
      } else {
        // setOwned leaves an existing business tabindex alone.
        setOwned(ownership, state, panel, 'tabindex', '0')
      }
    } else {
      // A business region such as the records list's role="group" is not a
      // tabpanel. Keep its role/aria-label and add no tabpanel-only semantics.
      releaseOwnedAttr(ownership, panel, 'role', state)
      releaseOwnedAttr(ownership, panel, 'aria-labelledby', state)
      releaseOwnedAttr(ownership, panel, 'tabindex', state)
    }
    state.panels.add(panel)
  }
}

function handleKeyDown(event) {
  const target = event.target
  if (!target?.closest || target.getAttribute?.('role') !== 'tab') return
  const list = target.closest(TABLIST_SELECTOR)
  if (!list) return
  const tabs = tabsOf(list)
  const index = tabs.indexOf(target)
  if (index < 0) return
  let next = -1
  if (event.key === 'ArrowRight') next = (index + 1) % tabs.length
  else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = tabs.length - 1
  if (next < 0) return
  event.preventDefault()
  event.stopPropagation()
  const tab = tabs[next]
  tab.focus()
  tab.click()
}

export function installRovingTabs() {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return () => {}
  const ownership = new Map()
  const states = new Map()
  const counter = { value: 0 }

  function cleanupState(state) {
    for (const [tab, record] of state.tabStops) {
      if (tab.getAttribute('tabindex') === record.value) {
        if (record.original === null) tab.removeAttribute('tabindex')
        else tab.setAttribute('tabindex', record.original)
      }
    }
    state.tabStops.clear()
    for (const tab of state.tabs) releaseOwned(ownership, tab, state)
    state.tabs.clear()
    for (const panel of state.panels) releaseOwned(ownership, panel, state)
    state.panels.clear()
    state.pairs.clear()
  }

  function syncList(list) {
    let state = states.get(list)
    if (!state) {
      state = createState(list)
      states.set(list, state)
    }
    const tabs = tabsOf(list)
    const selected = selectedTab(tabs)
    syncRoving(state, tabs, selected)
    const rule = ruleFor(list)
    const desired = rule ? desiredFor(list, rule, tabs, state, selected) : null
    syncA11y(ownership, state, tabs, desired, rule, counter)
  }

  function syncAll() {
    for (const list of document.querySelectorAll(TABLIST_SELECTOR)) syncList(list)
  }

  function collectLists(node, lists) {
    if (!node || (node.nodeType !== 1 && node.nodeType !== 11)) return
    if (node.matches?.(TABLIST_SELECTOR)) lists.add(node)
    node.querySelectorAll?.(TABLIST_SELECTOR).forEach((list) => lists.add(list))
  }

  syncAll()
  const observer = new MutationObserver((mutations) => {
    const lists = new Set()
    let childChanged = false
    for (const mutation of mutations) {
      if (mutation.type === 'attributes') {
        const list = mutation.target.closest?.(TABLIST_SELECTOR)
        if (list) lists.add(list)
      } else {
        childChanged = true
        for (const node of mutation.addedNodes) {
          collectLists(node, lists)
          const parent = node.closest?.(TABLIST_SELECTOR)
          if (parent) lists.add(parent)
        }
      }
    }
    // Panels and lazily mounted pane content can change outside a tablist
    // subtree; re-sync every known list for childList mutations.
    if (childChanged) {
      for (const [list, state] of Array.from(states)) {
        if (list.isConnected === false) {
          cleanupState(state)
          states.delete(list)
        } else {
          lists.add(list)
        }
      }
    }
    for (const list of lists) syncList(list)
  })
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-selected', 'data-active']
  })
  document.addEventListener('keydown', handleKeyDown)
  return () => {
    observer.disconnect()
    document.removeEventListener('keydown', handleKeyDown)
    for (const state of states.values()) cleanupState(state)
    states.clear()
    for (const element of Array.from(ownership.keys())) releaseOwned(ownership, element)
  }
}
