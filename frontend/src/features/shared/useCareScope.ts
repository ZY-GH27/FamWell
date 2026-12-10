import { useSessionStore } from '@/stores/session'
import { useMemberAccess } from './useMemberAccess'

export type CareScope = 'metrics' | 'follow_ups' | 'reports' | 'medications' | 'notifications'

/** 页面与查询共用同一次权限复核，避免未授权请求和旧成员数据闪现。 */
export function useCareScope(scope?: CareScope) {
  const familyId = useSessionStore((state) => state.currentFamilyId)
  const memberName = useSessionStore((state) => state.currentMemberName)
  const { memberId, access, ...query } = useMemberAccess()
  const permitted = scope ? access?.[scope] === 'active' : Boolean(access)
  const canWrite = Boolean(access?.profile)

  return {
    familyId,
    memberId,
    memberName,
    access,
    canWrite,
    permitted,
    ready: Boolean(familyId && memberId && permitted),
    ...query,
  }
}
