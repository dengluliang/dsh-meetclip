// One interaction runtime per page, shared by every MeetClip chunk.
//
// The main client bundle initializes the notifier (see host.jsx). Lazy chunks
// such as client.settings.js evaluate their own copy of this module, so the
// state lives on globalThis behind a versioned key instead of in module scope.
// Queued calls are flushed when the main chunk installs the notifier.
const RUNTIME_KEY = '__meetclip_interaction_runtime_v1__'

function createRuntime() {
  return {
    version: 1,
    owner: null,
    notifier: null,
    pending: []
  }
}

export function getInteractionRuntime() {
  if (!globalThis[RUNTIME_KEY]) globalThis[RUNTIME_KEY] = createRuntime()
  return globalThis[RUNTIME_KEY]
}

function call(method, args) {
  const runtime = getInteractionRuntime()
  const notifier = runtime.notifier
  if (notifier && typeof notifier[method] === 'function') return notifier[method](...args)
  runtime.pending.push({ method, args })
  return undefined
}

export const notify = {
  success: (message, options) => call('success', [message, options]),
  error: (message, options) => call('error', [message, options]),
  info: (message, options) => call('info', [message, options]),
  loading: (message, options) => call('loading', [message, options]),
  dismiss: (id) => call('dismiss', [id])
}

export function installNotifier(notifier, owner = 'main') {
  const runtime = getInteractionRuntime()
  runtime.owner = owner
  runtime.notifier = notifier
  const pending = runtime.pending.splice(0)
  for (const item of pending) {
    if (typeof notifier[item.method] === 'function') notifier[item.method](...item.args)
  }
  return () => {
    if (runtime.notifier === notifier) {
      runtime.notifier = null
      runtime.owner = null
    }
  }
}
