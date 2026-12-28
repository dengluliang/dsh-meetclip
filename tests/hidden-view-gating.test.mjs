import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')

const panel = read('client-src/components/Panel.jsx')
const home = read('client-src/components/home/HomePage.jsx')
const records = read('client-src/components/RecordsBrowser.jsx')
const detail = read('client-src/components/SessionDetail.jsx')
const capture = read('client-src/components/capture/CaptureInline.jsx')
const clipboard = read('client-src/components/home/useClipboardLink.js')

test('hidden views stay mounted and the panel tells each view whether it is active', () => {
  assert.match(panel, /<div className="mc-view-slot" hidden=\{view !== 'home'\}>/)
  assert.match(panel, /<div className="mc-view-slot" hidden=\{view !== 'library'\}>/)
  const homeSlot = panel.slice(panel.indexOf('hidden={view !== \'home\'}'), panel.indexOf('hidden={view !== \'library\'}'))
  assert.match(homeSlot, /<(?:Memo)?HomePage[\s\S]*?active=\{view === 'home'\}/)
  assert.match(homeSlot, /revision=\{homeRevision\}/)
  const librarySlot = panel.slice(panel.indexOf('hidden={view !== \'library\'}'), panel.indexOf('<Presence open={Boolean(libraryTarget)}>'))
  assert.match(librarySlot, /<(?:Memo)?RecordsBrowser[\s\S]*?active=\{view === 'library'\}/)
  assert.match(librarySlot, /onStatusRefresh=\{(?:\(\) => setRevision|refreshStatus)/)
})

test('all view shortcuts are gated by active and keep their order/guards', () => {
  assert.match(records, /useShortcut\(\(event\) => \{[\s\S]*?\}, \{ order: 20, enabled: active \}\)/)
  assert.match(detail, /useShortcut\(\(event\) => \{[\s\S]*?\}, \{ order: 30, enabled: active \}\)/)
  // CaptureInline keeps the original G3 busy/exiting condition and layers active on top,
  // so a hidden capture panel cannot steal Escape from the visible find bar.
  assert.match(capture, /export function CaptureInline\(\{ t, active = true,/)
  assert.match(capture, /const escapeGuard = \{ enabled: !exiting && !busy, order: 40 \}/)
  assert.match(capture, /useShortcut\(\(event\) => \{[\s\S]*?\}, \{ \.\.\.escapeGuard, enabled: active && escapeGuard\.enabled \}\)/)
  assert.match(capture, /if \(event\.key !== 'Escape' \|\| exiting \|\| busy\) return false/)
  // Exactly one registered shortcut per view file; no new window/document keydown listener.
  for (const [name, source] of [['HomePage', home], ['RecordsBrowser', records], ['SessionDetail', detail], ['CaptureInline', capture]]) {
    assert.doesNotMatch(source, /addEventListener\(\s*['"](?:keydown|keyup|keypress)['"]/, name)
  }
  assert.equal((records.match(/useShortcut\(/g) || []).length, 1)
  assert.equal((detail.match(/useShortcut\(/g) || []).length, 1)
  assert.equal((capture.match(/useShortcut\(/g) || []).length, 1)
})

test('HomePage suspends clipboard, refresh, pagination and paste while inactive', () => {
  assert.match(home, /export function HomePage\(\{ t, active = true, revision = 0,/)
  assert.match(home, /const clipboard = useClipboardLink\(\{\s*enabled: active,\s*paused: Boolean\(confirm\)/)
  assert.match(home, /React\.useEffect\(\(\) => \{\s*if \(active\) load\(true\)\s*\}, \[active, load, revision, localRevision\]\)/)
  assert.match(home, /React\.useEffect\(\(\) => \{\s*if \(!active\) return undefined\s*let cancelled = false\s*stickyNotes\(\)/)
  assert.match(home, /React\.useEffect\(\(\) => \{\s*if \(!active\) return undefined\s*let cancelled = false\s*boardImages\(\)/)
  assert.match(home, /React\.useEffect\(\(\) => \{\s*if \(!active\) return undefined\s*const timer = setInterval\(\(\) => \{\s*if \(document\.visibilityState === 'visible'\) load\(false\)\s*\}, 30000\)[\s\S]*?\}, \[active, load\]\)/)
  assert.match(home, /React\.useEffect\(\(\) => \{\s*if \(!active\) return undefined\s*if \(typeof window === 'undefined' \|\| typeof window\.addEventListener !== 'function'\) return undefined\s*function onPaste/)
  assert.match(home, /\}, \[active\]\)\s*\n\s*async function loadMore\(\)/)
  assert.match(home, /if \(!active \|\| !node \|\| mode !== 'feed' \|\| feedDone \|\| typeof IntersectionObserver === 'undefined'\) return undefined/)
  assert.match(home, /if \(!active \|\| mode !== 'scatter' \|\| feedDone \|\| more \|\| moreError\) return/)
  // The Hero -> CaptureInline chain and the G3 busy lock are still wired.
  assert.match(home, /function Hero\(\{[^)]*active = true \}\)/)
  assert.match(home, /<CaptureInline[\s\S]{0,500}?active=\{active\}/)
  assert.match(home, /<Hero stats=\{data\?\.stats\}[\s\S]{0,500}?active=\{active\}/)
  assert.match(home, /function captureSubmitting\(\)/)
  assert.match(home, /\.mc-capture-inline\[data-busy="true"\]/)
})

test('useClipboardLink does not read or publish from an inactive view, including after await', () => {
  assert.match(clipboard, /const enabledRef = React\.useRef\(enabled\)\s*enabledRef\.current = enabled/)
  assert.match(clipboard, /const pausedRef = React\.useRef\(paused\)\s*pausedRef\.current = paused/)
  assert.match(clipboard, /if \(!enabled \|\| paused\) return/)
  // The ref guard runs before the read, in the readText catch and after a
  // successful read: a scan that started before hiding cannot land in the
  // hidden HomePage.
  assert.equal((clipboard.match(/if \(!enabledRef\.current \|\| pausedRef\.current\) return/g) || []).length, 3)
  assert.match(clipboard, /if \(!enabled\) return undefined\s*scan\(\)\s*const timer = setInterval\(scan, POLL_MS\)/)
  assert.match(clipboard, /if \(document\.visibilityState !== 'visible'\) return/)
})

test('CaptureInline stops its option poll while inactive but keeps busy/exiting intact', () => {
  assert.match(capture, /if \(!active\) return undefined\s*let cancelled = false\s*let timer = null\s*async function load\(\)/)
  assert.match(capture, /\}, \[active\]\)/)
  assert.match(capture, /data-busy=\{busy \? 'true' : 'false'\}/)
  assert.match(capture, /onKeyDown=\{\(event\) => \{[\s\S]*?event\.isComposing \|\| event\.nativeEvent\?\.isComposing \|\| event\.keyCode === 229/)
})

test('RecordsBrowser stops records-bus polling when hidden and restores selection state on return', () => {
  assert.match(records, /export function RecordsBrowser\(\{ t, active = true,/)
  assert.match(records, /React\.useEffect\(\(\) => \{\s*if \(!active\) return undefined\s*const unsubscribe = subscribeRecords\(setRecords\)/)
  assert.match(records, /setRecords\(getRecords\(\)\)\s*refreshRecords\(\)\s*return unsubscribe\s*\}, \[active\]\)/)
  assert.match(records, /if \(!active\) return undefined\s*let cancelled = false\s*async function loadHealth\(\)/)
  assert.match(records, /\}, \[active\]\)/)
  // Local selection / C4 viewId state stays mounted; active only goes down as a prop.
  assert.match(records, /const \[selectedId, setSelectedId\] = React\.useState\(\(\) => localStorage\.getItem\('meetclip\.selected'\)/)
  assert.match(records, /const \[viewId, setViewId\] = React\.useState\(''\)/)
  assert.match(records, /<SessionDetail\s+key=\{viewId\}[\s\S]{0,600}?active=\{active\}/)
  assert.match(records, /const listExit = useExitRows\(listRef, flat, \(session\) => session\.id/)
  assert.match(records, /if \(!recording \|\| !viewActive\) return undefined/)
  assert.match(records, /\}, \[recording, viewActive\]\)/)
})

test('SessionDetail shortcuts, polls, SSE and live probes stop when the view is hidden', () => {
  assert.match(detail, /export function SessionDetail\(\{ sessionId, summary, t, active = true,/)
  assert.match(detail, /const recordActive = Boolean\(detail\?\.recording \|\| detail\?\.processing \|\| detail\?\.queued \|\|/)
  assert.match(detail, /if \(!active \|\| !recordActive\) return undefined\s*const timer = setInterval\(\(\) => \{[\s\S]*?\}, eventsConnected \? 25_000 : 3000\)/)
  assert.match(detail, /if \(!active \|\| !recordActive \|\| !detail\?\.recording \|\| detail\?\.live_hls_path\) return undefined\s*let cancelled = false\s*let inFlight = false\s*const probe/)
  assert.match(detail, /if \(!active \|\| !minutesPending\) return undefined\s*const timer = setInterval\(\(\) => \{\s*if \(document\.visibilityState === 'visible'\) load\(true\)\s*\}, 10_000\)/)
  assert.match(detail, /if \(!active \|\| !recordActive\) return undefined\s*let pending = null\s*let closed = false\s*const cursor/)
  assert.match(detail, /\}, \[active, recordActive, sessionId, load\]\)/)
  // Returning to the view refreshes data once (no media autoplay is involved here).
  assert.match(detail, /if \(active && !viewWasActiveRef\.current\) load\(true\)/)
  assert.match(detail, /viewWasActiveRef\.current = active\s*\}, \[active, load\]\)/)
  assert.match(detail, /if \(pendingSeek === null\) \{\s*pendingSeekAutoplayRef\.current = true\s*return undefined\s*\}/)
  assert.match(detail, /applyMediaSeek\(media, pendingSeek, \{ autoplay: pendingSeekAutoplayRef\.current \}\)/)
  assert.match(detail, /if \(!viewActiveRef\.current\) return\s*const match = findMatches\[findIndex\]/)
})

test('SessionDetail pauses all media on hide, keeps it paused on return and stops HLS/auto-play loops', () => {
  assert.match(detail, /<MediaPane detail=\{detail\}[\s\S]{0,300}?active=\{active\}/)
  assert.match(detail, /function MediaPane\(\{[\s\S]{0,300}?captureTime = 0, active = true,/)
  // The single pause effect covers the mediaRef (VOD <video>/<audio> and live HLS <video>).
  const media = detail.slice(detail.indexOf('function MediaPane('), detail.indexOf('function highlightText('))
  assert.match(media, /const viewHiddenRef = React\.useRef\(false\)\s*React\.useEffect\(\(\) => \{\s*const node = mediaRef\.current/)
  assert.match(media, /if \(viewHiddenRef\.current\) \{\s*userPausedRef\.current = true\s*try \{ if \(node && !node\.paused\) node\.pause\(\) \} catch \{\}\s*\}/)
  assert.match(media, /viewHiddenRef\.current = true\s*userPausedRef\.current = true\s*try \{ if \(node && !node\.paused\) node\.pause\(\) \} catch \{\}/)
  // HLS reconnect effect: disabled while hidden, retry timer cleared by its cleanup, rebuilt on return.
  assert.match(media, /if \(!active \|\| hlsError \|\| !live \|\| !hls \|\| !mse \|\| !Hls\) return undefined\s*const video = mediaRef\.current/)
  assert.match(media, /setTimeout\(start, Math\.min\(8000, 1000 \* 2 \*\* \(attempts - 1\)\)\)/)
  assert.match(media, /if \(retryTimer\) clearTimeout\(retryTimer\)\s*try \{ instance\?\.destroy\(\) \} catch \{\}\s*\}\s*\}, \[active, hlsError, live, hls, mse, Hls, sessionId, hlsGeneration, mediaRef\]\)/)
  // Watchdog and autoplay retry loops stop in a hidden view and stay paused on return.
  assert.match(media, /if \(!live\) \{\s*setStalled\(false\)\s*return undefined\s*\}\s*if \(!active\) return undefined/)
  assert.match(media, /\}, \[active, live, hlsError, nativeMode, mediaRef\]\)/)
  assert.match(media, /if \(!active \|\| !videoLive \|\| hlsError\) return undefined/)
  assert.match(media, /\}, \[active, videoLive, hlsError, hls, sessionId, mediaRef\]\)/)
  // Any real play (user click, seek that autoplays, go-live) clears the hide-imposed pause intent.
  assert.match(media, /onPlay=\{\(event\) => \{\s*\/\/ 只要媒体真的开始播放[\s\S]{0,240}?userPausedRef\.current = false/)
  assert.match(media, /const vodProps = \{\s*onPlay: \(\) => \{ userPausedRef\.current = false \},/)
  // Live preview image ticker is also an active-only loop.
  assert.match(detail, /function LivePreview\(\{ sessionId, path, count, max, latest, active = true \}\)/)
  assert.match(detail, /if \(!path \|\| !active\) return undefined\s*\/\/ 预览图每 3 秒换一次就够看/)
  assert.match(detail, /<LivePreview sessionId=\{sessionId\}[\s\S]{0,300}?active=\{active\} \/>/)
})

test('D2: the inspector keyboard path uses the same view transition as the button', () => {
  const toggle = /withViewTransition\(\(\) => setShowInspector\(\(value\) => !value\)\)/g
  assert.equal((detail.match(toggle) || []).length, 2)
  const shortcut = detail.slice(detail.indexOf("event.altKey && event.key.toLowerCase() === 'i'"), detail.indexOf("event.key === ' ' && target.closest('.mc-shots')"))
  assert.match(shortcut, /withViewTransition\(\(\) => setShowInspector\(\(value\) => !value\)\)/)
  assert.doesNotMatch(shortcut, /\n\s*setShowInspector\(\(value\) => !value\)\n/)
})
