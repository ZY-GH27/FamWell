import { LoadingOutlined } from '@ant-design/icons'
import { Button, Progress } from 'antd'
import type { components } from '@/types/api'
import type { AsyncTaskStatus } from '@/types/views'

const statusLabels: Record<AsyncTaskStatus, string> = {
  uploaded: '已上传',
  processing: '处理中',
  need_confirmation: '待确认',
  completed: '已完成',
  failed: '处理失败',
}

interface TaskStatusProps {
  status: AsyncTaskStatus
  progress?: number
  failure?: components['schemas']['PublicFailure'] | null
  onRetry?: () => void
}

export function TaskStatus({ status, progress, failure, onRetry }: TaskStatusProps) {
  return (
    <div className="task-status-view">
      <span className={`task-status task-status--${status}`}>
        {status === 'processing' ? <LoadingOutlined aria-hidden="true" /> : null}
        <span>{statusLabels[status]}</span>
      </span>
      {status === 'processing' && progress !== undefined ? (
        <Progress
          className="task-status-view__progress"
          percent={Math.min(100, Math.max(0, progress))}
          size="small"
          aria-label="任务进度"
        />
      ) : null}
      {status === 'failed' && failure ? (
        <span className="task-status-view__failure">{failure.message}</span>
      ) : null}
      {status === 'failed' && onRetry ? (
        <Button size="small" aria-label="重试" onClick={onRetry}>
          重试
        </Button>
      ) : null}
    </div>
  )
}
