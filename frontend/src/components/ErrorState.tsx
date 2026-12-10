import { ClockCircleOutlined, CloudServerOutlined } from '@ant-design/icons'
import { Button } from 'antd'

interface ErrorStateProps {
  message?: string
  requestId?: string
  timeout?: boolean
  onRetry?: () => void
}

export function ErrorState({
  message,
  requestId,
  timeout = false,
  onRetry,
}: ErrorStateProps) {
  const Icon = timeout ? ClockCircleOutlined : CloudServerOutlined
  return (
    <div className="state-panel" role="alert">
      <Icon className="state-panel__icon" aria-hidden="true" />
      <h3>{timeout ? '请求超时' : '暂时无法加载'}</h3>
      <p>{message || (timeout ? '请检查网络连接后重试。' : '请稍后重试。')}</p>
      {requestId ? (
        <p className="state-panel__request-id">
          request_id：<code>{requestId}</code>
        </p>
      ) : null}
      {onRetry ? <Button onClick={onRetry}>重新加载</Button> : null}
    </div>
  )
}
