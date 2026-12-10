import { ArrowLeftOutlined, NodeIndexOutlined, SearchOutlined } from '@ant-design/icons'
import { useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Input, List, Tag } from 'antd'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AgentResultCard } from '@/components/AgentResultCard'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { useAgentTask } from '@/features/reports/useAgentTask'
import { useSessionStore } from '@/stores/session'
import { toErrorViewModel } from '@/utils/errors'
import { formatDateTime } from '@/utils/time'
import { AgentTaskFailure } from './AgentTaskFailure'
import { AgentTaskProgress } from './AgentTaskProgress'
import { subtaskLabels, workflowLabel, type AgentTask } from './agentUtils'
import { useAgentTrace } from './useAgentTrace'
import { useAgentViewVerification } from './useAgentViewVerification'

function TaskLookup({ initialValue = '' }: { initialValue?: string }) {
  const [value, setValue] = useState(initialValue)
  const navigate = useNavigate()
  return (
    <form
      className="agent-task-lookup"
      onSubmit={(event) => {
        event.preventDefault()
        const taskId = value.trim()
        if (taskId) void navigate(`/agent/tasks/${encodeURIComponent(taskId)}`)
      }}
    >
      <label htmlFor="agent-task-lookup">使用任务 ID 重查</label>
      <div>
        <Input
          id="agent-task-lookup"
          value={value}
          placeholder="输入已有任务 ID"
          onChange={(event) => setValue(event.target.value)}
        />
        <Button htmlType="submit" icon={<SearchOutlined />} disabled={!value.trim()}>查询原任务</Button>
      </div>
    </form>
  )
}

function SubtaskResults({ task }: { task: AgentTask }) {
  if (task.completion !== 'partial' && !task.subtasks?.some((item) => item.status === 'failed')) return null
  const failed = task.subtasks?.filter((item) => item.status === 'failed').length ?? 0
  return (
    <section className="agent-subtasks" aria-label="子任务完成情况">
      <Alert
        type="warning"
        showIcon
        message="部分工具或专科任务未完成"
        description={`已保留成功部分，${failed} 个子任务失败；不会用推测内容补齐缺失结果。`}
      />
      <List
        dataSource={task.subtasks ?? []}
        renderItem={(subtask) => (
          <List.Item>
            <List.Item.Meta
              title={subtaskLabels[subtask.name]}
              description={subtask.status === 'failed'
                ? `失败${subtask.error_code === null ? '，错误码未知' : ` · 错误码 ${subtask.error_code}`}`
                : '已成功完成，可在下方查看该部分结果'}
            />
            <Tag color={subtask.status === 'completed' ? 'success' : 'error'}>
              {subtask.status === 'completed' ? '成功' : '失败'}
            </Tag>
          </List.Item>
        )}
      />
    </section>
  )
}

export function AgentTaskPage() {
  const params = useParams()
  const queryClient = useQueryClient()
  const storedTaskId = useSessionStore((state) => state.currentAgentTaskId)
  const setCurrentAgentTaskId = useSessionStore((state) => state.setCurrentAgentTaskId)
  const memberId = useSessionStore((state) => state.currentMemberId)
  const userId = useSessionStore((state) => state.currentUser?.user_id)
  const taskId = params.task_id ?? storedTaskId
  const [denial, setDenial] = useState<{
    taskId: string
    memberId: string | null
    userId?: string
  } | null>(null)
  const revoked = Boolean(
    denial &&
    denial.memberId === memberId &&
    denial.userId === userId &&
    (!taskId || denial.taskId === taskId),
  )
  const { task, query, error, streamError, verificationError, connected, polling, stalled, retryStream } =
    useAgentTask(taskId, !revoked)
  const active = Boolean(task && !['completed', 'failed', 'need_confirmation'].includes(task.status))
  const traceQuery = useAgentTrace(!revoked && active ? taskId : undefined, active)
  const tracePermission = toErrorViewModel(traceQuery.error).permission
  const crossMember = Boolean(task && memberId && task.member_id !== memberId)
  const permission = Boolean(revoked || error || tracePermission || crossMember)
  const displayTaskId = taskId ?? denial?.taskId ?? ''
  const resumeChecking = useAgentViewVerification(
    () => query.refetch(),
    Boolean(taskId && !revoked),
  )

  useEffect(() => {
    if (taskId && !revoked) setCurrentAgentTaskId(taskId)
  }, [taskId, revoked, setCurrentAgentTaskId])

  useEffect(() => {
    if (!permission) return
    if (!revoked && taskId) {
      // 本地撤权锁定不依赖缓存错误；即使迟到响应写入，也不能重新展示。
      setDenial({ taskId, memberId, userId })
      const keys = [['agent-trace'], ['agent-trace-task'], ['report', 'agent-task']]
      keys.forEach((queryKey) => {
        void queryClient.cancelQueries({ queryKey })
        queryClient.removeQueries({ queryKey })
      })
      if (storedTaskId === taskId) setCurrentAgentTaskId(null)
    }
    return () => {
      queryClient.removeQueries({ queryKey: ['agent-trace'], type: 'inactive' })
      queryClient.removeQueries({ queryKey: ['agent-trace-task'], type: 'inactive' })
      queryClient.removeQueries({ queryKey: ['report', 'agent-task'], type: 'inactive' })
    }
  }, [permission, revoked, queryClient, memberId, userId, taskId, storedTaskId, setCurrentAgentTaskId])

  if (permission) {
    return (
      <div className="agent-task-page">
        <NoPermission description="任务不属于当前成员，或共享授权已撤销。旧结果与 Trace 已从页面移除。" />
        <TaskLookup initialValue={displayTaskId} />
      </div>
    )
  }

  if (resumeChecking) {
    return <PageLoading label="页面已恢复，正在重新核验任务权限" />
  }

  if (!taskId) {
    return (
      <div className="agent-task-page">
        <section className="agent-detail-heading"><span>AGENT TASK</span><h2>Agent 任务结果</h2><p>使用已有任务 ID 查询状态，不会创建替代任务。</p></section>
        <EmptyState title="暂无 Agent 任务" description="可从统一入口发起任务，或输入服务端已返回的任务 ID。" />
        <TaskLookup />
      </div>
    )
  }

  if (!task || verificationError) {
    if (!verificationError && (query.isLoading || query.isFetching)) {
      return <PageLoading label="正在核验权限并读取任务" />
    }
    const networkError = toErrorViewModel(verificationError ?? query.error ?? streamError)
    return (
      <div className="agent-task-page">
        <ErrorState
          timeout={networkError.timeout}
          message={networkError.timeout ? '任务查询超时，请保留任务 ID 后重试。' : '暂时无法确认任务权限，旧内容已隐藏；请检查网络后重试。'}
          requestId={networkError.requestId}
          onRetry={() => retryStream()}
        />
        <p className="agent-network-task">任务 ID：<code>{displayTaskId}</code></p>
        <TaskLookup initialValue={displayTaskId} />
      </div>
    )
  }

  const isActive = !['completed', 'failed', 'need_confirmation'].includes(task.status)
  return (
    <div className="agent-task-page">
      <section className="agent-detail-heading">
        <div>
          <span>AGENT TASK · {workflowLabel(task.workflow)}</span>
          <h2>Agent 任务结果</h2>
          <p>创建于 {formatDateTime(task.created_at)} · 当前成员与权限已在查询时重新核验。</p>
        </div>
        <div className="agent-detail-heading__actions">
          <Link className="secondary-action" to="/agent"><ArrowLeftOutlined />新建任务</Link>
          <Link className="secondary-action" to={`/tech-view?task_id=${encodeURIComponent(task.task_id)}`}>
            <NodeIndexOutlined />打开技术视图
          </Link>
        </div>
      </section>

      {isActive || task.status === 'need_confirmation' ? (
        <AgentTaskProgress
          task={task}
          connected={connected}
          polling={polling}
          stalled={stalled}
          streamError={streamError}
          traceEvents={traceQuery.data?.events}
          traceLoading={traceQuery.isLoading}
          onRetry={retryStream}
        />
      ) : null}

      {task.status === 'need_confirmation' ? (
        <Alert type="info" showIcon message="任务需要人工确认" description="请返回对应业务页面核对原始资料；Agent 不会代替你确认。" />
      ) : null}
      {task.completion === 'partial' || task.subtasks?.some((item) => item.status === 'failed') ? (
        <SubtaskResults task={task} />
      ) : null}
      {task.result ? (
        <section className="agent-result-surface">
          <AgentResultCard
            result={task.result}
            evidenceEmptyText="暂无可引用依据；系统不会用无依据内容补足结论。"
          />
        </section>
      ) : null}
      {task.status === 'failed' && !task.result ? (
        <AgentTaskFailure
          taskId={task.task_id}
          failure={task.failure}
          retrying={query.isFetching}
          onRetry={() => {
            void query.refetch()
            retryStream()
          }}
        />
      ) : null}
      {task.status === 'completed' && !task.result ? (
        <EmptyState title="任务未返回可展示结果" description="缺少结构化结果时不进行猜测，请使用原任务 ID 重查或联系管理员。" />
      ) : null}
      <TaskLookup initialValue={task.task_id} />
    </div>
  )
}
