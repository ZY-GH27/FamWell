import { BellOutlined, LockOutlined, TeamOutlined } from '@ant-design/icons'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Alert, Button, Empty, Tag } from 'antd'
import { useState } from 'react'
import {
  createCaregiverNotification,
  getFollowUps,
  listCaregiverNotifications,
  retryCaregiverNotification,
} from '@/api/followup'
import { listMetrics } from '@/api/metric'
import { PageLoading } from '@/components/PageLoading'
import { QueryError } from '@/features/shared/QueryError'
import { useCareScope, type CareScope } from '@/features/shared/useCareScope'
import { toErrorViewModel } from '@/utils/errors'
import { formatDateTime } from '@/utils/time'
import type { components } from '@/types/api'
import { FollowUpPage } from './FollowUpPage'
import { RiskTag } from '@/components/RiskTag'
import { UnitValue } from '@/components/UnitValue'

const scopeLabels: Record<CareScope, string> = {
  metrics: '监测记录', follow_ups: '随访任务', reports: '体检报告', medications: '用药记录', notifications: '站内通知',
}
const scopeOrder: CareScope[] = ['metrics', 'follow_ups', 'reports', 'medications', 'notifications']

export function CaregiverTasksPage() {
  const { memberId, memberName, access, canWrite, ...accessQuery } = useCareScope()
  const [notice, setNotice] = useState<string>()
  // useQuery 在重取时仍保留旧 data；复核完成前不得用它开放查询或渲染敏感缓存。
  const verifiedAccess = accessQuery.isFetching || accessQuery.isError ? undefined : access
  const active = (scope: CareScope) => verifiedAccess?.[scope] === 'active'
  const metricsQuery = useQuery({
    queryKey: ['metrics', memberId, 'caregiver'],
    queryFn: () => listMetrics({ member_id: memberId!, page: 1, page_size: 10 }),
    enabled: Boolean(memberId && active('metrics')),
  })
  const followUpsQuery = useQuery({
    queryKey: ['followUps', memberId, 'caregiver'],
    queryFn: () => getFollowUps({ member_id: memberId!, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && active('follow_ups')),
  })
  const notificationsQuery = useQuery({
    queryKey: ['caregiverNotifications', memberId],
    queryFn: () => listCaregiverNotifications({ member_id: memberId!, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && active('notifications')),
  })
  const createMutation = useMutation({
    mutationFn: createCaregiverNotification,
    onSuccess: async (result) => {
      setNotice(result.recipient_count === 0 ? '无人授权接收，未创建成功送达提醒。' : `已按授权创建 ${result.recipient_count} 个接收者的站内提醒，具体状态见列表。`)
      await notificationsQuery.refetch()
    },
  })
  const retryMutation = useMutation({
    mutationFn: retryCaregiverNotification,
    onSuccess: async () => { await notificationsQuery.refetch() },
  })

  function notify(task: components['schemas']['FollowUp']) {
    setNotice(undefined)
    createMutation.mutate({ member_id: task.member_id, resource_id: task.id, kind: 'follow_up' })
  }

  return (
    <FollowUpPage title="照护者任务与授权边界" description={`正在查看 ${memberName ?? '被照护成员'} 的待办；每个区块独立标明授权，不用通知权限代替源数据权限。`}>
      <section className="caregiver-scope-strip" aria-label="成员授权范围">
        <TeamOutlined />
        {verifiedAccess ? scopeOrder.map((scope) => <span key={scope} className={active(scope) ? 'is-active' : 'is-inactive'}>{active(scope) ? <BellOutlined /> : <LockOutlined />}{scopeLabels[scope]}：{active(scope) ? '已获授权' : '未获授权'}</span>) : <span className="is-inactive"><LockOutlined />授权复核中或不可用，旧授权与资料已隐藏</span>}
      </section>
      {accessQuery.isFetching ? <PageLoading label="正在核对照护者授权" /> : null}
      {accessQuery.isError || (!accessQuery.isFetching && !verifiedAccess) ? <QueryError error={accessQuery.error} permissionDescription="无法复核该成员的授权范围，已隐藏全部任务与通知。" /> : null}
      {verifiedAccess ? (
        <>
          {notice ? <Alert type={notice.startsWith('无人') ? 'warning' : 'info'} showIcon message={notice} /> : null}
          {createMutation.isError ? <Alert type="error" showIcon message="站内提醒未创建" description={toErrorViewModel(createMutation.error).message} /> : null}
          <div className="caregiver-grid">
            <section className="business-surface care-surface caregiver-section">
              <div className="surface-heading"><div><h3>待复查任务</h3><p>查看源任务需 follow_ups 授权，通知权限本身不够。</p></div><Tag>{active('follow_ups') ? '已获授权' : '未获授权'}</Tag></div>
              {!active('follow_ups') ? <Empty description="未获随访任务授权" /> : null}
              {active('follow_ups') && followUpsQuery.isLoading ? <PageLoading /> : null}
              {active('follow_ups') && followUpsQuery.isError ? <QueryError error={followUpsQuery.error} onRetry={() => void followUpsQuery.refetch()} /> : null}
              {active('follow_ups') && followUpsQuery.isSuccess && followUpsQuery.data.items.length === 0 ? <Empty description="暂无被照护成员待办" /> : null}
              <div className="caregiver-task-list">
                {active('follow_ups') && followUpsQuery.isSuccess ? followUpsQuery.data.items.map((task) => (
                  <article key={task.id}><div><strong>{task.title}</strong><span>{formatDateTime(task.due_at)} · {task.status}</span></div>{canWrite && active('notifications') && task.status === 'pending' ? <Button size="small" loading={createMutation.isPending} onClick={() => notify(task)}>创建站内提醒</Button> : null}</article>
                )) : null}
              </div>
            </section>
            <section className="business-surface care-surface caregiver-section">
              <div className="surface-heading"><div><h3>近期监测</h3><p>仅显示 metrics 已授权的原始记录。</p></div><Tag>{active('metrics') ? '已获授权' : '未获授权'}</Tag></div>
              {!active('metrics') ? <Empty description="未获监测记录授权" /> : null}
              {active('metrics') && metricsQuery.isLoading ? <PageLoading /> : null}
              {active('metrics') && metricsQuery.isError ? <QueryError error={metricsQuery.error} onRetry={() => void metricsQuery.refetch()} /> : null}
              {active('metrics') && metricsQuery.isSuccess && metricsQuery.data.items.length === 0 ? <Empty description="暂无监测记录" /> : null}
              <div className="caregiver-metric-list">
                {active('metrics') && metricsQuery.isSuccess ? metricsQuery.data.items.map((metric) => <article key={metric.metric_id}><div><strong>{metric.metric_name}</strong><UnitValue value={metric.value} unit={metric.unit} /></div><span>{formatDateTime(metric.measured_at)}</span><RiskTag level={metric.risk_level} /></article>) : null}
              </div>
            </section>
            <section className="business-surface care-surface caregiver-section caregiver-section--wide">
              <div className="surface-heading"><div><h3>站内通用提醒</h3><p>本人可查看 sent / failed / attempts 并重试失败；照护者不可重试。</p></div><Tag>{active('notifications') ? '已获授权' : '未获授权'}</Tag></div>
              {!active('notifications') ? <Empty description="未获站内通知授权" /> : null}
              {active('notifications') && notificationsQuery.isLoading ? <PageLoading /> : null}
              {active('notifications') && notificationsQuery.isError ? <QueryError error={notificationsQuery.error} onRetry={() => void notificationsQuery.refetch()} /> : null}
              {active('notifications') && notificationsQuery.isSuccess && notificationsQuery.data.items.length === 0 ? <Empty description="暂无站内提醒；创建前请确认已有授权接收者" /> : null}
              {retryMutation.isError ? <Alert type="error" showIcon message="重试未完成" description={toErrorViewModel(retryMutation.error).message} /> : null}
              <div className="notification-list">
                {active('notifications') && notificationsQuery.isSuccess ? notificationsQuery.data.items.map((notification) => (
                  <article key={notification.id}>
                    <div><strong>{notification.payload.message}</strong><span>{notification.kind} · {formatDateTime(notification.created_at)}</span></div>
                    <div className="notification-status"><Tag color={notification.status === 'sent' ? 'success' : notification.status === 'failed' ? 'error' : 'default'}>{notification.status}</Tag><span>attempts：{notification.attempts}</span></div>
                    {notification.failure_reason ? <p>{notification.failure_reason}</p> : null}
                    {canWrite && notification.status === 'failed' ? <Button size="small" loading={retryMutation.isPending} onClick={() => retryMutation.mutate(notification.id)}>重试失败通知</Button> : null}
                  </article>
                )) : null}
              </div>
            </section>
          </div>
        </>
      ) : null}
    </FollowUpPage>
  )
}
