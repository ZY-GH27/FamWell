import { BusinessError } from '@/api/client'
import type { components } from '@/types/api'

export type MetricType = components['schemas']['MetricCreateRequest']['type']
export type Metric = components['schemas']['Metric']
export type MetricPoint = components['schemas']['MetricPoint']
export type RiskLevel = components['schemas']['RiskLevel']

export const metricTypeLabels: Record<MetricType, string> = {
  blood_pressure_systolic: '收缩压',
  blood_pressure_diastolic: '舒张压',
  heart_rate: '心率',
  blood_glucose: '血糖',
  weight: '体重',
  body_temperature: '体温',
  blood_oxygen: '血氧',
  other: '其他指标',
}

export const metricTypeUnits: Record<Exclude<MetricType, 'other'>, string> = {
  blood_pressure_systolic: 'mmHg',
  blood_pressure_diastolic: 'mmHg',
  heart_rate: '次/分',
  blood_glucose: 'mmol/L',
  weight: 'kg',
  body_temperature: '℃',
  blood_oxygen: '%',
}

export const glucoseContextLabels = {
  fasting: '空腹',
  post_meal: '餐后',
  random: '随机',
} as const

export const postureLabels = {
  seated: '坐位',
  standing: '站立',
  lying: '卧位',
} as const

export function formatMeasurementCondition(metric: {
  measurement_condition?: components['schemas']['MetricCreateRequest']['measurement_condition']
  glucose_context?: components['schemas']['MetricGlucoseContext']
}): string {
  const condition = metric.measurement_condition
  const glucoseContext = condition?.glucose_context ?? metric.glucose_context
  const parts: string[] = []
  if (glucoseContext) parts.push(glucoseContextLabels[glucoseContext])
  if (condition?.posture) parts.push(postureLabels[condition.posture])
  if (condition && Object.keys(condition).length === 0) parts.push('条件已由设备记录')
  if (condition?.symptomatic) parts.push('有伴随症状')
  return parts.length ? parts.join(' · ') : '未补充'
}

export interface QualityIssue {
  code?: string
  message?: string
}

export function getQualityIssues(error: unknown): QualityIssue[] {
  if (!(error instanceof BusinessError) || typeof error.details !== 'object' || !error.details) {
    return []
  }
  const details = error.details as { issues?: unknown }
  if (!Array.isArray(details.issues)) return []
  return details.issues.filter(
    (issue): issue is QualityIssue => typeof issue === 'object' && issue !== null,
  )
}

/** 只读取后端风险字段，不根据数值在前端推断或改变风险。 */
export function getEmergencyKey(payload: unknown, fallback = 'metric'): string | null {
  if (typeof payload !== 'object' || payload === null) return null
  const value = payload as {
    risk_level?: unknown
    risk_alert?: { risk_level?: unknown }
    details?: { risk_alert?: { risk_level?: unknown } }
    metric_id?: unknown
  }
  const emergency =
    value.risk_level === 'emergency' ||
    value.risk_alert?.risk_level === 'emergency' ||
    value.details?.risk_alert?.risk_level === 'emergency'
  if (!emergency) return null
  return `${fallback}:${typeof value.metric_id === 'string' ? value.metric_id : Date.now()}`
}

export function getMetricEmergency(metrics: Metric[]): string | null {
  const ids = metrics
    .filter((metric) => metric.risk_level === 'emergency' || metric.risk_alert?.risk_level === 'emergency')
    .map((metric) => `${metric.member_id}:${metric.metric_id}`)
    .sort()
  return ids.length ? `metrics:${ids.join('|')}` : null
}

export function buildTrendSeries(points: MetricPoint[]) {
  const groups = new Map<string, MetricPoint[]>()
  for (const point of points) {
    const key = `${point.unit}::${point.glucose_context ?? 'not_applicable'}`
    groups.set(key, [...(groups.get(key) ?? []), point])
  }
  return [...groups.entries()].map(([key, groupPoints]) => {
    const [unit = '', context] = key.split('::')
    const first = groupPoints[0]!
    const label = context && context !== 'not_applicable'
      ? `${glucoseContextLabels[context as keyof typeof glucoseContextLabels]} · ${unit}`
      : unit
    const values = groupPoints.map((point) => point.value)
    const abnormalIds = groupPoints.flatMap((point) => point.metric_id ? [point.metric_id] : [])
    return {
      key,
      label,
      unit,
      points: groupPoints,
      simulated: groupPoints.some((point) => point.source === 'simulated_device'),
      summary: `${label}共 ${groupPoints.length} 条记录，范围 ${Math.min(...values)}–${Math.max(...values)} ${unit}。${first.source === 'simulated_device' ? '包含模拟设备数据。' : ''}`,
      abnormalIds,
    }
  })
}

export function getShanghaiWeek(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
  }).formatToParts(date)
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  const day = new Date(`${value('year')}-${value('month')}-${value('day')}T00:00:00Z`)
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(value('weekday'))
  day.setUTCDate(day.getUTCDate() - Math.max(0, weekday))
  return day.toISOString().slice(0, 10)
}
