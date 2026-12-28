import { Settings } from './Settings.jsx'
import { Dialog } from '../interaction/dialog.jsx'

/** 面板内设置弹层：打开时底层首页/采集表单不卸载，关闭后输入还在。 */
export function SettingsDialog({ t, request, onClose, onRestartSetup, embedded = false }) {
  const content = (
    <>
      <div className="mc-settings-dialog-head">
        <span className="mc-settings-dialog-title">会摘设置</span>
        <button type="button" className="mc-icon-button" aria-label="关闭设置" onClick={onClose}>×</button>
      </div>
      <div className="mc-settings-dialog-body">
        <Settings t={t} initialTab={request?.tab || ''} focusAnchor={request?.anchor || ''}
          focusNonce={request?.nonce || 0} onRestartSetup={onRestartSetup} onClose={onClose} />
      </div>
    </>
  )
  if (embedded) return content
  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose?.() }} label="会摘设置" className="mc-modal mc-settings-dialog">
      {content}
    </Dialog>
  )
}
