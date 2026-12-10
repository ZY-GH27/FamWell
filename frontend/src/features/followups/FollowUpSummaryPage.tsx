import { useQuery } from '@tanstack/react-query'
import { Select } from 'antd'
import { useSearchParams } from 'react-router-dom'
import { getFollowUps, getFollowUpSummary } from '@/api/followup'
import { EmptyState } from '@/components/EmptyState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { QueryError } from '@/features/shared/QueryError'
import { useCareScope } from '@/features/shared/useCareScope'
import { formatDateTime } from '@/utils/time'
import { FollowUpPage } from './FollowUpPage'
import { FollowUpSummaryCard } from './FollowUpSummaryCard'

export function FollowUpSummaryPage() {
  const { memberId, permitted, ...accessQuery } = useCareScope('follow_ups')
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedId = searchParams.get('follow_up_id') ?? undefined
  const tasksQuery = useQuery({
    queryKey: ['followUps', memberId],
    queryFn: () => getFollowUps({ member_id: memberId!, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && permitted),
  })
  const completed = (tasksQuery.data?.items ?? []).filter((task) => task.status === 'completed')
  const summaryQuery = useQuery({
    queryKey: ['followUpSummary', memberId, selectedId],
    queryFn: () => getFollowUpSummary(selectedId!),
    enabled: Boolean(memberId && permitted && selectedId && completed.some((task) => task.id === selectedId)),
  })

  return (
    <FollowUpPage title="随访摘要，保留人工复核边界" description="只读取服务端结构化摘要，不展示模型推理；照护者需具备 follow_ups 授权。">
      <section className="business-surface care-surface">
        {!memberId ? <EmptyState title="请先选择家庭与成员" /> : null}
        {memberId && accessQuery.isLoading ? <PageLoading label="正在核对摘要权限" /> : null}
        {memberId && accessQuery.isError ? <QueryError error={accessQuery.error} onRetry={() => void accessQuery.refetch()} /> : null}
        {memberId && accessQuery.isSuccess && !permitted ? <NoPermission /> : null}
        {memberId && permitted && tasksQuery.isLoading ? <PageLoading label="正在读取已完成随访" /> : null}
        {memberId && permitted && tasksQuery.isError ? <QueryError error={tasksQuery.error} onRetry={() => void tasksQuery.refetch()} /> : null}
        {tasksQuery.isSuccess ? (
          <>
            <div className="surface-heading"><div><h3>选择已完成随访</h3><p>摘要与问卷任务一一对应，不以其他任务内容补齐。</p></div></div>
            <Select
              aria-label="随访摘要任务"
              placeholder="选择已完成任务"
              value={selectedId}
              onChange={(value) => setSearchParams({ follow_up_id: value })}
              options={completed.map((task) => ({ value: task.id, label: `${task.title} · ${formatDateTime(task.due_at)}` }))}
            />
            {!selectedId ? <EmptyState compact title={completed.length ? '请选择一项随访摘要' : '暂无已完成随访'} /> : null}
            {summaryQuery.isLoading ? <PageLoading label="正在读取随访摘要" /> : null}
            {summaryQuery.isError ? <QueryError error={summaryQuery.error} onRetry={() => void summaryQuery.refetch()} /> : null}
            {summaryQuery.data ? <FollowUpSummaryCard result={summaryQuery.data} /> : null}
          </>
        ) : null}
      </section>
    </FollowUpPage>
  )
}
