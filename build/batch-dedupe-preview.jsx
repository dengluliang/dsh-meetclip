// 静态预览：批次浮层「批量加入新链接」里，已在库中的链接在预读阶段就标成「已在库中，自动跳过」。
// 用法：node build/build-batch-dedupe-preview.mjs && node build/batch-dedupe-preview-shot.mjs
import React from 'react'
import { createRoot } from 'react-dom/client'
import css from '../client-src/styles.css'
import { BatchOverlay } from '../client-src/components/home/BatchOverlay.jsx'
import { translator } from '../client-src/lib/i18n.js'

globalThis.React = React

const style = document.createElement('style')
style.textContent = css
document.head.append(style)

const t = translator('zh-CN')
const created = Math.floor(new Date('2026-12-09T10:25:00+08:00').getTime() / 1000)
const members = [
  { id: 'v1', title: '小米18评测：全村希望的标准版', status: 'processing', platform: 'weibo', source_url: 'https://weibo.com/2022252207/Rv754wBbw', duration: 0, error: '' },
  { id: 'v2', title: 'Xiaomi 18 标准版上手体验', status: 'queued', platform: 'weibo', source_url: 'https://weibo.com/2022252207/Rv754wBbx', duration: 0, error: '' },
  { id: 'v3', title: '小米18上手体验：够标准，就不标准', status: 'queued', platform: 'weibo', source_url: 'https://weibo.com/2022252207/Rv754wBby', duration: 0, error: '' },
  { id: 'v4', title: '小米18上手体验：够标准，就不标准', status: 'queued', platform: 'bilibili', source_url: 'https://www.bilibili.com/video/BV1xx411c7mD', duration: 0, error: '' },
  { id: 'v5', title: '6.4英寸小屏好手感+双2亿莱卡+第六代骁龙8至尊版，小米18很强哟', status: 'queued', platform: 'weibo', source_url: 'https://weibo.com/2022252207/Rv754wBbz', duration: 0, error: '' }
]
const batch = {
  id: 'preview-batch',
  title: '批量视频 · 12-09 10:25',
  created_at: created,
  updated_at: created,
  total: members.length,
  counts: { queued: 4, processing: 1, done: 0, error: 0, cancelled: 0 },
  active: 5,
  members
}

const existing = {
  id: 'v4',
  title: '小米18上手体验：够标准，就不标准',
  status: 'queued'
}

globalThis.fetch = async (url, options = {}) => {
    const target = String(url)
    const body = options?.body ? JSON.parse(String(options.body)) : {}
    if (target.includes('/api/link-videos/preview')) {
      const match = members.find((member) => member.source_url === body.url)
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          platform: match ? match.platform : 'bilibili',
          title: match ? match.title : '新视频：12 月科技速览',
          uploader: '会摘测试',
          duration: 1280,
          subtitle_status: 'none',
          existing: match ? { id: match.id, title: match.title, status: match.status } : null
        })
      }
    }
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ ok: true })
  }
}

const noop = () => {}
const allExisting = new URLSearchParams(location.search).get('all') === '1'

createRoot(document.getElementById('root')).render(
  <div className="mc-root preview-page">
    <div className="preview-overlay-wrap">
      <BatchOverlay batch={batch} t={t} initialAppending
        onClose={noop} onOpenRecord={noop} onDeleteAll={noop} onRefresh={noop} onRetry={noop} />
    </div>
  </div>
)

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function setValue(area, value) {
  Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(area, value)
  area.dispatchEvent(new Event('input', { bubbles: true }))
}

async function run() {
  await wait(500)
  const area = document.querySelector('.mc-batch-append textarea')
  if (!area) return
  setValue(area, allExisting
    ? 'https://weibo.com/2022252207/Rv754wBbw\nhttps://www.bilibili.com/video/BV1xx411c7mD'
    : 'https://weibo.com/2022252207/Rv754wBbw\nhttps://www.bilibili.com/video/BV1xx411c7mD\nhttps://www.bilibili.com/video/BV1newone88')
  await wait(1400)
}

run()
