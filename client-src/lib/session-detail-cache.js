// Small in-memory cache so switching records never flashes the skeleton for a
// record the user has already opened (or hovered to prefetch). SessionDetail
// still revalidates in the background; this only supplies initial content.
import { getSession } from './api.js'

const cache = new Map()
const pending = new Map()
const LIMIT = 16

export function getCachedSessionDetail(id) {
  return cache.get(String(id)) || null
}

export function rememberSessionDetail(id, detail) {
  if (!id || !detail) return
  const key = String(id)
  cache.delete(key)
  cache.set(key, detail)
  while (cache.size > LIMIT) cache.delete(cache.keys().next().value)
}

export function forgetSessionDetail(id) {
  if (id) cache.delete(String(id))
}

/** Warm the cache on row hover/focus. Nav failures stay silent here; the
 *  detail view reports errors when the user actually opens the record. */
export function prefetchSessionDetail(id) {
  const key = String(id || '')
  if (!key || cache.has(key) || pending.has(key)) return pending.get(key) || Promise.resolve()
  const run = getSession(id)
    .then((detail) => { rememberSessionDetail(key, detail); return detail })
    .catch(() => null)
    .finally(() => pending.delete(key))
  pending.set(key, run)
  return run
}
