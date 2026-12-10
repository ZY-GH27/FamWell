import { ExperimentOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import { useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  Button,
  Checkbox,
  DatePicker,
  Form,
  InputNumber,
  Select,
  Tabs,
  Tag,
} from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  createMetric,
  previewSimulatedMetrics,
  type SimulationRequest,
} from '@/api/metric'
import { EmergencyInterruption } from '@/components/EmergencyInterruption'
import { EmptyState } from '@/components/EmptyState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { SimulatedBadge } from '@/components/SimulatedBadge'
import { QueryError } from '@/features/shared/QueryError'
import { useCareScope } from '@/features/shared/useCareScope'
import { toErrorViewModel } from '@/utils/errors'
import type { components } from '@/types/api'
import { MonitoringPage } from './MonitoringPage'
import {
  getEmergencyKey,
  getQualityIssues,
  glucoseContextLabels,
  metricTypeLabels,
  metricTypeUnits,
  postureLabels,
  type MetricType,
} from './monitoringUtils'

type EntryKind = 'blood_pressure' | 'blood_glucose' | 'weight' | 'body_temperature' | 'blood_oxygen'
type EntryValues = {
  systolic?: number
  diastolic?: number
  heart_rate?: number
  value?: number
  measured_at: Dayjs
  posture?: 'seated' | 'standing' | 'lying'
  glucose_context?: 'fasting' | 'post_meal' | 'random'
  symptomatic: boolean
  symptoms?: string[]
}
type SubmissionStatus = 'waiting' | 'saving' | 'saved' | 'merged' | 'rejected' | 'uncertain' | 'skipped'
type SubmissionItem = {
  key: string
  label: string
  value: number
  unit: string
  status: SubmissionStatus
  messages: string[]
}

const kindLabels: Record<EntryKind, string> = {
  blood_pressure: '血压与心率',
  blood_glucose: '血糖',
  weight: '体重',
  body_temperature: '体温',
  blood_oxygen: '血氧',
}
const validMetricTypes = new Set(Object.keys(metricTypeLabels))
const statusLabels: Record<SubmissionStatus, string> = {
  waiting: '等待提交',
  saving: '正在提交',
  saved: '已保存',
  merged: '已合并',
  rejected: '未写入',
  uncertain: '结果待核对',
  skipped: '已终止',
}

export function MetricEntryPage() {
  const { familyId, memberId, canWrite, permitted, ...accessQuery } = useCareScope('metrics')
  const queryClient = useQueryClient()
  const [form] = Form.useForm<EntryValues>()
  const [kind, setKind] = useState<EntryKind>('blood_pressure')
  const [submitting, setSubmitting] = useState(false)
  const [items, setItems] = useState<SubmissionItem[]>([])
  const [emergencyKey, setEmergencyKey] = useState<string | null>(null)
  const [uncertainWrite, setUncertainWrite] = useState(false)
  const [notice, setNotice] = useState<string>()
  const [scenario, setScenario] = useState<SimulationRequest['scenario']>('single_high')
  const [preview, setPreview] = useState<components['schemas']['DeviceSimulation']>()
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<unknown>()

  function updateItem(key: string, patch: Partial<SubmissionItem>) {
    setItems((current) => current.map((item) => item.key === key ? { ...item, ...patch } : item))
  }

  async function submitPayloads(payloads: components['schemas']['MetricCreateRequest'][]) {
    setSubmitting(true)
    setNotice(undefined)
    setUncertainWrite(false)
    setItems(payloads.map((payload, index) => ({
      key: `${payload.type}-${index}`,
      label: payload.metric_name,
      value: payload.value,
      unit: payload.unit,
      status: 'waiting',
      messages: [],
    })))
    let completed = 0

    for (let index = 0; index < payloads.length; index += 1) {
      const payload = payloads[index]!
      const key = `${payload.type}-${index}`
      updateItem(key, { status: 'saving', messages: [] })
      try {
        const saved = await createMetric(payload)
        const emergency = getEmergencyKey(saved, key)
        const duplicateMessage = saved.duplicate
          ? '5 分钟内存在相同记录，已合并，未重复写入'
          : undefined
        const messages = [
          saved.message,
          ...(!emergency ? [saved.risk_alert?.message] : []),
          ...(!emergency ? (saved.quality?.warnings ?? []) : []),
          duplicateMessage,
        ].filter((message): message is string => Boolean(message))
        updateItem(key, {
          status: saved.duplicate ? 'merged' : 'saved',
          messages: emergency ? ['后端返回急症信号，本次录入链已终止。'] : messages,
        })
        completed += 1
        if (emergency) {
          setEmergencyKey(emergency)
          payloads.slice(index + 1).forEach((remaining, remainingIndex) => {
            updateItem(`${remaining.type}-${index + remainingIndex + 1}`, {
              status: 'skipped',
              messages: ['急症中断，未发起此请求。'],
            })
          })
          break
        }
      } catch (error) {
        const emergency = getEmergencyKey(error, key)
        const view = toErrorViewModel(error)
        const issues = getQualityIssues(error)
        updateItem(key, {
          status: view.timeout ? 'uncertain' : 'rejected',
          messages: emergency
            ? ['即使记录被拒收，后端仍返回急症信号；本次录入链已终止。']
            : [view.message, ...issues.map((issue) => issue.message ?? issue.code ?? '请核对原始值')],
        })
        if (emergency) {
          setEmergencyKey(emergency)
          payloads.slice(index + 1).forEach((remaining, remainingIndex) => {
            updateItem(`${remaining.type}-${index + remainingIndex + 1}`, {
              status: 'skipped', messages: ['急症中断，未发起此请求。'],
            })
          })
          break
        }
        if (view.timeout) {
          setUncertainWrite(true)
          payloads.slice(index + 1).forEach((remaining, remainingIndex) => {
            updateItem(`${remaining.type}-${index + remainingIndex + 1}`, {
              status: 'skipped', messages: ['前序写入结果未知，未继续提交。'],
            })
          })
          break
        }
      }
    }

    if (completed > 0) {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['metrics', memberId] }),
        queryClient.invalidateQueries({ queryKey: ['trends', memberId] }),
        queryClient.invalidateQueries({ queryKey: ['weekly', memberId] }),
      ])
    }
    setSubmitting(false)
  }

  async function submitManual() {
    const values = await form.validateFields()
    if (!familyId || !memberId) return
    const shared = {
      familyId,
      memberId,
      measuredAt: values.measured_at.toISOString(),
      symptomatic: values.symptomatic,
      symptoms: values.symptoms ?? [],
    }
    const condition: components['schemas']['MetricCreateRequest']['measurement_condition'] = {
      posture: values.posture,
      glucose_context: values.glucose_context,
      symptomatic: values.symptomatic,
      chest_pain: shared.symptoms.includes('chest_pain'),
      sweating: shared.symptoms.includes('sweating'),
      altered_consciousness: shared.symptoms.includes('altered_consciousness'),
      dyspnea: shared.symptoms.includes('dyspnea'),
      neurologic_change: shared.symptoms.includes('neurologic_change'),
    }
    const payloads: components['schemas']['MetricCreateRequest'][] = []
    if (kind === 'blood_pressure') {
      const bloodPressure = [
        ['blood_pressure_systolic', values.systolic],
        ['blood_pressure_diastolic', values.diastolic],
        ['heart_rate', values.heart_rate],
      ] as const
      for (const [type, value] of bloodPressure) {
        if (value === undefined) continue
        payloads.push({
          family_id: shared.familyId,
          member_id: shared.memberId,
          type,
          metric_name: metricTypeLabels[type],
          value,
          unit: metricTypeUnits[type],
          measured_at: shared.measuredAt,
          source: 'manual',
          measurement_condition: condition,
        })
      }
    } else {
      const type = kind as Exclude<EntryKind, 'blood_pressure'>
      payloads.push({
        family_id: shared.familyId,
        member_id: shared.memberId,
        type,
        metric_name: metricTypeLabels[type],
        value: values.value!,
        unit: metricTypeUnits[type],
        measured_at: shared.measuredAt,
        source: 'manual',
        measurement_condition: condition,
      })
    }
    await submitPayloads(payloads)
  }

  async function loadPreview() {
    if (!familyId || !memberId) return
    setPreviewLoading(true)
    setPreviewError(undefined)
    setPreview(undefined)
    setItems([])
    try {
      setPreview(await previewSimulatedMetrics({ family_id: familyId, member_id: memberId, scenario }))
    } catch (error) {
      setPreviewError(error)
    } finally {
      setPreviewLoading(false)
    }
  }

  async function confirmPreview() {
    if (!familyId || !memberId || !preview) return
    const payloads = preview.measurements.flatMap((measurement) => {
      if (!validMetricTypes.has(measurement.type)) return []
      return [{
        family_id: familyId,
        member_id: memberId,
        ...measurement,
        type: measurement.type as MetricType,
        source: 'simulated_device' as const,
      }]
    })
    if (payloads.length !== preview.measurements.length) {
      setNotice('模拟预览包含契约外指标，已阻止整批写入，请重新预览。')
      return
    }
    await submitPayloads(payloads)
  }

  const disabled = !canWrite || submitting || uncertainWrite
  const formInitialValues = {
    measured_at: dayjs(),
    posture: 'seated',
    symptomatic: false,
    symptoms: [],
  }

  return (
    <MonitoringPage title="录入一段可核对的测量" description="固定展示单位，测量时间与条件必填；后端逐项返回质量、重复和规则结果，前端不自动换算。">
      {emergencyKey ? <EmergencyInterruption emergencyKey={emergencyKey} /> : null}
      {!familyId || !memberId ? <EmptyState title="请先选择家庭与成员" /> : null}
      {familyId && memberId && accessQuery.isLoading ? <PageLoading label="正在核对监测录入权限" /> : null}
      {familyId && memberId && accessQuery.isError ? <QueryError error={accessQuery.error} onRetry={() => void accessQuery.refetch()} /> : null}
      {familyId && memberId && accessQuery.isSuccess && !permitted ? <NoPermission /> : null}
      {familyId && memberId && permitted ? (
        <>
          {!canWrite ? <Alert type="info" showIcon message="照护者只读视图" description="已获监测授权，但录入与模拟设备确认仅成员本人可操作。" /> : null}
          <Alert
            className="quality-preflight"
            type="info"
            showIcon
            icon={<SafetyCertificateOutlined />}
            message="提交前后都保留质量核对"
            description="服务端将核验不可能值、疑似单位错误和 5 分钟内重复记录。疑似 mg/dL 只提示核对，不会自动换算；写入超时不会盲目重试。"
          />
          {uncertainWrite ? (
            <Alert
              type="warning"
              showIcon
              message="写入结果未知，请先核对原始记录"
              description="超时可能发生在服务端写入之后。系统已停止后续请求，也不会自动重放。"
              action={<Link className="secondary-action" to="/metrics">前往记录核对</Link>}
            />
          ) : null}
          {notice ? <Alert type="warning" showIcon message={notice} /> : null}
          <Tabs
            className="care-entry-tabs"
            items={[
              {
                key: 'manual',
                label: '手工录入',
                children: (
                  <section className="business-surface care-surface entry-workspace">
                    <Form<EntryValues>
                      form={form}
                      layout="vertical"
                      initialValues={formInitialValues}
                      disabled={disabled}
                      onFinish={() => void submitManual()}
                    >
                      <div className="entry-type-selector" role="group" aria-label="监测类型">
                        {(Object.keys(kindLabels) as EntryKind[]).map((value) => (
                          <button
                            key={value}
                            type="button"
                            className={kind === value ? 'is-active' : ''}
                            disabled={disabled}
                            onClick={() => {
                              setKind(value)
                              form.setFieldsValue({ systolic: undefined, diastolic: undefined, heart_rate: undefined, value: undefined, glucose_context: undefined })
                            }}
                          >
                            {kindLabels[value]}
                          </button>
                        ))}
                      </div>
                      {kind === 'blood_pressure' ? (
                        <div className="entry-value-grid entry-value-grid--pressure">
                          <Form.Item name="systolic" label="收缩压" rules={[{ required: true, message: '请输入收缩压' }]}>
                            <InputNumber min={0} step={1} addonAfter="mmHg" placeholder="例如 128" />
                          </Form.Item>
                          <Form.Item name="diastolic" label="舒张压" rules={[{ required: true, message: '请输入舒张压' }]}>
                            <InputNumber min={0} step={1} addonAfter="mmHg" placeholder="例如 82" />
                          </Form.Item>
                          <Form.Item name="heart_rate" label="心率" rules={[{ required: true, message: '请输入心率' }]}>
                            <InputNumber min={0} step={1} addonAfter="次/分" placeholder="例如 72" />
                          </Form.Item>
                        </div>
                      ) : (
                        <div className="entry-value-grid">
                          <Form.Item name="value" label={kindLabels[kind]} rules={[{ required: true, message: `请输入${kindLabels[kind]}` }]}>
                            <InputNumber min={0} step={kind === 'blood_glucose' || kind === 'body_temperature' ? 0.1 : 1} addonAfter={metricTypeUnits[kind]} />
                          </Form.Item>
                        </div>
                      )}
                      <div className="entry-condition-grid">
                        <Form.Item name="measured_at" label="测量时间（Asia/Shanghai）" rules={[{ required: true, message: '请选择测量时间' }]}>
                          <DatePicker showTime={{ format: 'HH:mm' }} format="YYYY-MM-DD HH:mm" />
                        </Form.Item>
                        {kind === 'blood_glucose' ? (
                          <Form.Item name="glucose_context" label="血糖测量条件" rules={[{ required: true, message: '请选择空腹、餐后或随机' }]}>
                            <Select placeholder="必选" options={Object.entries(glucoseContextLabels).map(([value, label]) => ({ value, label }))} />
                          </Form.Item>
                        ) : (
                          <Form.Item name="posture" label="测量体位" rules={[{ required: true, message: '请选择测量体位' }]}>
                            <Select options={Object.entries(postureLabels).map(([value, label]) => ({ value, label }))} />
                          </Form.Item>
                        )}
                        <Form.Item name="symptomatic" label="测量时是否有症状" rules={[{ required: true }]}>
                          <Select options={[{ value: false, label: '无症状' }, { value: true, label: '有症状' }]} />
                        </Form.Item>
                      </div>
                      <Form.Item name="symptoms" label="伴随症状（如有，仅提交后端规则判断）">
                        <Checkbox.Group
                          className="symptom-options"
                          options={[
                            { value: 'chest_pain', label: '胸痛' },
                            { value: 'sweating', label: '大汗' },
                            { value: 'altered_consciousness', label: '意识改变' },
                            { value: 'dyspnea', label: '呼吸困难' },
                            { value: 'neurologic_change', label: '神经症状变化' },
                          ]}
                        />
                      </Form.Item>
                      <div className="entry-submit-bar">
                        <span>{kind === 'blood_pressure' ? '将按收缩压 → 舒张压 → 心率逐条提交。' : '只提交当前这一条原始记录。'}</span>
                        <Button type="primary" htmlType="submit" loading={submitting} disabled={disabled}>
                          提交监测记录
                        </Button>
                      </div>
                    </Form>
                  </section>
                ),
              },
              {
                key: 'simulation',
                label: '模拟设备预览',
                children: (
                  <section className="business-surface care-surface simulation-workspace">
                    <div className="surface-heading">
                      <div><h3><ExperimentOutlined /> 合成设备场景</h3><p>预览不写库、不触发安全分级；确认后才逐条调用正式监测接口。</p></div>
                      <SimulatedBadge />
                    </div>
                    <div className="simulation-controls">
                      <Select
                        aria-label="模拟设备场景"
                        value={scenario}
                        disabled={disabled}
                        onChange={(value) => { setScenario(value); setPreview(undefined); setItems([]) }}
                        options={[
                          { value: 'normal', label: '正常测量' },
                          { value: 'single_high', label: '单次偏高' },
                          { value: 'sustained_high', label: '持续偏高' },
                          { value: 'emergency', label: '急症场景（合成）' },
                        ]}
                      />
                      <Button onClick={() => void loadPreview()} loading={previewLoading} disabled={disabled}>生成预览</Button>
                    </div>
                    {previewError ? <Alert type="error" showIcon message="模拟预览失败" description={toErrorViewModel(previewError).message} /> : null}
                    {preview ? (
                      <div className="simulation-preview">
                        <Alert type="info" showIcon message="以下均为模拟设备数据，尚未写入监测档案。" />
                        <ul>
                          {preview.measurements.map((measurement, index) => (
                            <li key={`${measurement.type}-${index}`}>
                              <span>{measurement.metric_name}</span>
                              <strong>{measurement.value} <small>{measurement.unit}</small></strong>
                              <time>{measurement.measured_at}</time>
                            </li>
                          ))}
                        </ul>
                        <Button type="primary" onClick={() => void confirmPreview()} loading={submitting} disabled={disabled}>确认逐条入库</Button>
                      </div>
                    ) : null}
                  </section>
                ),
              },
            ]}
          />
          {items.length ? (
            <section className="business-surface care-surface submission-results" aria-live="polite">
              <div className="surface-heading"><div><h3>逐条提交结果</h3><p>原始值与后端质量提示逐条保留，不用一次成功覆盖整批状态。</p></div></div>
              <div className="submission-list">
                {items.map((item) => (
                  <article key={item.key} className={`submission-item submission-item--${item.status}`}>
                    <div className="submission-item__heading">
                      <strong>{item.label}</strong>
                      <span>{item.value} {item.unit}</span>
                      <Tag>{statusLabels[item.status]}</Tag>
                    </div>
                    {item.messages.map((message) => <p key={message}>{message}</p>)}
                  </article>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}
    </MonitoringPage>
  )
}
