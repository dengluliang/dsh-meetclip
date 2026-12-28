import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

const flip = read('client-src/interaction/flip.js')
const home = read('client-src/components/home/HomePage.jsx')
const records = read('client-src/components/RecordsBrowser.jsx')
const detail = read('client-src/components/SessionDetail.jsx')
const pack = read('client-src/components/home/PackOverlay.jsx')
const batch = read('client-src/components/home/BatchOverlay.jsx')
const css = read('client-src/styles.css')

test('useExitRows is a real exit holder: ghosts, inert, timers and cleanup', () => {
  assert.match(flip, /export function useExitRows\(/)
  assert.match(flip, /export function useInertWhileExiting\(/)
  assert.match(flip, /data-mc-leaving/)
  assert.match(flip, /node\.inert = isLeaving/)
  assert.match(flip, /setTimeout\(\(\) => \{/)
  assert.match(flip, /clearTimeout\(timer\)/)
  assert.match(flip, /useEffect\(\(\) => \(\) => \{[\s\S]*?clearTimeout/)
  // Reduced motion and an active View Transition both opt out of ghosts so
  // they neither animate unnecessarily nor stack on top of a snapshot.
  assert.match(flip, /prefersReducedMotion\(\)/)
  assert.match(flip, /:active-view-transition/)
  // FLIP must ignore the absolutely positioned ghosts.
  assert.match(flip, /if \(node\.getAttribute\('data-mc-leaving'\) === 'true'\) continue/)
})

test('HomePage feed wall renders exiting rows and keeps FLIP for the rest', () => {
  assert.match(home, /useExitRows\(wallRef, entries, entryKey/)
  assert.match(home, /const wallRows = wallExit\.rows/)
  assert.match(home, /wallRows\.map\(\(row\) => \{/)
  assert.match(home, /data-exit-id=\{entryKey\(entry\)\}/)
  assert.match(home, /data-mc-leaving=\{row\.leaving \? 'true' : undefined\}/)
  assert.match(home, /data-flip-id=\{row\.leaving \? undefined : entryKey\(entry\)\}/)
  assert.match(home, /<Presence open=\{!error && entries\.length === 0 && wallRows\.length === 0\} duration=\{240\}>/)
  assert.match(home, /filterEmpty=\{Boolean\(data\?\.stats\?\.total\)\}/)
  assert.match(home, /useFlip\(wallRef, entries\.map\(entryKey\)\.join\('\|'\)\)/)
  // Filtering stays synchronous: no page-inert View Transition around pickKind.
  const pick = home.slice(home.indexOf('function pickKind('), home.indexOf('function togglePin('))
  assert.ok(pick.length > 0)
  assert.doesNotMatch(pick, /withViewTransition|startViewTransition/)
})

test('HomePage clipboard suggestion and recording states have real exits', () => {
  assert.match(home, /<Presence open=\{Boolean\(clipboard\.link \|\| clipboard\.batch\)\}/)
  assert.match(home, /function ClipSuggest\(/)
  assert.match(home, /data-state=\{exiting \? 'closed' : 'open'\}/)
  assert.match(home, /className="mc-home-live" data-visible=/)
  assert.match(home, /className="mc-home-status-slot"/)
  assert.match(home, /data-visible=\{active \? 'true' : 'false'\}/)
  assert.match(home, /useInertWhileExiting\(rootRef, exiting\)/)
  assert.match(css, /\.mc-clip-suggest\[data-state='closed'\]/)
  assert.match(css, /@keyframes mc-clip-suggest-out/)
  assert.match(css, /@property --mc-active-bg/)
  assert.match(css, /\.mc-home-live\[data-visible='true'\]/)
  assert.match(css, /\.mc-home-status-slot > \[data-visible='false'\]/)
})

test('HomePage first-load skeleton is a Presence overlay, not an early branch', () => {
  assert.doesNotMatch(home, /if \(loading && !data\) \{\s*return/)
  assert.match(home, /function HomeBoot\(\)/)
  assert.match(home, /<Presence open=\{booting\} duration=\{220\}>/)
  assert.match(home, /className="mc-home-boot" data-state=\{exiting \? 'closed' : 'open'\}/)
  assert.match(css, /\.mc-home-boot\[data-state='closed'\]/)
})

test('empty and error blocks fold out instead of shifting the page abruptly', () => {
  assert.match(home, /function HomeFold\(/)
  assert.match(home, /<Presence open=\{Boolean\(error\)\} duration=\{240\}>/)
  assert.match(home, /<Presence open=\{!error && entries\.length === 0 && wallRows\.length === 0\} duration=\{240\}>/)
  assert.match(detail, /function FoldBlock\(/)
  assert.match(detail, /<Presence open=\{Boolean\(error && detail\)\} duration=\{240\}>/)
  assert.match(detail, /<Presence open=\{hardError\} duration=\{240\}>/)
  assert.match(css, /\.mc-fold\[data-state='closed'\] \{ grid-template-rows: 0fr; opacity: 0; pointer-events: none; \}/)
})

test('RecordsBrowser prefetches before switching detail and keeps focus seek intact', () => {
  assert.match(records, /getCachedSessionDetail, prefetchSessionDetail/)
  assert.match(records, /const \[viewId, setViewId\] = React\.useState\(''\)/)
  assert.match(records, /React\.useLayoutEffect\(\(\) => \{[\s\S]*?prefetchSessionDetail\(selectedId\)\.then/)
  assert.match(records, /key=\{viewId\}/)
  assert.match(records, /focus\.id === selectedId/)
  assert.match(records, /if \(focus\.id !== viewId\) return/)
  assert.match(records, /setAppliedFocus\(focus\.nonce\)\s*consumeRecordFocus\(\)/)
  assert.match(records, /const detailFocus = focus && focus\.id === viewId/)
  // Clicking a row still updates highlight immediately; no View Transition.
  assert.doesNotMatch(records, /startViewTransition|withViewTransition/)
})

test('RecordsBrowser rows, rollback and multi-select bar animate', () => {
  assert.match(records, /useExitRows\(listRef, flat, \(session\) => session\.id/)
  assert.match(records, /data-exit-id=\{session\.id\}/)
  assert.match(records, /displayGroups\.map/)
  assert.match(records, /groupLeaving/)
  assert.match(records, /const \[removingIds, setRemovingIds\] = React\.useState/)
  assert.match(records, /setRemovingIds\(\(current\) => new Set\(\[\.\.\.current, \.\.\.fresh\]\)\)/)
  assert.match(records, /className=\{`mc-multi-bar\$\{selectedIds\.size > 1 \? ' is-on' : ''\}`\}/)
  assert.match(css, /\.mc-multi-bar \{[\s\S]*?grid-template-rows: 0fr/)
  assert.match(css, /\.mc-multi-bar\.is-on \{ grid-template-rows: 1fr/)
  assert.match(css, /\.mc-item\[data-mc-leaving='true'\]/)
})

test('SessionDetail keeps previous detail content and animates skeleton exit', () => {
  assert.match(detail, /<Presence open=\{loading && !detail\} duration=\{180\}>/)
  assert.match(detail, /function DetailSkeleton\(\)/)
  assert.match(detail, /className="mc-detail-loading" data-state=/)
  assert.match(css, /@keyframes mc-detail-skeleton-out/)
})

test('J7 quote bar and D2 find/gap/inspector have exit transitions', () => {
  assert.match(detail, /function QuoteSelectBar\(/)
  assert.match(detail, /<Presence open=\{Boolean\(quoteSelection && quoteBarPos\)\} duration=\{170\}>/)
  assert.match(detail, /<Presence open=\{findOpen\} duration=\{170\}>/)
  assert.match(detail, /<Presence open=\{showGaps\} duration=\{170\}>/)
  assert.match(detail, /useInertWhileExiting\(rootRef, exiting\)/)
  assert.match(detail, /tab === 'content' && \(showInspector \|\| inspectorMounted\) \? <aside className="mc-inspector"/)
  assert.match(css, /\.mc-quote-selectbar\[data-state='closed'\]/)
  assert.match(css, /@keyframes mc-quote-bar-out/)
  assert.match(css, /@keyframes mc-findbar-out/)
  assert.match(css, /@keyframes mc-gap-list-out/)
  assert.match(css, /\.mc-detail-body\[data-inspector='false'\] \.mc-inspector \{\s*display: flex;\s*visibility: hidden;/)
})

test('Pack/Batch overlays use exit rows and the batch size attribute actually matches CSS', () => {
  assert.match(pack, /useExitRows\(gridRef, order, packMemberKey/)
  assert.match(pack, /className="mc-pack-row mc-pack-row-leaving"/)
  assert.match(pack, /data-mc-leaving="true"/)
  assert.match(pack, /leavingHeight/)
  assert.match(batch, /useExitRows\(listRef, members/)
  assert.match(batch, /data-appending': appending \? 'true' : 'false'/)
  assert.match(batch, /className="mc-batch-member mc-batch-member-leaving"/)
  assert.match(css, /\.mc-batch-modal\[data-appending='true'\]/)
  assert.match(css, /\.mc-pack-row\[data-mc-leaving='true'\]/)
  assert.match(css, /\.mc-batch-member\[data-mc-leaving='true'\]/)
  // New transitions consume the shared duration/ease tokens (I2).
  assert.match(css, /\.mc-batch-modal \{ transition: width var\(--mc-dur-base\) var\(--mc-ease\), max-height var\(--mc-dur-base\) var\(--mc-ease\); \}/)
})

test('New motion respects tokens, reduced motion and IME/keyboard contracts', () => {
  assert.match(css, /--mc-dur-fast: 140ms;/)
  assert.match(css, /--mc-dur-base: 220ms;/)
  assert.match(css, /--mc-ease: cubic-bezier\(\.22, \.82, \.24, 1\);/)
  assert.match(css, /\.mc-list-exit|@keyframes mc-list-exit/)
  assert.match(css, /animation: mc-list-exit var\(--mc-dur-fast\) var\(--mc-ease\) both/)
  assert.match(css, /\.mc-clip-suggest \{ animation: mc-clip-suggest-in var\(--mc-dur-base\) var\(--mc-ease\) both; \}/)
  assert.match(css, /prefers-reduced-motion: reduce/)
  // No business-level keydown listener was added.
  for (const [name, source] of [['HomePage', home], ['RecordsBrowser', records], ['SessionDetail', detail], ['PackOverlay', pack], ['BatchOverlay', batch]]) {
    assert.doesNotMatch(source, /addEventListener\(\s*['"](?:keydown|keyup|keypress)['"]/, name)
  }
  // Chinese IME guard in the extracted find bar survives the refactor.
  assert.match(detail, /isComposing \|\| event\.nativeEvent\?\.isComposing \|\| event\.keyCode === 229/)
})

test('Hero Escape respects the CaptureInline busy lock (G3)', () => {
  assert.match(home, /function captureSubmitting\(\)/)
  assert.match(home, /\.mc-capture-inline\[data-busy="true"\]/)
  assert.match(home, /if \(capture && !captureSubmitting\(\)\) closeCapture\(\)/)
  assert.match(home, /function closeCapture\(\) \{\s*if \(captureSubmitting\(\)\) return/)
  // created() closes after a successful submit and must not be blocked.
  const createdBlock = home.slice(home.indexOf('function created('), home.indexOf('async function submit('))
  assert.match(createdBlock, /setCapture\(null\)/)
  assert.doesNotMatch(createdBlock, /captureSubmitting/)
})

test('returning rows replay an entrance even while their ghost DOM node is reused', () => {
  assert.match(flip, /const returning = new Set\(\)/)
  assert.match(flip, /node\.animate\(\[\s*\{ opacity: 0, transform: 'translateY\(-4px\) scale\(\.985\)' \}/)
})
