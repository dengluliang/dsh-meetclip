// One owner for tablist keyboard semantics across the plugin. Every business
// view keeps its existing onClick state updates; this module adds roving
// tabindex plus Left/Right/Home/End without each screen re-implementing it.

function tabsOf(list) {
  return Array.from(list.querySelectorAll('[role="tab"]')).filter((tab) => tab.closest('[role="tablist"]') === list)
}

function selectedTab(tabs) {
  return tabs.find((tab) => tab.getAttribute('aria-selected') === 'true' || tab.getAttribute('data-active') === 'true')
    || tabs.find((tab) => tab.tabIndex === 0)
    || tabs[0]
}

function syncList(list) {
  const tabs = tabsOf(list)
  if (!tabs.length) return
  const selected = selectedTab(tabs)
  for (const tab of tabs) tab.tabIndex = tab === selected ? 0 : -1
}

function syncAll(root = document) {
  for (const list of root.querySelectorAll('[role="tablist"]')) syncList(list)
}

function handleKeyDown(event) {
  const target = event.target
  if (!target?.closest || target.getAttribute?.('role') !== 'tab') return
  const list = target.closest('[role="tablist"]')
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
  syncAll()
  const observer = new MutationObserver((mutations) => {
    const lists = new Set()
    for (const mutation of mutations) {
      if (mutation.type === 'attributes') {
        const list = mutation.target.closest?.('[role="tablist"]')
        if (list) lists.add(list)
      } else {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== 1) continue
          if (node.matches?.('[role="tablist"]')) lists.add(node)
          node.querySelectorAll?.('[role="tablist"]').forEach((list) => lists.add(list))
          const parent = node.closest?.('[role="tablist"]')
          if (parent) lists.add(parent)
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
  }
}
