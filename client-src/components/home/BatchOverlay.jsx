import { clock, dateTime, statusText } from '../../lib/format.js'
import { platformLabel } from '../../lib/links.js'
import { RefreshIcon } from '../Icon.jsx'
import { VideoForm } from '../NewCaptureDialog.jsx'
import { Dialog } from '../../interaction/dialog.jsx'
import { useExitRows } from '../../interaction/flip.js'

export function BatchOverlay({ batch, t, onClose, onOpenRecord, onDeleteAll, onRefresh, onRetry, retrying = false, initialAppending = false }) {
  const [appending, setAppending] = React.useState(Boolean(initialAppending))
  const listRef = React.useRef(null)
  const members = Array.isArray(batch?.members) ? batch.members : []
  const memberExit = useExitRows(listRef, members, (member) => member?.id, { max: 30 })
  const leavingMembers = memberExit.rows.filter((row) => row.leaving)
  const leavingHeight = leavingMembers.reduce((max, row) => {
    const top = Number.parseFloat(row.style?.top) || 0
    const height = Number.parseFloat(row.style?.height) || 0
    return Math.max(max, top + height)
  }, 0)

  React.useEffect(() => {
    setAppending(Boolean(initialAppending))
  }, [initialAppending, batch?.id])

  function handleOpenChange(next) {
    if (next) return
    // 正在追加链接时先退出表单，避免把整张批次浮层一起关掉。
    if (appending) setAppending(false)
    else onClose?.()
  }

  if (!batch) return null
  const counts = batch.counts || {}
  const failedCount = members.filter((member) => member?.id && member.status === 'error').length
  const retryLabel = (t?.('batch.retryFailed') || '重试 {n}条').replace('{n}', String(failedCount))
  const retryingLabel = t?.('batch.retrying') || '正在重试…'
  return (
    <Dialog open onOpenChange={handleOpenChange} label={batch.title || '批次'}
      className={`mc-modal mc-batch-modal${appending ? ' is-appending' : ''}`} closeOnOutside={false}
      contentProps={{ 'data-appending': appending ? 'true' : 'false' }}>
        <div className="mc-modal-head mc-batch-modal-head">
          <div>
            <h3>{appending ? t('batch.appendTitle') : (batch.title || '批量视频')}</h3>
            <span className="mc-foot-meta">
              {appending
                ? `${batch.title || '批量视频'} · 现有 ${members.length} 条`
                : (
                  <>
                    {members.length} 条 · {dateTime(batch.created_at)}
                    {batch.updated_at && batch.updated_at > Number(batch.created_at || 0) + 60
                      ? ` · 更新 ${dateTime(batch.updated_at)}` : ''}
                    {counts.done ? ` · 完成 ${counts.done}` : ''}
                    {counts.error ? ` · 失败 ${counts.error}` : ''}
                    {counts.cancelled ? ` · 取消 ${counts.cancelled}` : ''}
                  </>
                )}
            </span>
          </div>
          <button type="button" className="mc-icon-button" onClick={onClose} aria-label="关闭批次">×</button>
        </div>

        {appending ? (
          <div className="mc-batch-append mc-batch-pane">
            <VideoForm t={t} batch={batch}
              onSubmitted={() => onRefresh?.()}
              onCreated={() => setAppending(false)}
              onClose={() => setAppending(false)} />
          </div>
        ) : (
          <>
            <div className="mc-batch-list mc-batch-pane" ref={listRef}
              style={leavingMembers.length ? { minHeight: `${Math.ceil(leavingHeight + 12)}px` } : undefined}>
              {memberExit.rows.map((row) => {
                const member = row.item
                if (!member) return null
                const leaving = Boolean(row.leaving)
                if (leaving) {
                  return (
                    <div key={`leaving-${row.key}`} className="mc-batch-member mc-batch-member-leaving"
                      data-exit-id={row.key} data-mc-leaving="true" aria-hidden="true" style={row.style}>
                      <span className="mc-batch-dot" data-status={member.status} aria-hidden="true" />
                      <span className="mc-batch-member-main">
                        <strong>{member.title || member.source_url || member.id}</strong>
                        <span>
                          {[platformLabel(member.platform), statusText(member.status, t),
                            member.duration ? clock(member.duration) : ''].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                    </div>
                  )
                }
                return (
                <button key={member.id} type="button" className="mc-batch-member"
                  data-exit-id={member.id}
                  onClick={() => onOpenRecord?.(member)}>
                  <span className="mc-batch-dot" data-status={member.status} aria-hidden="true" />
                  <span className="mc-batch-member-main">
                    <strong>{member.title || member.source_url || member.id}</strong>
                    <span>
                      {[platformLabel(member.platform), statusText(member.status, t),
                        member.duration ? clock(member.duration) : ''].filter(Boolean).join(' · ')}
                    </span>
                    {member.error ? <em className="mc-batch-member-error">{member.error}</em> : null}
                  </span>
                  <span className="mc-batch-member-open">打开</span>
                </button>
                )
              })}
              {members.length === 0 && memberExit.leavingCount === 0 ? <p className="mc-foot-meta">这批记录已全部删除。</p> : null}
            </div>
            <div className="mc-modal-actions">
              {failedCount > 0 && onRetry ? (
                <button type="button" className="mc-button mc-batch-retry-action" disabled={retrying}
                  onClick={() => onRetry(batch)}>
                  <RefreshIcon size={13} spinning={retrying} />
                  {retrying ? retryingLabel : retryLabel}
                </button>
              ) : null}
              {onDeleteAll ? (
                <button type="button" className="mc-button" data-variant="danger"
                  onClick={() => onDeleteAll(batch)}>全部删除</button>
              ) : null}
              <button type="button" className="mc-button" data-variant="primary"
                onClick={() => setAppending(true)}>{t('batch.append')}</button>
              <button type="button" className="mc-button" onClick={onClose}>关闭</button>
            </div>
          </>
        )}
    </Dialog>
  )
}
