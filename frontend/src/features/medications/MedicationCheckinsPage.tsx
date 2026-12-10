import {
  BellOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  LineChartOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Empty, message } from 'antd'
import dayjs from 'dayjs'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  createMedicationCheckin,
  getMedicationNotifications,
  getMedicationPlans,
  type MedicationPlan,
} from '@/api/medication'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { useSessionStore } from '@/stores/session'
import { formatDateTime } from '@/utils/time'
import { toErrorViewModel } from '@/utils/errors'
import { CheckinPlanCard } from './CheckinPlanCard'
import { MedicationPageHeader, MedicationNavigation } from './MedicationPageHeader'
import { MedicationReadOnlyNotice } from './MedicationReadOnlyNotice'
import {
  medicationPermissionDescription,
  planBelongsToShanghaiDay,
  startOfShanghaiDay,
  toHalfOpenIsoRange,
} from './medicationUtils'
import { useMedicationAccess, useMedicationPermissionCleanup } from './useMedicationAccess'

export function MedicationCheckinsPage() {
  const memberName = useSessionStore((state) => state.currentMemberName)
  const {
    memberId,
    access,
    canReadMedications,
    canWriteMedications,
    canReadNotifications,
    ...accessQuery
  } = useMedicationAccess()
  const queryClient = useQueryClient()
  const [messageApi, contextHolder] = message.useMessage()
  const [submittingPlanId, setSubmittingPlanId] = useState<string | null>(null)
  const today = startOfShanghaiDay(dayjs())
  const range = toHalfOpenIsoRange(today.subtract(1, 'day'), today.add(1, 'day'))
  const plansQuery = useQuery({
    queryKey: ['medicationPlans', 'checkins', memberId, range.from, range.to],
    queryFn: () => getMedicationPlans(memberId!, { ...range, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && canReadMedications && !accessQuery.isFetching),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const notificationsQuery = useQuery({
    queryKey: ['medicationNotifications', memberId],
    queryFn: () => getMedicationNotifications({ member_id: memberId!, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && canReadMedications && canReadNotifications && !accessQuery.isFetching),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: 60_000,
  })
  useMedicationPermissionCleanup(accessQuery.error, plansQuery.error, notificationsQuery.error)

  useEffect(() => {
    setSubmittingPlanId(null)
  }, [memberId])

  const plans = plansQuery.isError || plansQuery.isFetching ? [] : (plansQuery.data?.items ?? [])
  const todayPlans = plans.filter((plan) => planBelongsToShanghaiDay(plan, today))
  const previousPlans = plans.filter((plan) => !planBelongsToShanghaiDay(plan, today))
  const taken = todayPlans.filter((plan) => plan.status === 'taken').length
  const missed = todayPlans.filter((plan) => plan.status === 'missed').length
  const pending = todayPlans.filter((plan) => plan.status === 'pending').length

  async function refreshAfterWrite() {
    await Promise.all([
      plansQuery.refetch(),
      canReadNotifications ? notificationsQuery.refetch() : Promise.resolve(),
      queryClient.invalidateQueries({ queryKey: ['medicationAdherence'] }),
      queryClient.invalidateQueries({ queryKey: ['medicationPlans', 'calendar'] }),
    ])
  }

  async function checkin(
    plan: MedicationPlan,
    status: 'taken' | 'skipped',
    actualAt?: string,
  ) {
    if (!canWriteMedications || !plan.can_checkin) return
    setSubmittingPlanId(plan.plan_id)
    try {
      await createMedicationCheckin({
        plan_id: plan.plan_id,
        scheduled_at: plan.scheduled_at,
        status,
        ...(status === 'taken' ? { actual_at: actualAt } : {}),
      })
      await refreshAfterWrite()
      messageApi.success(status === 'taken' ? '已服事实已保存，提醒和依从性已更新。' : '本次跳过已保存，提醒和统计状态已更新。')
    } catch (reason: unknown) {
      // 写请求结果未知时只回查，不自动重放打卡，避免重复提交或误改状态。
      const refreshed = await plansQuery.refetch()
      const latest = refreshed.data?.items.find((item) => item.plan_id === plan.plan_id)
      if (latest?.status === status) {
        await refreshAfterWrite()
        messageApi.success('已回查到原打卡结果，未重复提交。')
        return
      }
      throw reason
    } finally {
      setSubmittingPlanId(null)
    }
  }

  let content: React.ReactNode
  if (!memberId) {
    content = <EmptyState title="请先选择家庭与成员" />
  } else if (accessQuery.isLoading || accessQuery.isFetching) {
    content = <PageLoading label="正在核对打卡与提醒权限" />
  } else if (accessQuery.isError) {
    const error = toErrorViewModel(accessQuery.error)
    content = error.permission
      ? <NoPermission description={medicationPermissionDescription(access)} />
      : <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void accessQuery.refetch()} />
  } else if (!canReadMedications) {
    content = <NoPermission description={medicationPermissionDescription(access)} />
  } else if (plansQuery.isLoading || plansQuery.isFetching) {
    content = <PageLoading label="正在读取今日计划与可补记记录" />
  } else if (plansQuery.isError) {
    const error = toErrorViewModel(plansQuery.error)
    content = error.permission
      ? <NoPermission description="授权已变化，旧计划、打卡和提醒缓存已清理。" />
      : <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void plansQuery.refetch()} />
  } else {
    content = (
      <>
        {!canWriteMedications ? <MedicationReadOnlyNotice /> : null}
        <section className="checkin-summary" aria-label="今日用药概览">
          <div><span>上海日期</span><strong>{today.format('M 月 D 日')}</strong><small>{today.format('dddd')}</small></div>
          <div><span>待服</span><strong>{pending}</strong><small>以计划状态为准</small></div>
          <div><span>已服</span><strong>{taken}</strong><small>真实打卡记录</small></div>
          <div><span>漏服</span><strong>{missed}</strong><small>超时由后端标记</small></div>
        </section>
        <Alert
          type="info"
          showIcon
          message="打卡规则"
          description="计划时间超过 2 小时由后端记为漏服；计划时间起 24 小时内可按规则补记已有事实。已服必须填写实际时间，超过时限由后端拒绝。"
        />
        <div className="checkin-layout">
          <section className="business-surface checkin-list-surface">
            <div className="surface-heading">
              <div><h3>今日用药</h3><p>仅展示当前成员已授权计划；重复打卡由后端按原计划核对。</p></div>
              <Button icon={<ReloadOutlined />} onClick={() => void refreshAfterWrite()}>刷新状态</Button>
            </div>
            {todayPlans.length === 0 ? (
              <EmptyState title="暂无今日打卡计划" description="已确认固定每日医嘱的当日计划会在这里出现。" />
            ) : (
              <div className="checkin-plan-list">
                {todayPlans.map((plan) => (
                  <CheckinPlanCard key={plan.plan_id} plan={plan} canWrite={canWriteMedications} submitting={submittingPlanId === plan.plan_id} onCheckin={checkin} onRefresh={() => plansQuery.refetch()} />
                ))}
              </div>
            )}
            {previousPlans.length > 0 ? (
              <div className="previous-checkins">
                <h3>昨日记录与补记</h3>
                <p>是否仍可补记完全由后端 can_checkin 与 checkin_deadline 决定。</p>
                <div className="checkin-plan-list">
                  {previousPlans.map((plan) => (
                    <CheckinPlanCard key={plan.plan_id} plan={plan} canWrite={canWriteMedications} submitting={submittingPlanId === plan.plan_id} onCheckin={checkin} onRefresh={() => plansQuery.refetch()} />
                  ))}
                </div>
              </div>
            ) : null}
          </section>

          <aside className="business-surface medication-reminders" aria-label="站内待服提醒">
            <div className="surface-heading"><div><h3><BellOutlined />待处理提醒</h3><p>仅站内提醒，不表示短信或推送已经发送。</p></div></div>
            {!canReadNotifications ? (
              <Alert type="info" showIcon message="未授权查看站内提醒" description="提醒需要独立的 notifications 权限；用药计划仍按 medications 权限展示。" />
            ) : notificationsQuery.isLoading || notificationsQuery.isFetching ? (
              <PageLoading label="正在读取待处理提醒" />
            ) : notificationsQuery.isError ? (
              toErrorViewModel(notificationsQuery.error).permission
                ? <NoPermission description={medicationPermissionDescription(access, 'notifications') ?? '提醒授权已变化，旧提醒已清理。'} />
                : <ErrorState message={toErrorViewModel(notificationsQuery.error).message} requestId={toErrorViewModel(notificationsQuery.error).requestId} timeout={toErrorViewModel(notificationsQuery.error).timeout} onRetry={() => void notificationsQuery.refetch()} />
            ) : notificationsQuery.data?.items.length ? (
              <div className="medication-reminder-list">
                {notificationsQuery.data.items.map((item) => (
                  <article key={item.notification_id}>
                    <span><ClockCircleOutlined /></span>
                    <div><strong>{item.medication_name}</strong><p>计划：{formatDateTime(item.scheduled_at)}</p><small>渠道：站内提醒</small></div>
                  </article>
                ))}
              </div>
            ) : (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无待处理提醒" />
            )}
            <p className="reminder-rule">提交打卡或计划进入漏服后，后端会从待处理提醒中移除对应记录。</p>
          </aside>
        </div>
      </>
    )
  }

  return (
    <div className="business-page medication-page">
      {contextHolder}
      <MedicationPageHeader
        title="今日用药打卡"
        description={`记录 ${memberName ?? '当前成员'} 已发生的服药事实，查看漏服和补记时限；打卡不会改变医嘱。`}
        actions={<Link className="secondary-action" to="/medications/adherence"><LineChartOutlined />查看依从性</Link>}
      />
      <MedicationNavigation />
      {content}
      {taken > 0 ? <span className="sr-only" aria-live="polite"><CheckCircleOutlined />今日已有 {taken} 条已服记录</span> : null}
    </div>
  )
}
