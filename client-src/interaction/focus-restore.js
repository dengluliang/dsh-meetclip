// Opener registry for layered surfaces. A menu item can unmount its own menu
// before a dialog opens; the menu's content carries a restore id so the
// dialog can still find and focus the original trigger when it closes.
const anchors = new Map()
let sequence = 0

export function registerRestore(anchor) {
  const id = `mc-restore-${++sequence}`
  if (anchor) anchors.set(id, anchor)
  return id
}

export function resolveRestore(id) {
  return id ? anchors.get(id) || null : null
}

export function releaseRestore(id) {
  if (id) anchors.delete(id)
}
