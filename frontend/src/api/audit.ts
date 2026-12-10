import type { components, operations } from '@/types/api'
import { request } from './client'

export function listAuditLogs(
  params: operations['list_audit_logs']['parameters']['query'],
) {
  return request<components['schemas']['AuditLogPageResponse']['data']>({
    url: '/audit-logs',
    method: 'GET',
    params,
  })
}
