import {
  CalendarOutlined,
  LeftOutlined,
  RightOutlined,
} from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Button, Descriptions, Drawer, Segmented, Tag } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getMedicationPlans, type MedicationPlan } from '@/api/medication'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { useSessionStore } from '@/stores/session'
import { formatDateTime } from '@/utils/time'
import { toErrorViewModel } from '@/utils/errors'
import { MedicationPageHeader, MedicationNavigation } from './MedicationPageHeader'
import { MedicationReadOnlyNotice } from './MedicationReadOnlyNotice'
import {
  calendarDays,
  medicationPermissionDescription,
  planBelongsToShanghaiDay,
  PLAN_STATUS,
  startOfShanghaiDay,
  toHalfOpenIsoRange,
} from './medicationUtils'
import { useMedicationAccess, useMedicationPermissionCleanup } from './useMedicationAccess'

const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

export function MedicationCalendarPage() {
  const memberName = useSessionStore((state) => state.currentMemberName)
  const {
    memberId,
    access,
    canReadMedications,
    canWriteMedications,
    ...accessQuery
  } = useMedicationAccess()
  const [searchParams, setSearchParams] = useSearchParams()
  const orderId = searchParams.get('order_id')
  const [view, setView] = useState<'month' | 'week'>('month')
  const [anchor, setAnchor] = useState<Dayjs>(() => startOfShanghaiDay(dayjs()))
  const [selectedPlan, setSelectedPlan] = useState<MedicationPlan | null>(null)
  const days = useMemo(() => calendarDays(anchor, view), [anchor, view])
  const range = useMemo(
    () => toHalfOpenIsoRange(days[0]!, days.at(-1)!.add(1, 'day')),
    [days],
  )
  const query = useQuery({
    queryKey: ['medicationPlans', 'calendar', memberId, range.from, range.to],
    queryFn: () => getMedicationPlans(memberId!, {
      ...range,
      page: 1,
      page_size: 100,
    }),
    enabled: Boolean(memberId && canReadMedications && !accessQuery.isFetching),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  useMedicationPermissionCleanup(accessQuery.error, query.error)
  const permissionDenied = [accessQuery.error, query.error].some(
    (error) => error && toErrorViewModel(error).permission,
  )

  useEffect(() => {
    setSelectedPlan(null)
  }, [memberId, range.from, range.to])

  useEffect(() => {
    if (permissionDenied) setSelectedPlan(null)
  }, [permissionDenied])

  const allPlans = query.isError || query.isFetching ? [] : (query.data?.items ?? [])
  const plans = orderId ? allPlans.filter((plan) => plan.order_id === orderId) : allPlans

  function move(direction: -1 | 1) {
    setAnchor((current) => current.add(direction, view))
  }

  let content: React.ReactNode
  if (!memberId) {
    content = <EmptyState title="请先选择家庭与成员" />
  } else if (accessQuery.isLoading || accessQuery.isFetching) {
    content = <PageLoading label="正在核对照护授权" />
  } else if (accessQuery.isError) {
    const error = toErrorViewModel(accessQuery.error)
    content = error.permission
      ? <NoPermission description={medicationPermissionDescription(access)} />
      : <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void accessQuery.refetch()} />
  } else if (!canReadMedications) {
    content = <NoPermission description={medicationPermissionDescription(access)} />
  } else if (query.isLoading || query.isFetching) {
    content = <PageLoading label="正在按上海时区读取服药计划" />
  } else if (query.isError) {
    const error = toErrorViewModel(query.error)
    content = error.permission
      ? <NoPermission description="授权已变化，旧服药计划和选中记录已清理。" />
      : <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void query.refetch()} />
  } else {
    content = (
      <>
        {!canWriteMedications ? <MedicationReadOnlyNotice /> : null}
        <section className="business-surface medication-calendar-surface">
          <div className="medication-calendar-toolbar">
            <div>
              <h3>{view === 'month' ? anchor.format('YYYY 年 M 月') : `${days[0]!.format('YYYY-MM-DD')} 至 ${days.at(-1)!.format('MM-DD')}`}</h3>
              <p>按 Asia/Shanghai 展示；接口查询为 [{days[0]!.format('YYYY-MM-DD')}，{days.at(-1)!.add(1, 'day').format('YYYY-MM-DD')}）半开区间。</p>
            </div>
            <div className="medication-calendar-controls">
              <Segmented value={view} onChange={(value) => setView(value as 'month' | 'week')} options={[{ value: 'month', label: '月视图' }, { value: 'week', label: '周视图' }]} />
              <Button aria-label={view === 'month' ? '上一个月' : '上一周'} icon={<LeftOutlined />} onClick={() => move(-1)} />
              <Button onClick={() => setAnchor(startOfShanghaiDay(dayjs()))}>今天</Button>
              <Button aria-label={view === 'month' ? '下一个月' : '下一周'} icon={<RightOutlined />} onClick={() => move(1)} />
            </div>
          </div>
          {orderId ? (
            <div className="medication-filter-strip">
              <span>正在筛选医嘱：<code>{orderId}</code></span>
              <Button type="link" onClick={() => setSearchParams({}, { replace: true })}>查看全部医嘱</Button>
            </div>
          ) : null}
          {query.data && query.data.total > query.data.items.length ? (
            <p className="medication-partial-warning">当前时间范围共有 {query.data.total} 条计划，本页仅显示返回的 {query.data.items.length} 条；请缩小时间范围核对。</p>
          ) : null}
          {plans.length === 0 ? (
            <EmptyState title="当前视图暂无服药计划" description="只有确认成功且未受安全阻断影响的固定每日医嘱才会生成计划。" />
          ) : (
            <div className={`medication-calendar medication-calendar--${view}`}>
              {weekdays.map((weekday) => <div className="medication-calendar__weekday" key={weekday}>{weekday}</div>)}
              {days.map((day) => {
                const dayPlans = plans.filter((plan) => planBelongsToShanghaiDay(plan, day))
                const isToday = day.isSame(startOfShanghaiDay(dayjs()), 'day')
                const outsideMonth = view === 'month' && !day.isSame(anchor, 'month')
                return (
                  <section
                    className={`medication-calendar-day${outsideMonth ? ' is-outside' : ''}${isToday ? ' is-today' : ''}`}
                    key={day.format('YYYY-MM-DD')}
                    aria-label={`${day.format('YYYY年M月D日')}，${dayPlans.length} 条计划`}
                  >
                    <div className="medication-calendar-day__date">
                      <strong>{day.format('D')}</strong>
                      <span className="medication-calendar-day__weekday">{weekdays[(day.day() + 6) % 7]}</span>
                      {isToday ? <Tag color="processing">今天</Tag> : null}
                    </div>
                    <div className="medication-calendar-day__plans">
                      {dayPlans.map((plan) => {
                        const status = PLAN_STATUS[plan.status ?? 'pending']
                        return (
                          <button
                            type="button"
                            key={plan.plan_id}
                            onClick={() => setSelectedPlan(plan)}
                            className={`calendar-plan calendar-plan--${plan.status ?? 'pending'}`}
                            aria-label={`${plan.medication_name}，上海时间 ${dayjs(plan.scheduled_at).tz('Asia/Shanghai').format('YYYY年M月D日 HH:mm')}，医嘱剂量 ${plan.dosage}，${status.label}`}
                          >
                            <span>{dayjs(plan.scheduled_at).tz('Asia/Shanghai').format('HH:mm')}</span>
                            <strong>{plan.medication_name}</strong>
                            <small>{plan.dosage} · {status.label}</small>
                          </button>
                        )
                      })}
                    </div>
                  </section>
                )
              })}
            </div>
          )}
        </section>
      </>
    )
  }

  return (
    <div className="business-page medication-page">
      <MedicationPageHeader
        title="服药日历"
        description={`按上海时区查看 ${memberName ?? '当前成员'} 的既有服药计划、实际打卡和漏服状态，不根据日历自行调整医嘱。`}
        actions={<Link className="secondary-action" to="/medications/checkins"><CalendarOutlined />今日用药与打卡</Link>}
      />
      <MedicationNavigation />
      {content}
      <Drawer
        title="服药计划详情"
        open={Boolean(selectedPlan && canReadMedications && !permissionDenied)}
        onClose={() => setSelectedPlan(null)}
        width={520}
      >
        {selectedPlan ? (
          <div className="medication-plan-detail">
            <Tag color={PLAN_STATUS[selectedPlan.status ?? 'pending'].color}>{PLAN_STATUS[selectedPlan.status ?? 'pending'].label}</Tag>
            <Descriptions column={1} bordered items={[
              { key: 'name', label: '药品', children: selectedPlan.medication_name },
              { key: 'dosage', label: '医嘱剂量', children: selectedPlan.dosage },
              { key: 'scheduled', label: '计划时间（上海）', children: formatDateTime(selectedPlan.scheduled_at) },
              { key: 'actual', label: '实际服药时间', children: formatDateTime(selectedPlan.actual_at) },
              { key: 'deadline', label: '补记截止（上海）', children: formatDateTime(selectedPlan.checkin_deadline) },
              { key: 'order', label: '医嘱状态', children: selectedPlan.order_status === 'ended' ? '疗程结束' : '已确认' },
              { key: 'checkin', label: '当前可打卡', children: selectedPlan.can_checkin ? '是，以本人权限和后端时限为准' : '否' },
            ]} />
            {selectedPlan.can_checkin && canWriteMedications ? <Link className="primary-action" to="/medications/checkins">前往今日打卡</Link> : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  )
}
