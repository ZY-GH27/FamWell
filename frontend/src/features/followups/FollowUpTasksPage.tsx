import { CalendarOutlined, CheckOutlined, ClockCircleOutlined } from '@ant-design/icons'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Alert, Button, DatePicker, Modal, Tag } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getFollowUps, updateFollowUp } from '@/api/followup'
import { EmptyState } from '@/components/EmptyState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { QueryError } from '@/features/shared/QueryError'
import { useCareScope } from '@/features/shared/useCareScope'
import { toErrorViewModel } from '@/utils/errors'
import { formatDateTime } from '@/utils/time'
import type { components } from '@/types/api'
import { FollowUpPage } from './FollowUpPage'

type FollowUp = components['schemas']['FollowUp']
const statusLabels: Record<FollowUp['status'], string> = {
  suggested: '待确认', pending: '待复查', completed: '已完成', cancelled: '已取消',
}

export function FollowUpTasksPage() {
  const { memberId, canWrite, permitted, ...accessQuery } = useCareScope('follow_ups')
  const [rescheduling, setRescheduling] = useState<FollowUp>()
  const [dueAt, setDueAt] = useState<Dayjs>()
  const tasksQuery = useQuery({
    queryKey: ['followUps', memberId],
    queryFn: () => getFollowUps({ member_id: memberId!, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && permitted),
  })
  const mutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: components['schemas']['FollowUpPatchRequest'] }) => updateFollowUp(id, patch),
    onSuccess: async () => {
      setRescheduling(undefined)
      await tasksQuery.refetch()
    },
    onError: async (error) => {
      const view = toErrorViewModel(error)
      if (view.validation || view.message.includes('状态')) await tasksQuery.refetch()
    },
  })

  function changeStatus(task: FollowUp, status: FollowUp['status']) {
    mutation.mutate({ id: task.id, patch: { status } })
  }

  return (
    <FollowUpPage title="复查任务，逐项确认与接续" description="建议任务先确认为待复查；完成与改期均回写服务端，状态冲突会重新拉取，照护者保持只读。">
      <section className="business-surface care-surface">
        <div className="surface-heading"><div><h3>复查与随访待办</h3><p>所有时间按 Asia/Shanghai 展示；建议不会自动变成任务。</p></div><Link className="text-action" to="/follow-ups/questionnaire">填写随访问卷</Link></div>
        {!memberId ? <EmptyState title="请先选择家庭与成员" /> : null}
        {memberId && accessQuery.isLoading ? <PageLoading label="正在核对复查任务权限" /> : null}
        {memberId && accessQuery.isError ? <QueryError error={accessQuery.error} onRetry={() => void accessQuery.refetch()} /> : null}
        {memberId && accessQuery.isSuccess && !permitted ? <NoPermission /> : null}
        {memberId && permitted && !canWrite ? <Alert type="info" showIcon message="已获授权 · 只读" description="可查看被照护成员的待办，确认、完成和改期仅本人操作。" /> : null}
        {memberId && permitted && tasksQuery.isLoading ? <PageLoading label="正在读取复查任务" /> : null}
        {memberId && permitted && tasksQuery.isError ? <QueryError error={tasksQuery.error} onRetry={() => void tasksQuery.refetch()} /> : null}
        {mutation.isError ? <Alert type="warning" showIcon message="任务状态未更新，已重新核对" description={toErrorViewModel(mutation.error).message} /> : null}
        {tasksQuery.isSuccess && tasksQuery.data.items.length === 0 ? <EmptyState title="暂无复查任务" description="可从慢病计划复查日或报告建议中确认创建。" /> : null}
        <div className="followup-task-list">
          {tasksQuery.data?.items.map((task) => (
            <article className="followup-task" key={task.id}>
              <div className="followup-task__icon">{task.status === 'completed' ? <CheckOutlined /> : task.status === 'suggested' ? <ClockCircleOutlined /> : <CalendarOutlined />}</div>
              <div className="followup-task__content"><div><h3>{task.title}</h3><Tag>{statusLabels[task.status]}</Tag></div><p>计划时间：{formatDateTime(task.due_at)}</p><small>创建时间：{formatDateTime(task.created_at)}</small></div>
              {canWrite ? (
                <div className="followup-task__actions">
                  {task.status === 'suggested' ? <Button type="primary" loading={mutation.isPending} onClick={() => changeStatus(task, 'pending')}>确认为待复查</Button> : null}
                  {task.status === 'pending' ? <><Button loading={mutation.isPending} onClick={() => changeStatus(task, 'completed')}>完成</Button><Button onClick={() => { setRescheduling(task); setDueAt(dayjs(task.due_at)) }}>改期</Button></> : null}
                  {task.status === 'pending' ? <Link className="text-action" to={`/follow-ups/questionnaire?follow_up_id=${task.id}`}>填写问卷</Link> : null}
                  {task.status === 'completed' ? <Link className="text-action" to={`/follow-ups/summary?follow_up_id=${task.id}`}>查看摘要</Link> : null}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </section>
      <Modal
        title="调整复查时间"
        open={Boolean(rescheduling)}
        onCancel={() => setRescheduling(undefined)}
        onOk={() => {
          if (rescheduling && dueAt) mutation.mutate({ id: rescheduling.id, patch: { due_at: dueAt.toISOString() } })
        }}
        okButtonProps={{ disabled: !dueAt, loading: mutation.isPending }}
        okText="确认改期"
      >
        <p>仅修改本次复查安排，不改变医生医嘱或慢病目标。</p>
        <DatePicker style={{ width: '100%' }} showTime={{ format: 'HH:mm' }} value={dueAt} onChange={(value) => setDueAt(value ?? undefined)} />
      </Modal>
    </FollowUpPage>
  )
}
