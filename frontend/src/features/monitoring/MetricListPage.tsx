import { useQuery } from '@tanstack/react-query'
import { Button, Pagination } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { listMetrics } from '@/api/metric'
import { EmergencyInterruption } from '@/components/EmergencyInterruption'
import { EmptyState } from '@/components/EmptyState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { QueryError } from '@/features/shared/QueryError'
import { useCareScope } from '@/features/shared/useCareScope'
import { toErrorViewModel } from '@/utils/errors'
import { MetricTable } from './MetricTable'
import { MonitoringPage } from './MonitoringPage'
import { getMetricEmergency } from './monitoringUtils'

export function MetricListPage() {
  const { memberId, permitted, ...accessQuery } = useCareScope('metrics')
  const [page, setPage] = useState(1)
  const accessVerified = Boolean(
    memberId && permitted && !accessQuery.isFetching && !accessQuery.isError,
  )
  const query = useQuery({
    queryKey: ['metrics', memberId, page],
    queryFn: () => listMetrics({ member_id: memberId!, page, page_size: 20 }),
    // 权限复核或既有 403 都禁止发起读取；非权限异常仍沿用默认的一次重试。
    enabled: (current) => Boolean(
      accessVerified && !(current.state.error && toErrorViewModel(current.state.error).permission),
    ),
    staleTime: 30_000,
    refetchOnMount: 'always',
  })
  // useQuery 重取时仍保留旧 data；权限或记录复核完成前不得展示旧健康数据。
  const records = accessVerified && query.isSuccess && !query.isFetching ? query.data : undefined
  // 仅用于保留急症确认状态；suspended 会让组件在复核期间不渲染任何风险内容。
  const emergencyRecords = memberId && permitted && !accessQuery.isError && query.isSuccess
    ? query.data
    : undefined
  const emergencyKey = emergencyRecords ? getMetricEmergency(emergencyRecords.items) : null
  const needsReview = emergencyRecords?.items.some((item) => item.need_human_review) ?? false
  const recordPermissionDenied = Boolean(
    query.error && toErrorViewModel(query.error).permission,
  )

  return (
    <MonitoringPage
      title="每一次测量，都能回到原始记录"
      description="原值、原单位、测量条件和规则结果同屏核对；模拟来源始终明示，不以单次数值作诊断。"
      actions={accessVerified && !recordPermissionDenied ? <Link className="secondary-action" to="/metrics/entry">录入监测</Link> : undefined}
    >
      <section className="business-surface care-surface" aria-label="监测原始记录">
        {!memberId ? <EmptyState title="请先选择家庭与成员" /> : null}
        {memberId && (accessQuery.isLoading || accessQuery.isFetching) ? (
          <PageLoading label="正在核对监测记录权限" />
        ) : null}
        {memberId && accessQuery.isError ? (
          <QueryError error={accessQuery.error} onRetry={() => void accessQuery.refetch()} />
        ) : null}
        {memberId && accessQuery.isSuccess && !accessQuery.isFetching && !permitted ? (
          <NoPermission description="该成员未向你开放监测记录，或共享授权已失效。旧记录已隐藏。" />
        ) : null}
        {accessVerified && (query.isLoading || query.isFetching) ? (
          <PageLoading label="正在读取并复核监测记录" />
        ) : null}
        {accessVerified && query.isError ? (
          <QueryError error={query.error} onRetry={() => void query.refetch()} />
        ) : null}
        {emergencyRecords && emergencyKey ? (
          <EmergencyInterruption
            emergencyKey={emergencyKey}
            needHumanReview={needsReview}
            suspended={query.isFetching || accessQuery.isFetching}
          />
        ) : null}
        {records && !emergencyKey && records.items.length === 0 ? (
          <EmptyState title="暂无监测记录" description="可手工录入，或先预览合成模拟设备数据。" />
        ) : null}
        {records && !emergencyKey && records.items.length > 0 ? (
          <>
            <div className="surface-heading">
              <div><h3>监测记录</h3><p>按服务端分页展示，共 {records.total} 条；时间统一为 Asia/Shanghai。</p></div>
              <Button onClick={() => void query.refetch()}>刷新</Button>
            </div>
            <MetricTable items={records.items} loading={query.isRefetching} />
            <Pagination
              className="care-pagination"
              current={records.page}
              pageSize={records.page_size}
              total={records.total}
              showSizeChanger={false}
              onChange={setPage}
            />
          </>
        ) : null}
      </section>
    </MonitoringPage>
  )
}
