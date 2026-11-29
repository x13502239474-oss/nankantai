import './StateMessage.css'

interface StateMessageProps {
  /** 状态类型：加载中 / 空状态 / 出错 */
  type: 'loading' | 'empty' | 'error'
  title: string
  description?: string
  actionLabel?: string
  onAction?: () => void
}

/** 统一的状态反馈卡片（加载中、空状态、出错提示） */
export function StateMessage({
  type,
  title,
  description,
  actionLabel,
  onAction,
}: StateMessageProps) {
  return (
    <div className="state-box" role={type === 'error' ? 'alert' : 'status'}>
      {type === 'loading' && <div className="state-spinner" aria-hidden="true" />}
      <p className="state-title">{title}</p>
      {description && <p className="state-desc">{description}</p>}
      {actionLabel && onAction && (
        <button
          type="button"
          className="state-action-btn"
          onClick={onAction}
        >
          {actionLabel}
        </button>
      )}
    </div>
  )
}
