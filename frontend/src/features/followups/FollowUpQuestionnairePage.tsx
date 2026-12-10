import { useMutation, useQuery } from '@tanstack/react-query'
import { Alert, Button, Form, Input, Radio, Select } from 'antd'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { completeFollowUpQuestionnaire, getFollowUps } from '@/api/followup'
import { EmptyState } from '@/components/EmptyState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { QueryError } from '@/features/shared/QueryError'
import { useCareScope } from '@/features/shared/useCareScope'
import { toErrorViewModel } from '@/utils/errors'
import { formatDateTime } from '@/utils/time'
import type { components } from '@/types/api'
import { FollowUpPage } from './FollowUpPage'
import { FollowUpSummaryCard } from './FollowUpSummaryCard'

interface QuestionnaireForm {
  monitored_as_planned: boolean
  review_scheduled: boolean
  concerns: string
}

export function FollowUpQuestionnairePage() {
  const { memberId, canWrite, permitted, ...accessQuery } = useCareScope('follow_ups')
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedId = searchParams.get('follow_up_id') ?? undefined
  const [result, setResult] = useState<components['schemas']['FollowUpQuestionnaireResult']>()
  const tasksQuery = useQuery({
    queryKey: ['followUps', memberId],
    queryFn: () => getFollowUps({ member_id: memberId!, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && permitted),
  })
  const selectedTask = tasksQuery.data?.items.find((task) => task.id === selectedId)
  const mutation = useMutation({
    mutationFn: ({ id, answers }: { id: string; answers: components['schemas']['FollowUpAnswers'] }) => completeFollowUpQuestionnaire(id, answers),
    onSuccess: async (data) => {
      setResult(data)
      await tasksQuery.refetch()
    },
    onError: () => { void tasksQuery.refetch() },
  })

  useEffect(() => {
    setResult(undefined)
    mutation.reset()
  }, [selectedId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(values: QuestionnaireForm) {
    if (!selectedTask || selectedTask.status !== 'pending') return
    await mutation.mutateAsync({
      id: selectedTask.id,
      answers: {
        monitored_as_planned: values.monitored_as_planned,
        review_scheduled: values.review_scheduled,
        concerns_for_doctor: values.concerns.split('\n').map((line) => line.trim()).filter(Boolean),
      },
    })
  }

  return (
    <FollowUpPage title="随访问卷，由本人确认作答" description="仅待复查任务可提交；已提交不可重复，状态冲突会重新读取，医学决策保留人工复核。">
      <section className="business-surface care-surface questionnaire-workspace">
        {!memberId ? <EmptyState title="请先选择家庭与成员" /> : null}
        {memberId && accessQuery.isLoading ? <PageLoading label="正在核对问卷权限" /> : null}
        {memberId && accessQuery.isError ? <QueryError error={accessQuery.error} onRetry={() => void accessQuery.refetch()} /> : null}
        {memberId && accessQuery.isSuccess && !permitted ? <NoPermission /> : null}
        {memberId && permitted && tasksQuery.isLoading ? <PageLoading label="正在读取可填写任务" /> : null}
        {memberId && permitted && tasksQuery.isError ? <QueryError error={tasksQuery.error} onRetry={() => void tasksQuery.refetch()} /> : null}
        {tasksQuery.isSuccess ? (
          <>
            <Form.Item label="选择复查任务" required>
              <Select
                aria-label="随访问卷任务"
                placeholder="请选择待复查任务"
                value={selectedId}
                onChange={(value) => setSearchParams({ follow_up_id: value })}
                options={tasksQuery.data.items.map((task) => ({ value: task.id, label: `${task.title} · ${formatDateTime(task.due_at)} · ${task.status}` }))}
              />
            </Form.Item>
            {!selectedTask ? <EmptyState compact title="请选择一项复查任务" description="只有 pending 状态可由本人填写；completed 仅可查看摘要。" /> : null}
            {selectedTask?.status === 'suggested' ? <Alert type="info" showIcon message="该任务仍为建议" description="请先在复查任务页确认为待复查，再填写问卷。" action={<Link className="text-action" to="/follow-ups/tasks">前往确认</Link>} /> : null}
            {selectedTask?.status === 'completed' && !result ? <Alert type="success" showIcon message="该问卷已提交，不能重复填写" action={<Link className="text-action" to={`/follow-ups/summary?follow_up_id=${selectedTask.id}`}>查看随访摘要</Link>} /> : null}
            {selectedTask?.status === 'cancelled' ? <Alert type="info" showIcon message="已取消任务不可填写问卷" /> : null}
            {selectedTask?.status === 'pending' && !canWrite ? <Alert type="info" showIcon message="已获授权 · 只读" description="照护者可查看任务，但问卷仅成员本人填写。" /> : null}
            {selectedTask?.status === 'pending' && canWrite && !result ? (
              <Form<QuestionnaireForm> key={selectedTask.id} layout="vertical" onFinish={(values) => void submit(values)} disabled={mutation.isPending} className="questionnaire-form">
                <Form.Item name="monitored_as_planned" label="近期是否按计划完成监测？" rules={[{ required: true, message: '请选择是或否' }]}>
                  <Radio.Group options={[{ value: true, label: '是，已按计划监测' }, { value: false, label: '否，未完全按计划' }]} optionType="button" buttonStyle="solid" />
                </Form.Item>
                <Form.Item name="review_scheduled" label="是否已安排线下复查？" rules={[{ required: true, message: '请选择是或否' }]}>
                  <Radio.Group options={[{ value: true, label: '是，已安排' }, { value: false, label: '否，未安排' }]} optionType="button" buttonStyle="solid" />
                </Form.Item>
                <Form.Item name="concerns" label="准备咨询医生的问题（每行一条）" rules={[{ required: true, message: '请至少填写一条；无其他问题可填写“暂无”' }]}>
                  <Input.TextArea rows={4} maxLength={600} showCount placeholder="例如：复查需要准备哪些资料？" />
                </Form.Item>
                <Button type="primary" htmlType="submit" loading={mutation.isPending}>提交随访问卷</Button>
              </Form>
            ) : null}
            {mutation.isError ? <Alert type="warning" showIcon message="问卷未提交，已重新核对任务状态" description={toErrorViewModel(mutation.error).message} /> : null}
            {result ? <FollowUpSummaryCard result={result} /> : null}
          </>
        ) : null}
      </section>
    </FollowUpPage>
  )
}
