import { ArrowRightOutlined, CheckCircleOutlined, ReloadOutlined } from '@ant-design/icons'
import { useMutation } from '@tanstack/react-query'
import { Alert, Button } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { retryReport } from '@/api/report'
import { TaskStatus } from '@/components/TaskStatus'
import type { components } from '@/types/api'
import { toErrorViewModel } from '@/utils/errors'
import { useAgentTask } from './useAgentTask'

export function LongRunningNotice() {
  return (
    <Alert
      className="task-long-running"
      type="info"
      showIcon
      message="处理时间较长，可稍后在报告列表查看"
      description="当前任务仍保留在服务端，页面会继续尝试恢复进度，不会重复创建任务。"
    />
  )
}

export function ReportTaskTracker({
  reportTask,
  canWrite,
  confirmed = false,
}: {
  reportTask: components['schemas']['ReportTask']
  canWrite: boolean
  confirmed?: boolean
}) {
  const [retryError, setRetryError] = useState<unknown>(null)
  const { task, error, stalled, connected, streamError, retryStream } = useAgentTask(
    reportTask.task_id,
  )
  const retryMutation = useMutation({
    mutationFn: () => retryReport(reportTask.report_id),
    onSuccess: () => {
      setRetryError(null)
      retryStream()
    },
    onError: setRetryError,
  })
  const current = task ?? ({ status: reportTask.status, progress: 0 } as components['schemas']['AgentTask'])
  const failure = current.failure
  const mutationError = retryError ? toErrorViewModel(retryError) : null

  return (
    <div className="report-task-tracker" data-testid={`report-task-${reportTask.task_id}`}>
      <div className="report-task-tracker__status">
        <TaskStatus status={current.status} progress={current.progress} failure={failure} />
        {!['completed', 'failed', 'need_confirmation'].includes(current.status) ? (
          <span className={`stream-indicator${connected ? ' stream-indicator--connected' : ''}`}>
            {connected ? '实时进度已连接' : streamError ? '事件流中断，正在通过查询恢复' : '正在连接实时进度'}
          </span>
        ) : null}
      </div>
      {stalled ? <LongRunningNotice /> : null}
      {error ? <Alert type="error" showIcon message={toErrorViewModel(error).message} /> : null}
      {current.status === 'need_confirmation' ? (
        <Link className="primary-action" to={`/reports/${reportTask.report_id}/confirm`}>
          核对 OCR 结果<ArrowRightOutlined />
        </Link>
      ) : null}
      {current.status === 'completed' ? (
        <Link className="primary-action" to={`/reports/${reportTask.report_id}/interpretation`}>
          <CheckCircleOutlined />查看报告解读<ArrowRightOutlined />
        </Link>
      ) : null}
      {current.status === 'failed' ? (
        <div className="report-task-tracker__failure">
          <Alert
            type="error"
            showIcon
            message={confirmed ? '智能解读暂不可用，已确认的指标已保存' : '报告处理失败'}
            description={failure?.code === 70003 ? '暂无可引用依据' : failure?.message ?? '请稍后重试'}
          />
          {canWrite && failure?.retryable ? (
            <Button icon={<ReloadOutlined />} loading={retryMutation.isPending} onClick={() => retryMutation.mutate()}>
              重试当前任务
            </Button>
          ) : null}
        </div>
      ) : null}
      {mutationError ? <Alert type="error" showIcon message={mutationError.message} description={mutationError.requestId} /> : null}
    </div>
  )
}
