import { CheckCircleFilled, ClockCircleOutlined, LoadingOutlined, WarningFilled } from '@ant-design/icons'
import { Alert, Progress, Tag } from 'antd'
import type { components } from '@/types/api'
import { traceEventTitle, traceStatusLabels, type TraceEvent } from './agentUtils'

interface AgentTaskProgressProps {
  task: components['schemas']['AgentTask']
  connected: boolean
  polling: boolean
  stalled: boolean
  streamError: unknown
  traceEvents?: TraceEvent[]
  traceLoading?: boolean
  onRetry: () => void
}

export function AgentTaskProgress({
  task,
  connected,
  polling,
  stalled,
  streamError,
  traceEvents = [],
  traceLoading = false,
  onRetry,
}: AgentTaskProgressProps) {
  const active = !['completed', 'failed', 'need_confirmation'].includes(task.status)
  const latestEvent = [...traceEvents].reverse().find((event) => event.status !== 'skipped')
  const queued = task.status === 'uploaded'
  return (
    <section className="agent-progress" aria-label="任务进度" aria-live="polite">
      <div className="agent-progress__top">
        <div>
          <span className="agent-progress__eyebrow">任务 {task.task_id}</span>
          <h3>{queued ? '已排队，等待执行' : task.status === 'processing' ? '正在整理健康记录' : '任务状态已更新'}</h3>
        </div>
        <span className={`agent-connection${connected ? ' agent-connection--live' : ''}`}>
          <i aria-hidden="true" />
          {connected ? 'SSE 实时连接' : polling ? '自动轮询中' : active ? '正在连接' : '已完成同步'}
        </span>
      </div>
      <div className="agent-progress__bar">
        <Progress percent={Math.max(0, Math.min(100, task.progress))} showInfo={false} status={task.status === 'failed' ? 'exception' : 'normal'} />
        <strong>{task.progress}%</strong>
      </div>

      <div className="agent-current-step">
        {traceLoading ? <LoadingOutlined aria-hidden="true" /> : latestEvent?.status === 'failed' ? <WarningFilled aria-hidden="true" /> : latestEvent?.status === 'completed' && !active ? <CheckCircleFilled aria-hidden="true" /> : <ClockCircleOutlined aria-hidden="true" />}
        <div>
          <small>当前公开步骤</small>
          <strong>{latestEvent ? traceEventTitle(latestEvent) : queued ? '等待工作流开始' : active ? '等待服务端发布步骤事件' : '任务处理结束'}</strong>
          {latestEvent ? <span>{traceStatusLabels[latestEvent.status]} · {latestEvent.agent_name ?? '执行 Agent 未知'}</span> : null}
        </div>
      </div>

      {traceEvents.length > 0 ? (
        <ol className="agent-step-list" aria-label="已发布步骤">
          {[...traceEvents].reverse().slice(0, 4).map((event, index) => (
            <li key={`${event.at}-${event.step}-${index}`}>
              <span>{traceEventTitle(event)}</span>
              <Tag color={event.status === 'failed' ? 'error' : event.status === 'completed' ? 'success' : 'processing'}>
                {traceStatusLabels[event.status]}
              </Tag>
            </li>
          ))}
        </ol>
      ) : null}

      {polling || streamError ? (
        <Alert
          type="warning"
          showIcon
          message="实时连接暂不可用，已切换为自动轮询"
          description={<>任务 ID <code>{task.task_id}</code> 已保留；恢复时会补查询终态与子任务，不会重复创建任务。</>}
          action={<button type="button" className="text-action" onClick={onRetry}>立即重连</button>}
        />
      ) : null}
      {stalled ? (
        <Alert type="info" showIcon message="处理时间较长" description="任务仍保留在服务端。可稍后使用当前任务 ID 重查，无需重复提交。" />
      ) : null}
    </section>
  )
}
