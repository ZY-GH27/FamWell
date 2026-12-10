import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { getMemberAccess } from '@/api/family'
import { useSessionStore } from '@/stores/session'
import { toErrorViewModel } from '@/utils/errors'

/** 共享照护者可读，只有资料主体本人获得写操作入口。 */
export function useMemberAccess() {
  const queryClient = useQueryClient()
  const memberId = useSessionStore((state) => state.currentMemberId)
  const userId = useSessionStore((state) => state.currentUser?.user_id)
  const query = useQuery({
    queryKey: ['access', memberId, userId],
    queryFn: () => getMemberAccess(memberId!),
    enabled: Boolean(memberId),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const permissionDenied = query.error ? toErrorViewModel(query.error).permission : false
  const accessRevoked = Boolean(
    query.data && (['reports', 'medications', 'metrics', 'follow_ups', 'notifications'] as const)
      .some((scope) => ['revoked', 'expired'].includes(query.data![scope])),
  )

  useEffect(() => {
    if (!permissionDenied && !accessRevoked) return
    const sensitiveKeys = [
      'report',
      'reports',
      'followUps',
      'health',
      'medications',
      'medicationPlans',
      'medicationAdherence',
      'medicationNotifications',
      'metrics',
      'trends',
      'weekly',
      'visitPackage',
      'chronicPlans',
      'monitoringCalendar',
      'caregiverNotifications',
      'followUpSummary',
    ]
    // 权限接口可用 200 + revoked 表示撤权；活动查询也含旧数据，不能只清理 inactive。
    sensitiveKeys.forEach((key) => queryClient.removeQueries({ queryKey: [key] }))
  }, [permissionDenied, accessRevoked, queryClient])

  const access = query.data
  return {
    ...query,
    memberId,
    access,
    canWriteReports: Boolean(access?.profile && access.reports === 'active'),
    canWriteFollowUps: Boolean(access?.profile && access.follow_ups === 'active'),
    canReadReports: Boolean(access?.reports === 'active'),
  }
}
