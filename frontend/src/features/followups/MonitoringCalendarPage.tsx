import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Calendar, DatePicker, Form, Select, Tag } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useMemo, useState } from 'react'
import {
  createMonitoringSchedule,
  getFollowUps,
  getMonitoringCalendar,
  listChronicPlans,
} from '@/api/followup'
import { EmptyState } from '@/components/EmptyState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { QueryError } from '@/features/shared/QueryError'
import { useCareScope } from '@/features/shared/useCareScope'
import { toErrorViewModel } from '@/utils/errors'
import { DISPLAY_TIMEZONE, formatDateTime } from '@/utils/time'
import {
  glucoseContextLabels,
  metricTypeLabels,
  metricTypeUnits,
  postureLabels,
  type MetricType,
} from '../monitoring/monitoringUtils'
import { FollowUpPage } from './FollowUpPage'

interface ScheduleForm {
  plan_id: string
  metric_type: Exclude<MetricType, 'other'>
  frequency: 'once' | 'daily' | 'weekly'
  next_due_at: Dayjs
  posture: 'seated' | 'standing' | 'lying'
  glucose_context?: 'fasting' | 'post_meal' | 'random'
}

export function MonitoringCalendarPage() {
  const { familyId, memberId, canWrite, permitted, ...accessQuery } = useCareScope('follow_ups')
  const queryClient = useQueryClient()
  const [month, setMonth] = useState(dayjs().startOf('month'))
  const [form] = Form.useForm<ScheduleForm>()
  const metricType = Form.useWatch('metric_type', form) ?? 'weight'
  const range = useMemo(() => ({ from: month.toISOString(), to: month.add(1, 'month').toISOString() }), [month])
  const calendarQuery = useQuery({
    queryKey: ['monitoringCalendar', memberId, month.format('YYYY-MM')],
    queryFn: () => getMonitoringCalendar({ member_id: memberId!, ...range, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && permitted),
  })
  const followUpsQuery = useQuery({
    queryKey: ['followUps', memberId, 'calendar'],
    queryFn: () => getFollowUps({ member_id: memberId!, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && permitted),
  })
  const plansQuery = useQuery({
    queryKey: ['chronicPlans', memberId],
    queryFn: () => listChronicPlans({ member_id: memberId!, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && permitted && canWrite),
  })
  const createMutation = useMutation({
    mutationFn: createMonitoringSchedule,
    onSuccess: async () => {
      form.resetFields()
      await queryClient.invalidateQueries({ queryKey: ['monitoringCalendar', memberId] })
    },
  })
  const occurrences = useMemo(() => {
    const map = new Map<string, { id: string; label: string; time: string; frequency: string }[]>()
    for (const schedule of calendarQuery.data?.items ?? []) {
      for (const occurrence of schedule.occurrences ?? []) {
        const zoned = dayjs(occurrence).tz(DISPLAY_TIMEZONE)
        const key = zoned.format('YYYY-MM-DD')
        map.set(key, [...(map.get(key) ?? []), {
          id: `${schedule.id}-${occurrence}`,
          label: metricTypeLabels[schedule.metric_type],
          time: zoned.format('HH:mm'),
          frequency: schedule.frequency,
        }])
      }
    }
    return map
  }, [calendarQuery.data])

  async function submit(values: ScheduleForm) {
    if (!familyId || !memberId) return
    await createMutation.mutateAsync({
      family_id: familyId,
      member_id: memberId,
      plan_id: values.plan_id,
      metric_type: values.metric_type,
      frequency: values.frequency,
      next_due_at: values.next_due_at.toISOString(),
      measurement_condition: {
        posture: values.posture,
        glucose_context: values.metric_type === 'blood_glucose' ? values.glucose_context : null,
      },
    })
  }

  return (
    <FollowUpPage title="监测与复查，落在同一日历" description="监测日期完全使用服务端 occurrences 映射，复查事项独立读取；局部失败可分别重试。">
      {!memberId ? <EmptyState title="请先选择家庭与成员" /> : null}
      {memberId && accessQuery.isLoading ? <PageLoading label="正在核对日历权限" /> : null}
      {memberId && accessQuery.isError ? <QueryError error={accessQuery.error} onRetry={() => void accessQuery.refetch()} /> : null}
      {memberId && accessQuery.isSuccess && !permitted ? <NoPermission /> : null}
      {memberId && permitted ? (
        <div className="calendar-workspace">
          <section className="business-surface care-surface">
            <div className="surface-heading"><div><h3>监测日历</h3><p>显示 Asia/Shanghai 时刻；once / daily / weekly 仅表示安排，不承诺设备联动或到点操作。</p></div></div>
            {calendarQuery.isLoading ? <PageLoading label="正在读取服务端日历" /> : null}
            {calendarQuery.isError ? <QueryError error={calendarQuery.error} onRetry={() => void calendarQuery.refetch()} /> : null}
            {calendarQuery.isSuccess ? (
              <Calendar
                className="monitoring-calendar"
                value={month}
                onPanelChange={(value) => setMonth(value.startOf('month'))}
                cellRender={(date) => {
                  const items = occurrences.get(date.tz(DISPLAY_TIMEZONE).format('YYYY-MM-DD')) ?? []
                  return <ul className="calendar-occurrences">{items.map((item) => <li key={item.id}><time>{item.time}</time><span>{item.label}</span><Tag>{item.frequency}</Tag></li>)}</ul>
                }}
              />
            ) : null}
          </section>
          <section className="business-surface care-surface">
            <div className="surface-heading"><div><h3>复查事项</h3><p>此区独立来自 GET /follow-ups，不受监测日历失败影响。</p></div></div>
            {followUpsQuery.isLoading ? <PageLoading label="正在读取复查事项" /> : null}
            {followUpsQuery.isError ? <QueryError error={followUpsQuery.error} onRetry={() => void followUpsQuery.refetch()} /> : null}
            {followUpsQuery.isSuccess && followUpsQuery.data.items.length === 0 ? <EmptyState compact title="暂无复查事项" /> : null}
            <div className="calendar-review-list">
              {followUpsQuery.data?.items.map((task) => <div key={task.id}><strong>{task.title}</strong><span>{formatDateTime(task.due_at)}</span><Tag>{task.status}</Tag></div>)}
            </div>
          </section>
          {canWrite ? (
            <section className="business-surface care-surface">
              <div className="surface-heading"><div><h3>新增监测安排</h3><p>保存后由服务端展开日历，不在浏览器推算重复日期。</p></div></div>
              {plansQuery.isError ? <QueryError error={plansQuery.error} onRetry={() => void plansQuery.refetch()} /> : null}
              <Form<ScheduleForm>
                form={form}
                layout="vertical"
                initialValues={{ metric_type: 'weight', frequency: 'daily', next_due_at: dayjs().add(1, 'day').hour(9).minute(0), posture: 'seated' }}
                onFinish={(values) => void submit(values)}
                disabled={createMutation.isPending}
              >
                <div className="care-form-grid care-form-grid--schedule">
                  <Form.Item name="plan_id" label="关联慢病计划" rules={[{ required: true, message: '请选择慢病计划' }]}>
                    <Select loading={plansQuery.isLoading} options={(plansQuery.data?.items ?? []).map((plan) => ({ value: plan.id, label: plan.condition_name }))} />
                  </Form.Item>
                  <Form.Item name="metric_type" label="监测指标" rules={[{ required: true }]}>
                    <Select options={(Object.keys(metricTypeUnits) as (keyof typeof metricTypeUnits)[]).map((value) => ({ value, label: `${metricTypeLabels[value]}（${metricTypeUnits[value]}）` }))} />
                  </Form.Item>
                  <Form.Item name="frequency" label="频率" rules={[{ required: true }]}>
                    <Select options={[{ value: 'once', label: 'once · 单次' }, { value: 'daily', label: 'daily · 每日' }, { value: 'weekly', label: 'weekly · 每周' }]} />
                  </Form.Item>
                  <Form.Item name="next_due_at" label="首次计划时间" rules={[{ required: true }]}><DatePicker showTime={{ format: 'HH:mm' }} /></Form.Item>
                  {metricType === 'blood_glucose' ? (
                    <Form.Item name="glucose_context" label="血糖条件" rules={[{ required: true, message: '请选择血糖条件' }]}>
                      <Select options={Object.entries(glucoseContextLabels).map(([value, label]) => ({ value, label }))} />
                    </Form.Item>
                  ) : null}
                  <Form.Item name="posture" label="测量体位" rules={[{ required: true }]}>
                    <Select options={Object.entries(postureLabels).map(([value, label]) => ({ value, label }))} />
                  </Form.Item>
                </div>
                <Button type="primary" htmlType="submit" loading={createMutation.isPending}>保存监测安排</Button>
              </Form>
              {createMutation.isError ? <Alert type="error" showIcon message="安排未保存" description={toErrorViewModel(createMutation.error).message} /> : null}
              {createMutation.isSuccess ? <Alert type="success" showIcon message="监测安排已保存，日历已重新读取服务端 occurrences。" /> : null}
            </section>
          ) : <Alert type="info" showIcon message="已获授权 · 只读" description="新增监测安排仅成员本人可操作。" />}
        </div>
      ) : null}
    </FollowUpPage>
  )
}
