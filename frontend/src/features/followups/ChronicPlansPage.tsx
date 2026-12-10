import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, DatePicker, Form, Input, InputNumber, Select, Tag } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useState } from 'react'
import { createChronicPlan, listChronicPlans } from '@/api/followup'
import { EmptyState } from '@/components/EmptyState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { QueryError } from '@/features/shared/QueryError'
import { useCareScope } from '@/features/shared/useCareScope'
import { toErrorViewModel } from '@/utils/errors'
import { formatDate } from '@/utils/time'
import { metricTypeLabels, metricTypeUnits, type MetricType } from '../monitoring/monitoringUtils'
import { FollowUpPage } from './FollowUpPage'

interface PlanFormValues {
  condition_name: string
  start_date: Dayjs
  review_date?: Dayjs
  metric_type: Exclude<MetricType, 'other'>
  target_value: number
  instruction_note?: string
}

export function ChronicPlansPage() {
  const scope = useCareScope('follow_ups')
  const { familyId, memberId, ...accessQuery } = scope
  // 重取授权时 useQuery 仍保留上一次 data，复核完成前必须视为未授权。
  const access = accessQuery.isFetching || accessQuery.isError ? undefined : scope.access
  const permitted = access?.follow_ups === 'active'
  const canWrite = Boolean(access?.profile)
  const queryClient = useQueryClient()
  const [form] = Form.useForm<PlanFormValues>()
  const [formOpen, setFormOpen] = useState(false)
  const metricType = Form.useWatch('metric_type', form) ?? 'weight'
  const plansQuery = useQuery({
    queryKey: ['chronicPlans', memberId],
    queryFn: () => listChronicPlans({ member_id: memberId!, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && permitted),
    staleTime: 30_000,
    refetchOnMount: 'always',
  })
  const plans = plansQuery.isSuccess && !plansQuery.isFetching ? plansQuery.data : undefined
  const createMutation = useMutation({
    mutationFn: createChronicPlan,
    onSuccess: async () => {
      form.resetFields()
      setFormOpen(false)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['chronicPlans', memberId] }),
        queryClient.invalidateQueries({ queryKey: ['followUps', memberId] }),
      ])
    },
  })

  async function submit(values: PlanFormValues) {
    if (!familyId || !memberId) return
    await createMutation.mutateAsync({
      family_id: familyId,
      member_id: memberId,
      condition_name: values.condition_name,
      start_date: values.start_date.format('YYYY-MM-DD'),
      review_date: values.review_date?.format('YYYY-MM-DD') ?? null,
      doctor_goal: [{
        metric_type: values.metric_type,
        target_value: values.target_value,
        unit: metricTypeUnits[values.metric_type],
        source: 'doctor_instruction',
        instruction_note: values.instruction_note?.trim() || null,
      }],
    })
  }

  return (
    <FollowUpPage
      title="把医生的目标，放进日常照护"
      description="目标值来自医生医嘱，由成员本人手工录入；系统不推荐目标、不自动调整医嘱。"
      actions={canWrite && permitted ? <Button type="primary" onClick={() => setFormOpen((open) => !open)}>{formOpen ? '收起录入' : '新建慢病计划'}</Button> : undefined}
    >
      {!familyId || !memberId ? <EmptyState title="请先选择家庭与成员" /> : null}
      {familyId && memberId && (accessQuery.isLoading || accessQuery.isFetching) ? (
        <PageLoading label="正在核对慢病计划权限" />
      ) : null}
      {familyId && memberId && accessQuery.isError ? (
        <QueryError error={accessQuery.error} onRetry={() => void accessQuery.refetch()} />
      ) : null}
      {familyId && memberId && accessQuery.isSuccess && !accessQuery.isFetching && !permitted ? (
        <NoPermission description="该成员未向你开放慢病计划，或共享授权已失效。旧计划与医生目标已隐藏。" />
      ) : null}
      {familyId && memberId && permitted ? (
        <>
          {!canWrite ? <Alert type="info" showIcon message="照护者只读视图" description="可以查看已授权计划与医生目标，创建仅成员本人可操作。" /> : null}
          {formOpen && canWrite ? (
            <section className="business-surface care-surface">
              <div className="surface-heading"><div><h3>记录医生已给出的管理计划</h3><p>复查日会由后端创建 09:00 待办；当前契约不提供编辑，因此不显示编辑入口。</p></div></div>
              <Form<PlanFormValues>
                form={form}
                layout="vertical"
                initialValues={{ start_date: dayjs(), metric_type: 'weight' }}
                onFinish={(values) => void submit(values)}
                disabled={createMutation.isPending}
              >
                <div className="care-form-grid">
                  <Form.Item name="condition_name" label="慢病或管理项目名称" rules={[{ required: true, message: '请输入医嘱中的管理项目名称' }, { max: 100 }]}>
                    <Input placeholder="按医生医嘱填写" />
                  </Form.Item>
                  <Form.Item name="start_date" label="计划开始日期" rules={[{ required: true, message: '请选择开始日期' }]}><DatePicker /></Form.Item>
                  <Form.Item name="review_date" label="复查日期"><DatePicker /></Form.Item>
                  <Form.Item name="metric_type" label="目标指标" rules={[{ required: true }]}>
                    <Select options={(Object.keys(metricTypeUnits) as (keyof typeof metricTypeUnits)[]).map((value) => ({ value, label: metricTypeLabels[value] }))} />
                  </Form.Item>
                  <Form.Item name="target_value" label="医生目标值" rules={[{ required: true, message: '请输入医生给出的目标值' }]}>
                    <InputNumber min={0} addonAfter={metricTypeUnits[metricType]} placeholder="不推断、不推荐" />
                  </Form.Item>
                  <Form.Item name="instruction_note" label="医嘱备注" className="care-form-grid__wide" rules={[{ max: 500 }]}>
                    <Input.TextArea rows={3} placeholder="可摘录与目标有关的医嘱说明，不填写剂量推断或治疗建议。" />
                  </Form.Item>
                </div>
                <Alert type="info" showIcon message="目标值来自医生医嘱" description="提交时 source 固定为 doctor_instruction，单位随指标固定展示。" />
                <div className="care-form-actions"><Button onClick={() => setFormOpen(false)}>取消</Button><Button type="primary" htmlType="submit" loading={createMutation.isPending}>保存医嘱目标</Button></div>
              </Form>
              {createMutation.isError ? <Alert type="error" showIcon message="计划未保存" description={toErrorViewModel(createMutation.error).message} /> : null}
              {createMutation.isSuccess ? <Alert type="success" showIcon message="慢病计划已保存；如有复查日，请前往复查任务核对后端待办。" /> : null}
            </section>
          ) : null}
          <section className="business-surface care-surface">
            <div className="surface-heading"><div><h3>既有慢病计划</h3><p>目标值来自医生医嘱，页面仅展示与手工记录。</p></div></div>
            {plansQuery.isLoading || plansQuery.isFetching ? <PageLoading label="正在读取并复核慢病计划" /> : null}
            {plansQuery.isError ? <QueryError error={plansQuery.error} onRetry={() => void plansQuery.refetch()} /> : null}
            {plans && plans.items.length === 0 ? <EmptyState title="暂无慢病计划" description="成员本人可按医生既有医嘱录入管理目标。" /> : null}
            <div className="chronic-plan-list">
              {plans?.items.map((plan) => (
                <article className="chronic-plan" key={plan.id}>
                  <div className="chronic-plan__heading"><div><h3>{plan.condition_name}</h3><p>{formatDate(plan.start_date)} 开始 · {plan.review_date ? `${formatDate(plan.review_date)} 复查` : '未设置复查日'}</p></div><Tag>{plan.status}</Tag></div>
                  <div className="doctor-goal-list">
                    {plan.doctor_goal.map((goal, index) => (
                      <div className="doctor-goal" key={`${goal.metric_type}-${index}`}>
                        <span>{metricTypeLabels[goal.metric_type]}</span>
                        <strong>{goal.target_value} <small>{goal.unit}</small></strong>
                        <p>{goal.instruction_note || '未补充医嘱备注'}</p>
                        <em>目标值来自医生医嘱</em>
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </FollowUpPage>
  )
}
