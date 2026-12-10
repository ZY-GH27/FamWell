import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { toErrorViewModel } from '@/utils/errors'
import { useMemberAccess } from '../shared/useMemberAccess'

const medicationQueryKeys = [
  'medications',
  'medicationPlans',
  'medicationAdherence',
  'medicationNotifications',
]

export function clearMedicationQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  type: 'all' | 'inactive' = 'all',
) {
  for (const queryKey of medicationQueryKeys) {
    queryClient.removeQueries({ queryKey: [queryKey], type })
  }
}

export function useMedicationAccess() {
  const result = useMemberAccess()
  const access = result.access
  return {
    ...result,
    canReadMedications: access?.medications === 'active',
    canWriteMedications: Boolean(access?.profile && access.medications === 'active'),
    canReadNotifications: access?.notifications === 'active',
  }
}

/** 权限错误保留当前查询用于展示；其他缓存立即删除，离开页面后再删除当前旧数据。 */
export function useMedicationPermissionCleanup(...errors: unknown[]) {
  const queryClient = useQueryClient()
  const denied = errors.some((error) => error && toErrorViewModel(error).permission)
  useEffect(() => {
    if (!denied) return
    clearMedicationQueries(queryClient, 'inactive')
    return () => clearMedicationQueries(queryClient, 'inactive')
  }, [denied, queryClient])
}
