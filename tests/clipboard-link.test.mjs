import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyClipboard, classifyClipboardBatch, extractClipboardUrl, linkKey, normalizeClipboardText
} from '../client-src/lib/clipboard-link.js'

test('直播链接判成 launch', () => {
  const hit = classifyClipboard('https://live.bilibili.com/21452505')
  assert.equal(hit.kind, 'launch')
  assert.equal(hit.label, 'B站直播')
  assert.equal(hit.url, 'https://live.bilibili.com/21452505')
})

test('抖音直播链接也判成 launch', () => {
  const hit = classifyClipboard('https://live.douyin.com/77217772750?from=share')
  assert.equal(hit.kind, 'launch')
  assert.equal(hit.label, '抖音直播')
  assert.equal(hit.url, 'https://live.douyin.com/77217772750?from=share')
})

test('手机端「正在直播」分享文案里的抖音短链判成 launch', () => {
  const text = '4- #在抖音，记录美好生活#【掌上优衣库】正在直播，来和我一起支持Ta吧。复制下方链接，打开【抖音】，直接观看直播！ https://v.douyin.com/au66o66c904/ 0@7.com :2pm'
  const hit = classifyClipboard(text)
  assert.equal(hit.kind, 'launch')
  assert.equal(hit.label, '抖音直播')
  assert.equal(hit.url, 'https://v.douyin.com/au66o66c904/')
})

test('没有直播字样的长抖音分享文案不误判为直播', () => {
  const text = '记录美好生活 https://v.douyin.com/iAbCdEf/ 复制打开抖音'
  assert.equal(classifyClipboard(text)?.kind, 'video')
})

test('其他直播站不自动弹预检', () => {
  assert.equal(classifyClipboard('https://live.douyu.com/9999'), null)
  assert.equal(classifyClipboard('https://live.huya.com/12345'), null)
  // 没有 live. 前缀的直播站页面分不清，按普通网页处理
  assert.equal(classifyClipboard('https://www.huya.com/12345').kind, 'doc')
})

test('视频平台判成 video，并去掉分享追踪参数', () => {
  const hit = classifyClipboard('https://www.bilibili.com/video/BV1xx411c7mD?vd_source=abc&p=2')
  assert.equal(hit.kind, 'video')
  assert.equal(hit.label, 'B站视频')
  assert.equal(hit.url, 'https://www.bilibili.com/video/BV1xx411c7mD?p=2')
})

test('YouTube / 抖音 / 微博视频都能识别', () => {
  assert.equal(classifyClipboard('https://youtu.be/dQw4w9WgXcQ').kind, 'video')
  assert.equal(classifyClipboard('https://v.douyin.com/iAbCdEf/').kind, 'video')
  assert.equal(classifyClipboard('https://weibo.com/1234567890/AbCdEfGhI').kind, 'video')
})

test('公众号、飞书文档、普通网页判成 doc', () => {
  const wechat = classifyClipboard('https://mp.weixin.qq.com/s/AbCdEfGhIjK')
  assert.equal(wechat.kind, 'doc')
  assert.equal(wechat.label, '公众号文章')

  const feishu = classifyClipboard('https://xxx.feishu.cn/docx/AbCdEf')
  assert.equal(feishu.kind, 'doc')
  assert.equal(feishu.label, '飞书文档')

  const web = classifyClipboard('https://sspai.com/post/12345')
  assert.equal(web.kind, 'doc')
  assert.equal(web.label, '网页')
})

test('本机与内网地址一律不提示', () => {
  for (const value of [
    'http://127.0.0.1:56116/',
    'http://localhost:8321/api/status',
    'http://192.168.1.10:8080/x',
    'http://10.0.0.2/',
    'http://172.20.1.1/'
  ]) {
    assert.equal(classifyClipboard(value), null, value)
  }
})

test('b23.tv 短链分不清直播/视频，不自动提示', () => {
  assert.equal(classifyClipboard('https://b23.tv/AbCdEf'), null)
})

test('多条链接是转发合集，不自动提示', () => {
  assert.equal(classifyClipboard('https://a.com/1 https://b.com/2'), null)
})

test('链接外带长正文时不提示', () => {
  const prose = `${'这是一段很长的转发文案，'.repeat(6)}https://sspai.com/post/1`
  assert.equal(classifyClipboard(prose), null)
})

test('短前缀/后缀仍然识别，并清掉尾随中文标点', () => {
  const hit = classifyClipboard('分享给你：https://live.bilibili.com/12345，快来看')
  assert.equal(hit.kind, 'launch')
  assert.equal(hit.url, 'https://live.bilibili.com/12345')

  const glued = classifyClipboard('https://sspai.com/post/1快来')
  assert.equal(glued.url, 'https://sspai.com/post/1')
})

test('已在库里的链接不提示', () => {
  const seen = []
  const hit = classifyClipboard('https://sspai.com/post/1', {
    isDone: (url) => { seen.push(url); return true }
  })
  assert.equal(hit, null)
  assert.equal(seen[0], 'https://sspai.com/post/1')
})

test('非 http(s) 与空剪贴板返回 null', () => {
  assert.equal(classifyClipboard(''), null)
  assert.equal(classifyClipboard('   '), null)
  assert.equal(classifyClipboard('file:///Users/x/a.mp4'), null)
  assert.equal(classifyClipboard('javascript:alert(1)'), null)
  assert.equal(classifyClipboard('没有链接的一段话'), null)
})

test('extractClipboardUrl 只接受唯一链接', () => {
  assert.equal(extractClipboardUrl('https://a.com/x').href, 'https://a.com/x')
  assert.equal(extractClipboardUrl('见 https://a.com/x 和 https://b.com/y'), null)
  assert.equal(extractClipboardUrl('没有链接'), null)
})

test('linkKey 归一化：忽略片段、末尾斜杠与 utm', () => {
  assert.equal(
    linkKey('https://Example.com/a/#top'),
    linkKey('https://example.com/a?utm_source=wechat')
  )
  assert.equal(linkKey('not a url'), '')
})

test('normalizeClipboardText 处理不换行空格与 CRLF', () => {
  assert.equal(normalizeClipboardText('  a\u00a0b\r\nc  '), 'a b\nc')
})

test('多条视频链接判成批量：编号列表、分享文案、追踪参数、噪声一起扛', () => {
  const text = [
    '【合集·三集全】我为什么不再写周报',
    '1. https://www.bilibili.com/video/BV1xx411c7mD?p=1&vd_source=abc',
    '2. https://youtu.be/dQw4w9WgXcQ',
    '3. 7.43 复制打开抖音，看看这个作品 https://v.douyin.com/iAbCdEf/ 复制此链接',
    '顺手安利一个 https://item.taobao.com/item.htm?id=123'
  ].join('\n')
  const hit = classifyClipboardBatch(text)
  assert.equal(hit.kind, 'videos')
  assert.deepEqual(hit.urls, [
    'https://www.bilibili.com/video/BV1xx411c7mD?p=1',
    'https://youtu.be/dQw4w9WgXcQ',
    'https://v.douyin.com/iAbCdEf/'
  ])
  assert.deepEqual(hit.labels, ['B站', 'YouTube', '抖音'])
  assert.equal(hit.skipped.unsupported, 1)
  assert.equal(hit.truncated, false)
  assert.equal(hit.live, 0)
})

test('只有一条链接不算批量，单条路径照旧', () => {
  assert.equal(classifyClipboardBatch('https://www.bilibili.com/video/BV1xx411c7mD'), null)
  assert.equal(classifyClipboard('https://www.bilibili.com/video/BV1xx411c7mD').kind, 'video')
})

test('批量里的直播单独计数，不混进 urls', () => {
  const hit = classifyClipboardBatch([
    'https://live.bilibili.com/6',
    'https://www.bilibili.com/video/BV1xx411c7mD',
    'https://www.bilibili.com/video/BV1yy411c7mE'
  ].join('\n'))
  assert.equal(hit.urls.length, 2)
  assert.equal(hit.live, 1)
  assert.ok(hit.urls.every((url) => !url.includes('live.bilibili.com')))
})

test('同一视频的不同分享参数只算一条，剩不下两条就不提示', () => {
  const deduped = classifyClipboardBatch([
    'https://www.bilibili.com/video/BV1xx411c7mD?vd_source=a',
    'https://www.bilibili.com/video/BV1xx411c7mD?spm_id_from=b'
  ].join('\n'))
  assert.equal(deduped, null)

  const hit = classifyClipboardBatch([
    'https://www.bilibili.com/video/BV1xx411c7mD?vd_source=a',
    'https://www.bilibili.com/video/BV1xx411c7mD?spm_id_from=b',
    'https://www.bilibili.com/video/BV1yy411c7mE'
  ].join('\n'))
  assert.equal(hit.urls.length, 2)
  assert.equal(hit.skipped.duplicate, 1)
})

test('库里已有的链接先剔掉，剩一条就退回单条路径', () => {
  const done = linkKey('https://www.bilibili.com/video/BV1xx411c7mD')
  const text = 'https://www.bilibili.com/video/BV1xx411c7mD\nhttps://www.bilibili.com/video/BV1yy411c7mE'
  assert.equal(classifyClipboardBatch(text, { isDone: (url) => linkKey(url) === done }), null)
})

test('超过上限只取前 50 条并标记 truncated', () => {
  const text = Array.from({ length: 51 }, (_, i) => `https://www.bilibili.com/video/BV1xx411c7m${String(i).padStart(2, '0')}`).join('\n')
  const hit = classifyClipboardBatch(text)
  assert.equal(hit.urls.length, 50)
  assert.equal(hit.truncated, true)
  assert.equal(hit.skipped.overflow, 1)
})

test('忽略指纹与顺序无关：同一批链接换个顺序得到同一个 key', () => {
  const a = classifyClipboardBatch('https://www.bilibili.com/video/BV1xx411c7mD\nhttps://youtu.be/dQw4w9WgXcQ')
  const b = classifyClipboardBatch('https://youtu.be/dQw4w9WgXcQ\nhttps://www.bilibili.com/video/BV1xx411c7mD')
  assert.equal(a.key, b.key)
})

test('忽略指纹包含直播间：同批视频多了直播间要重新提示', () => {
  const videosOnly = classifyClipboardBatch('https://www.bilibili.com/video/BV1xx411c7mD\nhttps://youtu.be/dQw4w9WgXcQ')
  const withLive = classifyClipboardBatch('https://live.bilibili.com/6\nhttps://www.bilibili.com/video/BV1xx411c7mD\nhttps://youtu.be/dQw4w9WgXcQ')
  assert.notEqual(videosOnly.key, withLive.key)
  assert.equal(withLive.urls.length, 2)
  assert.equal(withLive.live, 1)
})

test('整页正文（2MB）也只扫前面一段，不把主线程拖住', () => {
  const sentence = '这是一整页正文，没有任何链接。\n'
  const prose = sentence.repeat(Math.ceil((2.1 * 1024 * 1024) / sentence.length))
  assert.ok(prose.length > 2 * 1024 * 1024)
  assert.equal(classifyClipboardBatch(prose), null)
  // 正文再长，前面的链接照样认出来
  const hit = classifyClipboardBatch(`https://www.bilibili.com/video/BV1xx411c7mD\nhttps://youtu.be/dQw4w9WgXcQ\n${prose}`)
  assert.equal(hit.urls.length, 2)
  // 链接全在 200k 之后：超出扫描窗口，按“没识别到”处理（不猜、不弹）
  const tailOnly = prose + 'https://www.bilibili.com/video/BV1xx411c7mD\nhttps://youtu.be/dQw4w9WgXcQ'
  assert.equal(classifyClipboardBatch(tailOnly), null)
})

test('单条路径：超长正文不进正则、也不判成链接', () => {
  const long = `https://www.bilibili.com/video/BV1xx411c7mD\n${'正文'.repeat(5000)}`
  assert.ok(long.length > 8192)
  assert.equal(extractClipboardUrl(long), null)
  assert.equal(classifyClipboard(long), null)
})
