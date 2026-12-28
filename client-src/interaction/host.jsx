// Main-bundle half of the interaction runtime. Only this file loads Sonner;
// lazy chunks get the notify API through runtime.js instead of bundling their
// own copy of the notification library. The import stays dynamic so loading
// the client bundle in SSR/smoke harnesses does not require a browser DOM and
// the notification library initializes only when the host actually mounts.
import React from 'react'
import { installNotifier, notify } from './runtime.js'
import { installRovingTabs } from './roving-tabs.js'

export async function installInteractionRuntime() {
  const { toast } = await import('sonner')
  return installNotifier({
    success: (message, options) => toast.success(message, options),
    error: (message, options) => toast.error(message, options),
    info: (message, options) => toast(message, options),
    loading: (message, options) => toast.loading(message, options),
    dismiss: (id) => toast.dismiss(id)
  }, 'main')
}

export function InteractionHost() {
  const [toaster, setToaster] = React.useState(null)
  React.useEffect(() => installRovingTabs(), [])
  React.useEffect(() => {
    let alive = true
    let dispose
    import('sonner').then(async (module) => {
      if (!alive) return
      dispose = await installInteractionRuntime()
      if (!alive) {
        dispose?.()
        return
      }
      setToaster(() => module.Toaster)
    }).catch((error) => {
      console.error('meetclip interaction runtime failed to load', error)
    })
    return () => {
      alive = false
      try { dispose?.() } catch {}
    }
  }, [])
  const Toaster = toaster
  // The hidden anchor keeps SSR / slot smoke renders non-empty without
  // mounting Sonner during react-dom/server (where browser APIs are absent).
  return (
    <>
      <span hidden data-meetclip-interaction-host="1" />
      {Toaster ? (
        <Toaster
          className="mc-ui-toaster"
          position="bottom-right"
          theme="system"
          visibleToasts={4}
          closeButton
          closeButtonAriaLabel="关闭通知"
          toastOptions={{
            duration: 3200,
            classNames: {
              toast: 'mc-ui-toast',
              title: 'mc-ui-toast-title',
              description: 'mc-ui-toast-description',
              actionButton: 'mc-ui-toast-action',
              closeButton: 'mc-ui-toast-close',
              icon: 'mc-ui-toast-icon'
            }
          }}
        />
      ) : null}
    </>
  )
}
