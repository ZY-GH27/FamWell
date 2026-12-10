import {
  ArrowRightOutlined,
  FileTextOutlined,
  FundOutlined,
  MedicineBoxOutlined,
  SafetyCertificateOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Input, Radio, Select, Spin } from 'antd'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createAgentTask } from '@/api/agent'
import { BusinessError } from '@/api/client'
import { listMembers } from '@/api/family'
import { listMedications } from '@/api/medication'
import { listMetrics } from '@/api/metric'
import { getReport, listReports } from '@/api/report'
import { useSessionStore } from '@/stores/session'
import type { components } from '@/types/api'
import { formatDate, formatDateTime } from '@/utils/time'
import { toErrorViewModel } from '@/utils/errors'
import { AgentPreferencesPanel } from './AgentPreferencesPanel'
import {
  workflowDefinitions,
  workflowOrder,
  type AgentWorkflow,
} from './agentUtils'

interface ReferenceOption {
  value: string
  label: string
  description: string
}

const workflowIcons = {
  report_to_followup: FileTextOutlined,
  instruction_to_medication: MedicineBoxOutlined,
  metric_to_visit_prep: FundOutlined,
}

interface ReferenceOptionsResult {
  items: ReferenceOption[]
  failedCount: number
}

async function confirmedReportOptions(memberId: string): Promise<ReferenceOptionsResult> {
  const page = await listReports({ member_id: memberId, page: 1, page_size: 100 })
  const results = await Promise.allSettled(page.items.map((item) => getReport(item.report_id)))
  const permissionFailure = results.find(
    (result): result is PromiseRejectedResult =>
      result.status === 'rejected' && toErrorViewModel(result.reason).permission,
  )
  if (permissionFailure) throw permissionFailure.reason
  const details = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : [])
  return {
    items: details
      .filter((report) => report.confirmed)
      .map((report) => ({
        value: report.report_id,
        label: report.title,
        description: `报告日期：${formatDate(report.report_date)} · 已确认`,
      })),
    failedCount: results.length - details.length,
  }
}

async function referenceOptions(
  workflow: AgentWorkflow,
  memberId: string,
): Promise<ReferenceOptionsResult> {
  if (workflow === 'report_to_followup') return confirmedReportOptions(memberId)
  if (workflow === 'instruction_to_medication') {
    const page = await listMedications({ member_id: memberId, page: 1, page_size: 100 })
    return {
      items: page.items.map((order) => ({
        value: order.order_id,
        label: order.name,
        description: `${order.dosage ?? '剂量待确认，不作推断'} · ${
          order.order_status === 'confirmed'
            ? '已确认'
            : order.order_status === 'ended'
              ? '已结束'
              : '待确认'
        }`,
      })),
      failedCount: 0,
    }
  }
  const page = await listMetrics({ member_id: memberId, page: 1, page_size: 100 })
  return {
    items: page.items.map((metric) => ({
      value: metric.metric_id,
      label: `${metric.metric_name} · ${metric.value} ${metric.unit}`,
      description: `${formatDateTime(metric.measured_at)} · ${
        metric.source === 'simulated_device' ? '模拟设备' : '手工录入'
      }`,
    })),
    failedCount: 0,
  }
}

export function AgentPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const familyId = useSessionStore((state) => state.currentFamilyId)
  const familyName = useSessionStore((state) => state.currentFamilyName)
  const memberId = useSessionStore((state) => state.currentMemberId)
  const memberName = useSessionStore((state) => state.currentMemberName)
  const userId = useSessionStore((state) => state.currentUser?.user_id)
  const setCurrentMember = useSessionStore((state) => state.setCurrentMember)
  const setCurrentAgentTaskId = useSessionStore((state) => state.setCurrentAgentTaskId)
  const [workflow, setWorkflow] = useState<AgentWorkflow>('report_to_followup')
  const [reference, setReference] = useState<string | null>(null)
  const [symptom, setSymptom] = useState('')
  const [submitError, setSubmitError] = useState<unknown>(null)
  const sessions = useRef(new Map<string, string>())
  const membersQuery = useQuery({
    queryKey: ['members', familyId],
    queryFn: () => listMembers(familyId!, { page: 1, page_size: 100 }),
    enabled: Boolean(familyId),
  })
  const members = useMemo(() => membersQuery.data?.items ?? [], [membersQuery.data])
  const definition = workflowDefinitions[workflow]
  const referencesQuery = useQuery({
    queryKey: ['agent-references', userId, familyId, memberId, workflow],
    queryFn: () => referenceOptions(workflow, memberId!),
    enabled: Boolean(memberId && familyId),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const options = referencesQuery.isError ? [] : (referencesQuery.data?.items ?? [])
  const partialReferenceCount = referencesQuery.data?.failedCount ?? 0

  useEffect(() => {
    setReference(null)
    setSymptom('')
    setSubmitError(null)
  }, [workflow, memberId, familyId, userId])

  const createMutation = useMutation({
    mutationFn: (body: components['schemas']['AgentTaskCreateRequest']) =>
      createAgentTask(body),
    onSuccess: (task, body) => {
      const session = useSessionStore.getState()
      if (task.member_id !== body.member_id || session.currentMemberId !== body.member_id) {
        queryClient.removeQueries({ queryKey: ['agent-references'] })
        queryClient.removeQueries({ queryKey: ['agent-trace'] })
        setSubmitError(new BusinessError(20002, '任务成员已变化，请重新选择', undefined, {}, 403))
        return
      }
      if (task.session_id) {
        sessions.current.set(`${userId}:${body.member_id}:${body.workflow}`, task.session_id)
      }
      setCurrentAgentTaskId(task.task_id)
      void navigate(`/agent/tasks/${encodeURIComponent(task.task_id)}`)
    },
    onError: setSubmitError,
  })

  function changeMember(value: string) {
    sessions.current.clear()
    setReference(null)
    setSymptom('')
    queryClient.removeQueries({ queryKey: ['agent-references'] })
    queryClient.removeQueries({ queryKey: ['agent-trace'] })
    queryClient.removeQueries({ queryKey: ['agent-preferences'] })
    queryClient.removeQueries({ queryKey: ['report', 'agent-task'] })
    const selected = members.find((member) => member.member_id === value)
    setCurrentMember(value, selected?.name ?? '当前成员')
  }

  function submit() {
    if (!familyId || !memberId || !reference) return
    const key = workflow === 'report_to_followup'
      ? 'report_id'
      : workflow === 'instruction_to_medication'
        ? 'order_id'
        : 'metric_id'
    const sessionKey = `${userId}:${memberId}:${workflow}`
    const sessionId = sessions.current.get(sessionKey)
    setSubmitError(null)
    createMutation.mutate({
      family_id: familyId,
      member_id: memberId,
      workflow,
      input: { [key]: reference },
      ...(sessionId ? { session_id: sessionId } : {}),
      ...(symptom.trim() ? { symptom_text: symptom.trim() } : {}),
    })
  }

  const mutationError = submitError ? toErrorViewModel(submitError) : null
  const referenceError = referencesQuery.error
    ? toErrorViewModel(referencesQuery.error)
    : null
  const currentMember = members.find((member) => member.member_id === memberId)

  return (
    <div className="agent-page">
      <section className="agent-hero" aria-labelledby="agent-page-title">
        <div className="agent-hero__copy">
          <span className="agent-hero__eyebrow">
            <SafetyCertificateOutlined aria-hidden="true" /> 多智能体协作 · 规则先行
          </span>
          <h2 id="agent-page-title">Agent 助手</h2>
          <p>从一份真实健康记录出发，让总控、专科 Agent 与确定性工具各就其位。</p>
        </div>
        <div className="agent-hero__meta" aria-label="能力边界">
          <span>3 条契约工作流</span>
          <strong>只解释证据，不替代诊疗</strong>
        </div>
      </section>

      <section className="agent-composer" aria-label="创建 Agent 任务">
        <div className="agent-composer__step">
          <div className="agent-composer__step-heading">
            <span>01</span>
            <div><h3>选择家庭成员</h3><p>任务、会话和结果都严格归属于该成员。</p></div>
          </div>
          <Select
            aria-label="Agent 任务成员"
            size="large"
            value={memberId ?? undefined}
            placeholder="选择家庭成员"
            loading={membersQuery.isLoading}
            options={members.map((member) => ({
              value: member.member_id,
              label: `${member.name} · ${member.family_role}`,
            }))}
            onChange={changeMember}
          />
        </div>

        <div className="agent-composer__step">
          <div className="agent-composer__step-heading">
            <span>02</span>
            <div><h3>选择任务类型</h3><p>每个任务只接收与之匹配的一种业务引用。</p></div>
          </div>
          <Radio.Group
            className="agent-workflows"
            value={workflow}
            onChange={(event) => setWorkflow(event.target.value as AgentWorkflow)}
          >
            {workflowOrder.map((value) => {
              const item = workflowDefinitions[value]
              const Icon = workflowIcons[value]
              return (
                <Radio key={value} value={value} className="agent-workflow">
                  <span className="agent-workflow__icon"><Icon aria-hidden="true" /></span>
                  <span className="agent-workflow__copy">
                    <strong>{item.label}</strong>
                    <small>{item.description}</small>
                  </span>
                </Radio>
              )
            })}
          </Radio.Group>
        </div>

        <div className="agent-composer__step agent-composer__step--last">
          <div className="agent-composer__step-heading">
            <span>03</span>
            <div><h3>核对资料与安全信息</h3><p>{definition.description}</p></div>
          </div>
          <label className="agent-field">
            <span>{definition.referenceLabel}</span>
            <Select
              aria-label={definition.referenceLabel}
              size="large"
              value={reference}
              placeholder={referencesQuery.isLoading ? '正在读取已授权资料' : definition.referenceEmpty}
              loading={referencesQuery.isLoading}
              disabled={!memberId || referencesQuery.isError}
              notFoundContent={referencesQuery.isLoading ? <Spin size="small" /> : definition.referenceEmpty}
              options={options}
              optionRender={(option) => {
                const item = options.find((candidate) => candidate.value === option.value)
                return <div className="agent-reference-option"><strong>{item?.label}</strong><small>{item?.description}</small></div>
              }}
              onChange={setReference}
            />
          </label>
          {partialReferenceCount > 0 ? (
            <Alert type="warning" showIcon message="部分报告详情暂不可用" description={`已保留 ${options.length} 份可核验报告；${partialReferenceCount} 份详情读取失败，不会用列表摘要替代已确认详情。`} action={<Button size="small" onClick={() => void referencesQuery.refetch()}>重试缺失详情</Button>} />
          ) : null}
          {referenceError ? (
            <Alert
              type={referenceError.permission ? 'warning' : 'error'}
              showIcon
              message={referenceError.permission ? '暂无访问权限' : referenceError.message}
              description={referenceError.permission ? '该成员未开放此工作流所需资料。' : referenceError.requestId}
            />
          ) : null}
          {!referencesQuery.isLoading && !referencesQuery.isError && options.length === 0 ? (
            <Alert type="info" showIcon message={definition.referenceEmpty} />
          ) : null}

          <div className="agent-composer__member" data-testid="agent-current-member">
            <span className="agent-composer__avatar"><UserOutlined aria-hidden="true" /></span>
            <div><small>本次任务所属成员</small><strong>{currentMember?.name ?? memberName ?? '尚未选择成员'}</strong></div>
            <span>{familyName ?? '当前家庭'}</span>
          </div>
          <label className="agent-field">
            <span>当前症状（可选）</span>
            <Input.TextArea
              aria-label="当前症状"
              value={symptom}
              maxLength={200}
              showCount
              rows={4}
              placeholder="例如：头晕、胸痛伴大汗。仅用于提交前的前置安全规则，不写入长期档案。"
              onChange={(event) => setSymptom(event.target.value)}
            />
          </label>
          <p className="agent-field__note">当前接口仅支持症状补充，不支持自由问题字段；普通提问不会被伪装成症状提交。</p>

          {mutationError ? (
            <Alert
              type={mutationError.permission ? 'warning' : 'error'}
              showIcon
              message={mutationError.permission ? '暂无访问权限' : '任务未能启动'}
              description={`${mutationError.message}${mutationError.requestId ? ` · request_id：${mutationError.requestId}` : ''}`}
            />
          ) : null}
          <div className="agent-composer__submit">
            <p><SafetyCertificateOutlined aria-hidden="true" /> 前置规则先检查急症；建议不会自动执行。</p>
            <Button
              type="primary"
              size="large"
              disabled={!memberId || !reference}
              loading={createMutation.isPending}
              onClick={submit}
            >
              启动智能分析 <ArrowRightOutlined aria-hidden="true" />
            </Button>
          </div>
        </div>
      </section>
      <AgentPreferencesPanel />
    </div>
  )
}
