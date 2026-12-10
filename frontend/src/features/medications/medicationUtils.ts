import dayjs, { type Dayjs } from 'dayjs'
import timezone from 'dayjs/plugin/timezone'
import utc from 'dayjs/plugin/utc'
import { BusinessError } from '@/api/client'
import type {
  MedicationAdherence,
  MedicationPlan,
  MedicationScreening,
} from '@/api/medication'
import type { components } from '@/types/api'
import { DISPLAY_TIMEZONE } from '@/utils/time'

dayjs.extend(utc)
dayjs.extend(timezone)

export const MEDICATION_FIELD_LABELS: Record<string, string> = {
  drug_id: '药品候选选择',
  doctor: '开具医生',
  issued_on: '开具日期',
  dose_value: '剂量数值',
  unit: '剂量原单位',
  frequency: '每日频次',
  route: '用药途径',
  course_start: '疗程开始日期',
  course_end: '疗程结束日期',
  daily_times: '每日服药时刻（上海时区）',
  photo: '处方照片',
}

export const MEDICATION_FINDING_TYPES: Record<string, string> = {
  duplicate: '重复用药',
  allergy: '过敏风险',
  interaction: '相互作用',
  special_population: '特殊人群',
  unverified_allergy: '过敏史待核实',
}

export const PLAN_STATUS = {
  pending: { label: '待服', color: 'processing' },
  taken: { label: '已服', color: 'success' },
  missed: { label: '漏服', color: 'warning' },
  skipped: { label: '已跳过', color: 'default' },
} as const

export const ORDER_STATUS = {
  draft: { label: '草稿', color: 'warning' },
  confirmed: { label: '已确认', color: 'success' },
  ended: { label: '疗程结束', color: 'default' },
} as const

export function getMissingFields(error: unknown): string[] {
  if (!(error instanceof BusinessError) || error.code !== 40001) return []
  const details = error.details
  if (typeof details !== 'object' || details === null || !('missing_fields' in details)) return []
  const fields = details.missing_fields
  return Array.isArray(fields)
    ? fields.filter((field): field is string => typeof field === 'string')
    : []
}

export function getBlockedScreening(error: unknown): MedicationScreening | null {
  if (!(error instanceof BusinessError) || error.code !== 40003) return null
  const details = error.details
  if (typeof details !== 'object' || details === null || !('screening' in details)) return null
  return (details.screening as MedicationScreening | undefined) ?? null
}

export function formatMissingFields(fields: string[]): string {
  return fields.map((field) => MEDICATION_FIELD_LABELS[field] ?? field).join('、')
}

export function formatRatio(ratio: number | null): string {
  return ratio === null ? '—' : `${Math.round(ratio * 1000) / 10}%`
}

export function buildAdherenceSummary(data: MedicationAdherence): string {
  const range = `${dayjs(data.from).tz(DISPLAY_TIMEZONE).format('YYYY-MM-DD')} 至 ${dayjs(data.to).tz(DISPLAY_TIMEZONE).subtract(1, 'day').format('YYYY-MM-DD')}`
  if (data.ratio === null || data.planned === 0) {
    return `${range}没有已到计划时间的应服记录，依从性比例保持为空。`
  }
  return `${range}应服 ${data.planned} 次，已服 ${data.taken} 次，依从性为 ${formatRatio(data.ratio)}。图表使用真实计划与打卡次数，未来计划不计入分母。`
}

export function formatAdherenceBucketLabel(startDate: string, groupBy: 'day' | 'week'): string {
  const start = dayjs(startDate)
  if (groupBy === 'day') return start.format('MM-DD')
  return `${start.format('MM-DD')} 周`
}

export function startOfShanghaiDay(value: Dayjs | string): Dayjs {
  const date = typeof value === 'string' ? value : value.tz(DISPLAY_TIMEZONE).format('YYYY-MM-DD')
  return dayjs.tz(`${date}T00:00:00`, DISPLAY_TIMEZONE)
}

export function toHalfOpenIsoRange(from: Dayjs, to: Dayjs): { from: string; to: string } {
  return { from: from.toISOString(), to: to.toISOString() }
}

export function startOfMonday(value: Dayjs): Dayjs {
  const day = value.day()
  return value.subtract(day === 0 ? 6 : day - 1, 'day')
}

export function calendarDays(anchor: Dayjs, view: 'month' | 'week'): Dayjs[] {
  if (view === 'week') {
    const start = startOfMonday(anchor)
    return Array.from({ length: 7 }, (_, index) => start.add(index, 'day'))
  }
  const monthStart = anchor.startOf('month')
  const start = startOfMonday(monthStart)
  const monthEnd = anchor.endOf('month')
  const lastWeekStart = startOfMonday(monthEnd)
  const count = Math.max(35, lastWeekStart.diff(start, 'day') + 7)
  return Array.from({ length: count }, (_, index) => start.add(index, 'day'))
}

export function planBelongsToShanghaiDay(plan: MedicationPlan, day: Dayjs): boolean {
  return dayjs(plan.scheduled_at).tz(DISPLAY_TIMEZONE).isSame(day, 'day')
}

export function medicationPermissionDescription(
  access: components['schemas']['MemberAccess'] | undefined,
  scope: 'medications' | 'notifications' = 'medications',
): string | undefined {
  const status = access?.[scope]
  if (status === 'revoked') return '共享已被撤销，原用药缓存、选中记录和提醒已清理。'
  if (status === 'expired') return '共享授权已过期，请成员本人重新授权后再查看。'
  if (status === 'unshared') return '该成员未向你开放用药数据，可联系成员本人调整共享范围。'
  return undefined
}

export function isFixedDailyOrder(order: {
  frequency?: number | null
  daily_times?: string[] | null
}): boolean {
  return Boolean(
    order.frequency &&
      order.daily_times?.length &&
      order.frequency === order.daily_times.length,
  )
}
