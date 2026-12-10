import {
  ApartmentOutlined,
  ArrowRightOutlined,
  CheckCircleFilled,
  DatabaseOutlined,
  ExperimentOutlined,
  NodeIndexOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Empty, Input, Table, Tag } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { getAgentTask } from '@/api/agent'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { useSessionStore } from '@/stores/session'
import { formatDateTime } from '@/utils/time'
import { toErrorViewModel } from '@/utils/errors'
import {
  traceEventTitle,
  traceStatusLabels,
  unknownIfNull,
  workflowDefinitions,
  workflowLabel,
  type AgentTask,
  type TraceEvent,
} from './agentUtils'
import { useAgentTrace } from './useAgentTrace'
import { useAgentViewVerification } from './useAgentViewVerification'

function workflowFor(task?: AgentTask) {
  return task && task.workflow !== 'followup_to_visit_prep'
    ? workflowDefinitions[task.workflow]
    : undefined
}

function nodeStatus(
  events: TraceEvent[],
  steps: TraceEvent['step'][],
): TraceEvent['status'] | 'unknown' {
  const matched = events.filter((event) => steps.includes(event.step))
  if (matched.some((event) => event.status === 'failed')) return 'failed'
  if (matched.some((event) => event.status === 'started')) return 'started'
  if (matched.length > 0 && matched.every((event) => event.status === 'completed')) return 'completed'
  if (matched.some((event) => event.status === 'completed')) return 'completed'
  return matched.length > 0 ? 'skipped' : 'unknown'
}

function WorkflowGraph({ task, events }: { task?: AgentTask; events: TraceEvent[] }) {
  const workflow = workflowFor(task)
  const nodes = [
    {
      key: 'orchestrator',
      title: '健康总控 Agent',
      description: '成员确认 · 权限核验 · 前置规则',
      icon: SafetyCertificateOutlined,
      status: nodeStatus(events, ['authorization', 'rules']),
    },
    {
      key: 'specialist',
      title: workflow?.specialist ?? '专科 Agent',
      description: '结构化分析 · 冲突检查',
      icon: RobotOutlined,
      status: nodeStatus(events, ['model']),
    },
    {
      key: 'tools',
      title: '工具与知识库',
      description: '确定性工具 · 来源 ID 检索',
      icon: DatabaseOutlined,
      status: nodeStatus(events, ['tool', 'retrieval']),
    },
    {
      key: 'summary',
      title: '结果汇总',
      description: '风险保持 · 证据对齐 · 人工复核',
      icon: ExperimentOutlined,
      status: nodeStatus(events, ['summary']),
    },
  ]
  return (
    <div className="workflow-graph" role="img" aria-label={`${task ? workflowLabel(task.workflow) : 'Agent'} 工作流拓扑`}>
      {nodes.map((node, index) => {
        const Icon = node.icon
        return (
          <div className="workflow-graph__segment" key={node.key}>
            <div className={`workflow-node workflow-node--${node.status}`}>
              <span className="workflow-node__icon"><Icon aria-hidden="true" /></span>
              <div><strong>{node.title}</strong><p>{node.description}</p></div>
              <Tag>{node.status === 'unknown' ? '未知' : traceStatusLabels[node.status]}</Tag>
            </div>
            {index < nodes.length - 1 ? <ArrowRightOutlined className="workflow-graph__arrow" aria-hidden="true" /> : null}
          </div>
        )
      })}
    </div>
  )
}

export function TechViewPage() {
  const [searchParams] = useSearchParams()
  const storedTaskId = useSessionStore((state) => state.currentAgentTaskId)
  const memberId = useSessionStore((state) => state.currentMemberId)
  const userId = useSessionStore((state) => state.currentUser?.user_id)
  const taskId = searchParams.get('task_id') ?? storedTaskId
  const [lookup, setLookup] = useState(taskId ?? '')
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
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const setCurrentAgentTaskId = useSessionStore((state) => state.setCurrentAgentTaskId)
  const taskQuery = useQuery({
    queryKey: ['agent-trace-task', userId, memberId, taskId],
    queryFn: () => getAgentTask(taskId!),
    enabled: Boolean(taskId && memberId && !revoked),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnReconnect: true,
    refetchInterval: (current) =>
      toErrorViewModel(current.state.error).permission ? false : 4_000,
  })
  const traceQuery = useAgentTrace(revoked ? undefined : taskId, true)
  const permission = Boolean(
    revoked ||
    toErrorViewModel(taskQuery.error).permission ||
    toErrorViewModel(traceQuery.error).permission ||
    (taskQuery.data && memberId && taskQuery.data.member_id !== memberId),
  )
  const displayTaskId = taskId ?? denial?.taskId ?? ''
  const resumeChecking = useAgentViewVerification(
    () => Promise.all([taskQuery.refetch(), traceQuery.refetch()]),
    Boolean(taskId && memberId && !revoked),
  )

  useEffect(() => {
    setLookup(taskId ?? (revoked ? denial?.taskId : '') ?? '')
  }, [taskId, revoked, denial])

  useEffect(() => {
    if (!permission) return
    if (!revoked && taskId) {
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

  const trace = traceQuery.data
  const events = useMemo(() => trace?.events ?? [], [trace])
  const knownDurations = events.filter((event) => event.duration_ms !== null)
  const knownTokens = events.filter((event) => event.tokens !== null)
  const totalDuration = knownDurations.length
    ? knownDurations.reduce((sum, event) => sum + (event.duration_ms ?? 0), 0)
    : null
  const totalTokens = knownTokens.length
    ? knownTokens.reduce((sum, event) => sum + (event.tokens ?? 0), 0)
    : null

  return (
    <div className="tech-page">
      <section className="tech-hero">
        <div>
          <span><NodeIndexOutlined aria-hidden="true" /> LIVE WORKFLOW · 脱敏追踪</span>
          <h2>多智能体技术视图</h2>
          <p>把一次健康任务拆解为可核查的公开步骤。仅展示状态、耗时与来源标识，不展示原始思维链或工具载荷。</p>
        </div>
        <div className="tech-hero__shield"><ApartmentOutlined aria-hidden="true" /><strong>可演示 · 可回溯 · 不脱敏不展示</strong></div>
      </section>

      <form
        className="tech-task-selector"
        onSubmit={(event) => {
          event.preventDefault()
          const value = lookup.trim()
          if (value) void navigate(`/tech-view?task_id=${encodeURIComponent(value)}`)
        }}
      >
        <label htmlFor="tech-task-id">任务 ID</label>
        <Input id="tech-task-id" value={lookup} onChange={(event) => setLookup(event.target.value)} placeholder="输入已有任务 ID" />
        <Button type="primary" htmlType="submit" disabled={!lookup.trim()}>加载 Trace</Button>
      </form>

      {permission ? (
        <NoPermission description="当前账号或成员无权查看该 Trace，已清理页面中的旧任务与技术事件。" />
      ) : resumeChecking ? (
        <PageLoading label="页面已恢复，正在重新核验 Trace 权限" />
      ) : !taskId ? (
        <div className="tech-empty"><Empty description="暂无技术调用记录，请输入任务 ID 或先发起 Agent 任务" /></div>
      ) : taskQuery.isLoading || traceQuery.isLoading ? (
        <PageLoading label="正在读取脱敏 Trace" />
      ) : taskQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message={toErrorViewModel(taskQuery.error).message}
          description={<>任务 ID <code>{displayTaskId}</code> 已保留，旧内容已隐藏；可稍后重新加载，不会用本地编造事件替代。</>}
          action={<Button onClick={() => { void taskQuery.refetch(); void traceQuery.refetch() }}>重新加载</Button>}
        />
      ) : traceQuery.isError && taskQuery.data ? (
        <>
          <Alert
            type="warning"
            showIcon
            message="任务已核验，Trace 明细暂不可用"
            description={toErrorViewModel(traceQuery.error).message}
            action={<Button onClick={() => void traceQuery.refetch()}>重试 Trace</Button>}
          />
          <section className="tech-overview">
            <div className="tech-overview__heading">
              <div><span>已核验任务拓扑；步骤状态未知</span><h3>{workflowLabel(taskQuery.data.workflow)}</h3></div>
              <Tag color="warning">部分成功</Tag>
            </div>
            <WorkflowGraph task={taskQuery.data} events={[]} />
          </section>
        </>
      ) : trace ? (
        <>
          <section className="tech-overview">
            <div className="tech-overview__heading">
              <div><span>实际执行拓扑</span><h3>{taskQuery.data ? workflowLabel(taskQuery.data.workflow) : 'Agent 工作流'}</h3></div>
              <Tag color={taskQuery.data?.status === 'failed' ? 'error' : 'success'}>{taskQuery.data?.status === 'failed' ? '任务失败' : '状态已核验'}</Tag>
            </div>
            <WorkflowGraph task={taskQuery.data} events={events} />
            <div className="tech-metrics">
              <div><small>公开步骤</small><strong>{events.length}</strong><span>条</span></div>
              <div><small>已知步骤累计耗时</small><strong>{totalDuration ?? '未知'}</strong><span>{totalDuration === null ? '' : 'ms'}</span></div>
              <div><small>已知 Token</small><strong>{totalTokens ?? '未知'}</strong><span>{totalTokens === null ? '' : 'tokens'}</span></div>
              <div><small>失败步骤</small><strong>{events.filter((event) => event.status === 'failed').length}</strong><span>条</span></div>
            </div>
          </section>

          <section className="tech-events" aria-label="脱敏步骤明细">
            <div className="tech-events__heading"><div><span>TRACE EVENTS</span><h3>步骤与知识依据</h3></div><code>{trace.trace_id}</code></div>
            {events.length === 0 ? <Empty description="暂无脱敏事件" /> : (
              <Table<TraceEvent>
                rowKey={(event) => `${event.at}-${event.step}-${event.attempt ?? 'unknown'}`}
                dataSource={events}
                pagination={false}
                scroll={{ x: 1080 }}
                columns={[
                  {
                    title: '步骤', key: 'step', width: 230, fixed: 'left',
                    render: (_, event) => <div className="trace-step-cell"><strong>{traceEventTitle(event)}</strong><small>{event.step} · {formatDateTime(event.at)}</small></div>,
                  },
                  {
                    title: '状态', key: 'status', width: 100,
                    render: (_, event) => <Tag icon={event.status === 'completed' ? <CheckCircleFilled /> : undefined} color={event.status === 'failed' ? 'error' : event.status === 'completed' ? 'success' : 'processing'}>{traceStatusLabels[event.status]}</Tag>,
                  },
                  { title: 'Agent', dataIndex: 'agent_name', width: 150, render: (value: string | null) => unknownIfNull(value) },
                  { title: '工具', dataIndex: 'tool_name', width: 170, render: (value: string | null) => <code>{unknownIfNull(value)}</code> },
                  {
                    title: '知识来源 ID', dataIndex: 'knowledge_ids', width: 220,
                    render: (ids: string[]) => ids.length ? <div className="trace-knowledge-ids">{ids.map((id) => <code key={id}>{id}</code>)}</div> : '暂无',
                  },
                  { title: '尝试', dataIndex: 'attempt', width: 80, render: (value: number | null) => unknownIfNull(value) },
                  { title: '耗时', dataIndex: 'duration_ms', width: 110, render: (value: number | null) => value === null ? '未知' : `${value} ms` },
                  { title: 'Token', dataIndex: 'tokens', width: 100, render: (value: number | null) => unknownIfNull(value) },
                  {
                    title: '错误 / 请求', key: 'request', width: 220,
                    render: (_, event) => <div className="trace-request-cell"><span>{event.error_code ?? '无公开错误码'}</span><code>{event.request_id}</code></div>,
                  },
                ]}
              />
            )}
          </section>
          <p className="tech-safety-note"><SafetyCertificateOutlined aria-hidden="true" /> 本视图只读取契约中的脱敏字段。null 显示未知；任何原始推理、报告正文、症状原文和工具载荷均不进入页面。</p>
        </>
      ) : null}
    </div>
  )
}
