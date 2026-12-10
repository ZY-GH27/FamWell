import { ArrowRightOutlined, FileSearchOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Button, Tag } from 'antd'
import { Link } from 'react-router-dom'
import { listReports } from '@/api/report'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { QueryPartialNotice } from '@/components/QueryPartialNotice'
import { TaskStatus } from '@/components/TaskStatus'
import { formatDate, formatDateTime } from '@/utils/time'
import { toErrorViewModel } from '@/utils/errors'
import { useMemberAccess } from '../shared/useMemberAccess'
import { ReportPageHeader } from './ReportPageHeader'

export function ReportsPage() {
  const { memberId, canWriteReports, canReadReports, access, ...accessQuery } = useMemberAccess()
  const query = useQuery({
    queryKey: ['reports', memberId],
    queryFn: () => listReports({ member_id: memberId!, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && canReadReports && !accessQuery.isFetching),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: (current) =>
      current.state.data?.items.some((item) => ['uploaded', 'processing'].includes(item.status))
        ? 5_000
        : false,
  })
  const items = query.isError || query.isFetching ? [] : (query.data?.items ?? [])

  if (accessQuery.isLoading || accessQuery.isFetching) return <PageLoading label="正在核对报告访问权限" />
  if (accessQuery.isError) {
    const error = toErrorViewModel(accessQuery.error)
    return <div className="business-page">{error.permission ? <NoPermission description="共享授权不可用，原报告缓存已清理。" /> : <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void accessQuery.refetch()} />}</div>
  }
  if (!canReadReports) {
    return <div className="business-page"><NoPermission description={access?.reports === 'revoked' ? '共享已被撤销，原报告缓存已清理。' : undefined} /></div>
  }

  return (
    <div className="business-page report-page">
      <ReportPageHeader
        eyebrow="连续健康记录 · 来源可追溯"
        title="体检报告"
        description="查看每份报告的处理状态，从 OCR 人工核对继续到客观解读与复查安排。未确认内容不会进入正式健康档案。"
        stage="upload"
        actions={canWriteReports ? <Link className="primary-action" to="/reports/upload"><PlusOutlined />上传新报告</Link> : null}
      />
      <section className="business-surface report-list-surface">
        <div className="surface-heading">
          <div><h3>报告档案</h3><p>共 {query.data?.total ?? 0} 份 · 处理中的报告会每 5 秒复核一次状态</p></div>
          <Button icon={<ReloadOutlined />} loading={query.isFetching} onClick={() => void query.refetch()}>刷新状态</Button>
        </div>
        {query.isSuccess ? <QueryPartialNotice total={query.data.total} itemCount={items.length} noun="报告" /> : null}
        {query.isLoading || query.isFetching ? <PageLoading label="正在读取报告列表" /> : query.isError ? (
          toErrorViewModel(query.error).permission ? <NoPermission /> : <ErrorState message={toErrorViewModel(query.error).message} requestId={toErrorViewModel(query.error).requestId} timeout={toErrorViewModel(query.error).timeout} onRetry={() => void query.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState
            title="暂无体检报告"
            description="上传合成或严格脱敏报告后，文件解析、确认和解读状态都会保留在这里。"
            action={canWriteReports ? <Link className="primary-action" to="/reports/upload"><PlusOutlined />上传第一份报告</Link> : undefined}
          />
        ) : (
          <div className="report-record-grid">
            {items.map((report) => {
              const target = report.status === 'completed'
                ? `/reports/${report.report_id}/interpretation`
                : `/reports/${report.report_id}/confirm`
              const action = report.status === 'need_confirmation'
                ? '核对 OCR 结果'
                : report.status === 'completed'
                  ? '查看报告解读'
                  : report.status === 'failed'
                    ? '查看失败与重试'
                    : '查看处理进度'
              return (
                <article className="report-record-card" key={report.report_id} data-testid={`report-record-${report.report_id}`}>
                  <div className="report-record-card__top">
                    <span className="report-record-card__icon"><FileSearchOutlined /></span>
                    <TaskStatus status={report.status} />
                  </div>
                  <div>
                    <h3>{report.title}</h3>
                    <p>报告日期：{formatDate(report.report_date)}</p>
                    <p>上传时间：{formatDateTime(report.created_at)}</p>
                  </div>
                  <div className="report-record-card__footer">
                    <Tag>{report.report_id.slice(0, 8)}</Tag>
                    <Link className="text-action" to={target}>{action}<ArrowRightOutlined /></Link>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
