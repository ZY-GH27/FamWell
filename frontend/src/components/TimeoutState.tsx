import { ErrorState } from './ErrorState'

interface TimeoutStateProps {
  message?: string
  requestId?: string
  onRetry?: () => void
}

export function TimeoutState({ message, requestId, onRetry }: TimeoutStateProps) {
  return (
    <ErrorState
      timeout
      message={message ?? '请求超时，请先查询原任务状态，再安全重试。'}
      requestId={requestId}
      onRetry={onRetry}
    />
  )
}
