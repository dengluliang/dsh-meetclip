import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (relative) => readFileSync(new URL(`../client-src/${relative}`, import.meta.url), 'utf8')
const count = (source, pattern) => (source.match(pattern) || []).length

// G9：新采集四个表单的错误字段必须和可见错误文本一一绑定。
test('capture forms bind real validation errors to aria-invalid/aria-describedby', () => {
  const capture = read('components/NewCaptureDialog.jsx')
  assert.match(capture, /aria-invalid=\{launchInvalid \? 'true' : undefined\}/)
  assert.match(capture, /aria-describedby=\{launchDescribedBy \|\| undefined\}/)
  assert.match(capture, /role="alert" id=\{launchErrorId\}/)
  assert.match(capture, /role="alert" id=\{previewErrorId\}/)
  assert.match(capture, /aria-invalid=\{linksInvalid \? 'true' : undefined\}/)
  assert.match(capture, /aria-describedby=\{linksDescribedBy \|\| undefined\}/)
  assert.match(capture, /parseLinks\(line\)\.accepted\.some/)
  assert.match(capture, /role=\{noLinks \? 'alert' : 'status'\}/)
  assert.match(capture, /role="alert" id=\{videoErrorId\}/)
  assert.match(capture, /aria-label="字幕语言" aria-invalid=\{needsTrack \? 'true' : undefined\}/)
  assert.match(capture, /aria-describedby=\{needsTrack \? trackErrorId : undefined\}/)
  assert.match(capture, /id=\{trackErrorId\} role="alert"/)
  assert.match(capture, /role="group" aria-label="会议文件" aria-invalid=\{fileError \? 'true' : undefined\}/)
  assert.match(capture, /aria-describedby=\{fileError \? fileErrorId : undefined\}/)
  assert.match(capture, /role="alert" id=\{fileErrorId\}/)
  assert.match(capture, /role="alert" id=\{submitErrorId\}/)

  const link = read('components/capture/LinkCardForm.jsx')
  assert.match(link, /aria-invalid=\{urlInvalid \? 'true' : undefined\}/)
  assert.match(link, /aria-describedby=\{urlDescribedBy \|\| undefined\}/)
  assert.match(link, /role="alert" id=\{previewErrorId\}/)
  assert.match(link, /role="alert" id=\{cardErrorId\}/)
  assert.match(capture, /let formSerial = 0/)
  assert.match(link, /let formSerial = 0/)
})

test('form validation markers clear when the offending input changes', () => {
  const capture = read('components/NewCaptureDialog.jsx')
  assert.match(capture, /function updateText\(next\) \{\s*setText\(next\)\s*if \(error\) setError\(''\)/)
  assert.match(capture, /setFileError\(''\)/)
  assert.match(capture, /\/\/ 改链接后旧的预检结果[\s\S]{0,120}setResult\(null\)/)
  const link = read('components/capture/LinkCardForm.jsx')
  assert.match(link, /function changeUrl\(value\) \{[\s\S]*?setPreviewError\(''\)[\s\S]*?if \(error\) setError\(''\)/)
})

test('model settings mark the field that failed client validation and clear on edit', () => {
  const models = read('components/SettingsModels.jsx')
  assert.equal(count(models, /aria-describedby=\{asrInvalid\./g), 3)
  assert.equal(count(models, /aria-describedby=\{aiInvalid\./g), 3)
  for (const field of ['base', 'model', 'key']) {
    assert.match(models, new RegExp(`aria-invalid=\\{asrInvalid\\.${field} \\? 'true' : undefined\\}`))
    assert.match(models, new RegExp(`aria-invalid=\\{aiInvalid\\.${field} \\? 'true' : undefined\\}`))
  }
  assert.match(models, /aria-invalid=\{languageInvalid \? 'true' : undefined\}/)
  assert.match(models, /aria-describedby=\{languageInvalid \? 'mc-models-error' : undefined\}/)
  assert.match(models, /role="alert" id="mc-models-error"/)
  assert.match(models, /React\.useEffect\(\(\) => \{ setAsrInvalid\(\{\}\) \}, \[asrCustom\]\)/)
  assert.match(models, /React\.useEffect\(\(\) => \{ setAiInvalid\(\{\}\) \}, \[aiCustom\]\)/)
})

test('model probing shares the busy lock so a probe cannot overlap connect/save', () => {
  const models = read('components/SettingsModels.jsx')
  assert.match(models, /if \(busy \|\| asrProbe\?\.state === 'busy'\) return/)
  assert.match(models, /if \(busy \|\| textProbe\?\.state === 'busy'\) return/)
  assert.match(models, /setBusy\('asr-probe'\)/)
  assert.match(models, /setBusy\('text-probe'\)/)
  assert.match(models, /if \(savingLanguage\) return/)
})

test('model connection distinguishes missing base/key/model errors', () => {
  const connection = read('components/settings/ModelConnection.jsx')
  assert.match(connection, /setFieldErrors\(\{ base: true \}\)/)
  assert.match(connection, /setFieldErrors\(\{ key: true \}\)/)
  assert.match(connection, /setFieldErrors\(\{ asr: true \}\)/)
  assert.match(connection, /setFieldErrors\(\{ text: true \}\)/)
  assert.match(connection, /aria-invalid=\{fieldErrors\.base \? 'true' : undefined\}/)
  assert.match(connection, /aria-invalid=\{fieldErrors\.key \? 'true' : undefined\}/)
  assert.match(connection, /aria-invalid=\{fieldErrors\.asr \|\| asrProbe\?\.field === 'asr' \? 'true' : undefined\}/)
  assert.match(connection, /aria-invalid=\{fieldErrors\.text \|\| textProbe\?\.field === 'text' \? 'true' : undefined\}/)
  assert.match(connection, /role="alert" id=\{errorId\}/)
  assert.match(connection, /React\.useEffect\(\(\) => \{\s*setFieldErrors\(\{\}\)/)
})

test('video settings keep the optimistic save and bind save errors to the changed field', () => {
  const video = read('components/SettingsVideo.jsx')
  const optimisticAt = video.indexOf('setSettings((current) =>')
  const awaitAt = video.indexOf('await saveAppSettings(patch)')
  assert.ok(optimisticAt > 0 && optimisticAt < awaitAt, 'optimistic update must happen before awaiting the server')
  assert.match(video, /setSettings\(previous\)/)
  assert.match(video, /setErrorField\(field\)/)
  for (const field of ['cookies', 'browser', 'height']) {
    assert.match(video, new RegExp(`aria-describedby=\\{errorField === '${field}' \\? 'mc-video-settings-error' : undefined\\}`))
  }
  assert.match(video, /role="alert" id="mc-video-settings-error"/)
})

test('retranscribe keeps effective initial language, saving state and error descriptions', () => {
  const dialog = read('components/RetranscribeDialog.jsx')
  assert.match(dialog, /const \[initialLang, setInitialLang\] = React\.useState\(\(\) => initialLanguage\(meta\.language_hint, null\)\)/)
  assert.match(dialog, /const restartRequired = provider !== initialProvider \|\| \(language \|\| ''\) !== \(initialLang \|\| ''\)/)
  assert.match(dialog, /if \(!languageTouched\.current\) setLanguage\(value\.default_language\)/)
  assert.match(dialog, /busy === 'save' \? '保存中…'/)
  assert.match(dialog, /role="alert" id="mc-retranscribe-error"/)
  assert.equal(count(dialog, /aria-describedby=\{error \? 'mc-retranscribe-error' : undefined\}/g), 3)
  assert.match(dialog, /onOpenChange=\{\(next\) => \{ if \(!next && !busy\) onClose\?\.\(\) \}\}/)
  assert.match(dialog, /disabled=\{Boolean\(busy\)\}/)
})

test('speaker actions are guarded against re-entry and rename validates through aria', () => {
  const speakers = read('components/SpeakersPanel.jsx')
  assert.match(speakers, /const busyRef = React\.useRef\(false\)/)
  assert.ok(count(speakers, /if \(busyRef\.current\) return/g) >= 3)
  assert.match(speakers, /if \(!name\) \{ setRenameError\('姓名不能为空'\); return \}/)
  assert.match(speakers, /aria-invalid=\{renameError \? 'true' : undefined\}/)
  assert.match(speakers, /aria-describedby=\{renameError \? 'mc-speaker-rename-error' : \(error \? 'mc-speaker-error' : undefined\)\}/)
  assert.match(speakers, /role="alert" id="mc-speaker-rename-error"/)
  assert.match(speakers, /role="alert" id="mc-speaker-error"/)
  assert.match(speakers, /event\.isComposing \|\| event\.nativeEvent\?\.isComposing \|\| event\.keyCode === 229/)
  assert.match(speakers, /value=\{mergingFrom === speaker\.key \? \(merging \|\| ''\) : ''\}/)
})

test('feishu probe aborts stale reads and marks only empty-URL errors invalid', () => {
  const probe = read('components/login/FeishuDocProbe.jsx')
  assert.match(probe, /sequenceRef\.current \+= 1\s*abortRef\.current\?\.abort\(\)/)
  assert.match(probe, /invalid: true/)
  assert.match(probe, /invalid: false/)
  assert.match(probe, /aria-invalid=\{error\?\.invalid \? 'true' : undefined\}/)
  assert.match(probe, /aria-describedby=\{error \? errorId : undefined\}/)
  assert.match(probe, /role="alert" id=\{errorId\}/)
})

test('search IME, stale rows, paging and unlocatable results keep their guards', () => {
  const search = read('components/GlobalSearchDialog.jsx')
  assert.match(search, /composingRef\.current = composing/)
  assert.match(search, /setComposing\(composing\)/)
  assert.match(search, /const waiting = loading \|\| composing/)
  assert.match(search, /function changeQuery\(next\) \{[\s\S]*?setLimit\(50\)/)
  assert.match(search, /function changeScope\(next\) \{[\s\S]*?setLimit\(50\)/)
  assert.match(search, /const sameRequest = lastRequestRef\.current\.query === value/)
  assert.match(search, /if \(!sameRequest\) setData\(null\)/)
  assert.match(search, /const sequence = \+\+requestSequence\.current/)
  assert.match(search, /if \(!loading\) setLimit\(\(value\) => value \+ 50\)/)
  assert.match(search, /const visibleTotal = data \? Math\.max\(results\.length, \(Number\(data\.total\) \|\| 0\) - \(Number\(counts\.calendar\) \|\| 0\)\) : 0/)
  assert.match(search, /if \(handled !== false\) onClose\(\)/)
})

test('capture-keyboard IME guards and submit-time close locks remain in place', () => {
  const capture = read('components/NewCaptureDialog.jsx')
  assert.match(capture, /event\.isComposing \|\| event\.nativeEvent\?\.isComposing \|\| event\.keyCode === 229/)
  assert.match(capture, /const canSubmit = Boolean\(result\?\.ok\)[\s\S]{0,120}!createdId/)
  assert.match(capture, /async function startExisting\(\)/)
  assert.match(capture, /onOpenChange=\{\(next\) => \{ if \(!next && !busy\) onClose\?\.\(\) \}\}/)
  assert.match(capture, /dismissOnEscape=\{!busy\}/)
  const inline = read('components/capture/CaptureInline.jsx')
  assert.match(inline, /event\.isComposing \|\| event\.nativeEvent\?\.isComposing \|\| event\.keyCode === 229/)
  assert.match(inline, /\{ enabled: !exiting && !busy, order: 40 \}/)
  const link = read('components/capture/LinkCardForm.jsx')
  assert.match(link, /disabled=\{pending\} onClick=\{onClose\}/)
  assert.match(link, /disabled=\{pending \|\| previewing \|\| !url\.trim\(\)\}/)
})
