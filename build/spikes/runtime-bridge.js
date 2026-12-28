// Phase-0 spike: the shape of the cross-chunk interaction runtime singleton.
// The real runtime (one Toaster, one focus stack, one shortcut registry) will
// replace this module in Phase 1.
const KEY = '__meetclip_interaction_runtime_v1__'

export function getSpikeRuntime() {
  if (!globalThis[KEY]) {
    globalThis[KEY] = {
      version: 1,
      notifications: [],
      initialize(owner) {
        this.owner = owner
        this.initializedAt = Date.now()
      }
    }
  }
  return globalThis[KEY]
}
