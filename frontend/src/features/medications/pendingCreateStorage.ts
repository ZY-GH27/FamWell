import type { components } from '@/types/api'

export type PendingCreate = {
  body: components['schemas']['MedicationCreateRequest']
  nextPhase: 'entry' | 'review'
  startedAt: number
}

const storagePrefix = 'famwell.medication.pending-create.v1'
const bodyFields = [
  'family_id', 'member_id', 'drug_id', 'source', 'doctor', 'issued_on',
  'dose_value', 'unit', 'frequency', 'route', 'course_start', 'course_end',
  'daily_times', 'special_populations',
] as const

function storageKey(familyId: string, memberId: string) {
  return `${storagePrefix}:${familyId}:${memberId}`
}

function isPendingCreate(value: unknown, familyId: string, memberId: string): value is PendingCreate {
  if (!value || typeof value !== 'object') return false
  const pending = value as Partial<PendingCreate>
  if ((pending.nextPhase !== 'entry' && pending.nextPhase !== 'review') ||
    typeof pending.startedAt !== 'number' || !Number.isFinite(pending.startedAt) || pending.startedAt <= 0 ||
    !pending.body || typeof pending.body !== 'object') return false
  const body = pending.body as Record<string, unknown>
  return body.family_id === familyId && body.member_id === memberId &&
    bodyFields.every((field) => Object.prototype.hasOwnProperty.call(body, field))
}

/** 仅在当前标签页保存未完成提交字段，不写入登录令牌或长期本地存储。 */
export function loadPendingCreate(familyId: string, memberId: string): PendingCreate | null {
  if (typeof window === 'undefined') return null
  try {
    const key = storageKey(familyId, memberId)
    const raw = window.sessionStorage.getItem(key)
    if (!raw) return null
    const value: unknown = JSON.parse(raw)
    if (isPendingCreate(value, familyId, memberId)) return value
    window.sessionStorage.removeItem(key)
    return null
  } catch {
    return null
  }
}

export function savePendingCreate(pending: PendingCreate): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(
      storageKey(pending.body.family_id, pending.body.member_id),
      JSON.stringify(pending),
    )
  } catch {
    // 浏览器禁用会话存储时仍保留内存恢复，不影响本次请求和既有安全阻断。
  }
}

export function clearPendingCreate(familyId: string, memberId: string): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.removeItem(storageKey(familyId, memberId))
  } catch {
    // 存储不可用时由成员隔离和内存清理继续保证当前页面安全。
  }
}
