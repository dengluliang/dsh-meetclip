import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8')
const css = read('../client-src/interaction/interaction.css')
const index = read('../client-src/interaction/index.jsx')
const menu = read('../client-src/interaction/menu.jsx')
const dialog = read('../client-src/interaction/dialog.jsx')

test('floating layers keep a closed-state exit animation, including submenus', () => {
  for (const [selector, animation] of [
    ['.mc-ui-popover[data-state="closed"]', 'mcuiFadeOut'],
    ['.mc-ui-tooltip[data-state="closed"]', 'mcuiFadeOut'],
    ['.mc-ui-menu[data-state="closed"]', 'mcuiMenuOut']
  ]) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const rule = new RegExp(`${escaped}\\s*\\{[^}]*animation:\\s*${animation}`)
    assert.match(css, rule, `${selector} must play ${animation}`)
  }
  // Radix SubContent waits for animationend; disabling the closed animation
  // makes submenus disappear without an exit and hides the Presence contract.
  assert.doesNotMatch(css, /\.mc-ui-menu--sub\[data-state="closed"\]\s*\{[^}]*animation:\s*none/)
})

test('Tooltip closes when the pointer leaves the window and still unmounts through Presence', () => {
  assert.match(index, /document\.addEventListener\('pointerout', handlePointerOut, true\)/)
  assert.match(index, /if \(event\.relatedTarget == null\) setOpen\(false\)/)
  assert.match(index, /removeEventListener\('pointerout', handlePointerOut, true\)/)
  assert.match(index, /<TooltipPrimitive\.Root open=\{open\} onOpenChange=\{setOpen\}>/)
})

test('legacy context menu restores focus after its closing forceMount unmounts', () => {
  assert.match(menu, /const lastClosedRef = React\.useRef\(null\)/)
  assert.match(menu, /lastClosedRef\.current = previous/)
  assert.match(menu, /setClosing\(\(current\) => \(current\?\.id === previous\.id \? null : current\)\)/)
  assert.match(menu, /requestAnimationFrame\(\(\) => \{[\s\S]*?previous\.anchor\.focus\?\.\(\)/)
  assert.match(menu, /cancelAnimationFrame\(frame\)/)
  // Keep the pre-unmount retries the close path already relied on.
  assert.match(menu, /for \(const delay of \[0, 80, 150\]\)/)
})

test('closing layers are inert and move focus out while their exit animation runs', () => {
  assert.match(dialog, /inert=\{!isOpen\}/)
  assert.match(dialog, /if \(root && active && root\.contains\(active\)\) active\.blur\?\.\(\)/)
  assert.match(menu, /inert=\{!open\}[\s\S]*?className=\{`mc-ui-menu \$\{className\}`\}/)
  assert.match(menu, /<ContextMenu\.Content forceMount=\{!open\} inert=\{!open\}/)
  assert.match(menu, /inert=\{!menu\}/)
  assert.match(menu, /else if \(document\.activeElement\?\.closest\?\.\('\.mc-ui-menu'\)\) document\.activeElement\.blur\(\)/)
  assert.match(index, /inert=\{!open\}[\s\S]*?data-state=\{open \? 'open' : 'closed'\}/)
  assert.match(index, /<TooltipPrimitive\.Content[^>]*inert=\{!open\}/)
  assert.match(index, /floatingRef\.current\.contains\(active\)\) active\.blur\?\.\(\)/)
  assert.match(css, /\.mc-ui-tooltip\[data-state="closed"\]\s*\{[^}]*pointer-events:\s*none/)
})
