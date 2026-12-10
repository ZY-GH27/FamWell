import { http, HttpResponse, type HttpHandler } from 'msw'
import { API_BASE_URL } from '@/config/api'
import { getErrorHttpStatus } from '@/utils/errorCodes'

const mockFiles = import.meta.glob('../../../docs/api/mock/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, unknown>

type MockMethod = 'get' | 'post' | 'put' | 'patch' | 'delete'
type MockOperation = {
  operationId: string
  method: MockMethod
  path: string
  successStatus: number
  sse?: boolean
}

const operations: MockOperation[] = [
  { operationId: 'health', method: 'get', path: '/health', successStatus: 200 },
  {
    operationId: 'get_readiness',
    method: 'get',
    path: '/health/ready',
    successStatus: 200,
  },
  { operationId: 'login', method: 'post', path: '/auth/login', successStatus: 200 },
  {
    operationId: 'refresh_session',
    method: 'post',
    path: '/auth/refresh',
    successStatus: 200,
  },
  { operationId: 'get_me', method: 'get', path: '/me', successStatus: 200 },
  { operationId: 'create_family', method: 'post', path: '/families', successStatus: 201 },
  {
    operationId: 'get_family',
    method: 'get',
    path: '/families/:family_id',
    successStatus: 200,
  },
  {
    operationId: 'get_dashboard',
    method: 'get',
    path: '/families/:family_id/dashboard',
    successStatus: 200,
  },
  {
    operationId: 'create_member',
    method: 'post',
    path: '/families/:family_id/members',
    successStatus: 201,
  },
  {
    operationId: 'list_members',
    method: 'get',
    path: '/families/:family_id/members',
    successStatus: 200,
  },
  {
    operationId: 'update_member',
    method: 'patch',
    path: '/families/:family_id/members',
    successStatus: 200,
  },
  {
    operationId: 'create_grant',
    method: 'post',
    path: '/members/:member_id/grants',
    successStatus: 201,
  },
  {
    operationId: 'revoke_grant',
    method: 'delete',
    path: '/members/:member_id/grants',
    successStatus: 200,
  },
  {
    operationId: 'upload_report',
    method: 'post',
    path: '/reports/upload',
    successStatus: 202,
  },
  {
    operationId: 'get_weekly_report',
    method: 'get',
    path: '/reports/weekly',
    successStatus: 200,
  },
  {
    operationId: 'get_report',
    method: 'get',
    path: '/reports/:report_id',
    successStatus: 200,
  },
  { operationId: 'list_reports', method: 'get', path: '/reports', successStatus: 200 },
  {
    operationId: 'confirm_report',
    method: 'post',
    path: '/reports/:report_id/confirm',
    successStatus: 200,
  },
  {
    operationId: 'retry_report',
    method: 'post',
    path: '/reports/:report_id/retry',
    successStatus: 202,
  },
  {
    operationId: 'get_report_trends',
    method: 'get',
    path: '/reports/:report_id/trends',
    successStatus: 200,
  },
  {
    operationId: 'get_report_visit_questions',
    method: 'get',
    path: '/reports/:report_id/visit-questions',
    successStatus: 200,
  },
  {
    operationId: 'update_report_visit_questions',
    method: 'patch',
    path: '/reports/:report_id/visit-questions',
    successStatus: 200,
  },
  {
    operationId: 'normalize_medication_drug',
    method: 'post',
    path: '/medications/drug-candidates',
    successStatus: 200,
  },
  {
    operationId: 'create_medication',
    method: 'post',
    path: '/medications',
    successStatus: 201,
  },
  {
    operationId: 'update_medication_draft',
    method: 'patch',
    path: '/medication-orders/:order_id',
    successStatus: 200,
  },
  {
    operationId: 'screen_medication_order',
    method: 'post',
    path: '/medication-orders/:order_id/screening',
    successStatus: 200,
  },
  {
    operationId: 'upload_prescription_photo',
    method: 'post',
    path: '/medication-orders/:order_id/photo',
    successStatus: 200,
  },
  {
    operationId: 'explain_medication_screening',
    method: 'post',
    path: '/medication-orders/:order_id/safety-explanation',
    successStatus: 200,
  },
  {
    operationId: 'list_medications',
    method: 'get',
    path: '/medications',
    successStatus: 200,
  },
  {
    operationId: 'confirm_medication_order',
    method: 'post',
    path: '/medication-orders/:order_id/confirm',
    successStatus: 200,
  },
  {
    operationId: 'list_medication_plans',
    method: 'get',
    path: '/medication-plans/:member_id',
    successStatus: 200,
  },
  {
    operationId: 'create_medication_checkin',
    method: 'post',
    path: '/medication-checkins',
    successStatus: 201,
  },
  {
    operationId: 'get_medication_adherence',
    method: 'get',
    path: '/medication-adherence',
    successStatus: 200,
  },
  {
    operationId: 'list_medication_notifications',
    method: 'get',
    path: '/medication-notifications',
    successStatus: 200,
  },
  { operationId: 'create_metric', method: 'post', path: '/metrics', successStatus: 201 },
  { operationId: 'list_metrics', method: 'get', path: '/metrics', successStatus: 200 },
  {
    operationId: 'get_metric_trends',
    method: 'get',
    path: '/metrics/trends',
    successStatus: 200,
  },
  {
    operationId: 'preview_simulated_metrics',
    method: 'post',
    path: '/metrics/simulation',
    successStatus: 200,
  },
  {
    operationId: 'create_monitor_agent_task',
    method: 'post',
    path: '/monitoring/agent',
    successStatus: 200,
  },
  {
    operationId: 'create_follow_up',
    method: 'post',
    path: '/follow-ups',
    successStatus: 201,
  },
  {
    operationId: 'list_follow_ups',
    method: 'get',
    path: '/follow-ups',
    successStatus: 200,
  },
  {
    operationId: 'update_follow_up',
    method: 'patch',
    path: '/follow-ups/:id',
    successStatus: 200,
  },
  {
    operationId: 'get_follow_up_summary',
    method: 'get',
    path: '/follow-ups/:follow_up_id/questionnaire',
    successStatus: 200,
  },
  {
    operationId: 'complete_follow_up_questionnaire',
    method: 'post',
    path: '/follow-ups/:follow_up_id/questionnaire',
    successStatus: 200,
  },
  {
    operationId: 'list_chronic_plans',
    method: 'get',
    path: '/chronic-plans',
    successStatus: 200,
  },
  {
    operationId: 'create_chronic_plan',
    method: 'post',
    path: '/chronic-plans',
    successStatus: 201,
  },
  {
    operationId: 'get_monitoring_calendar',
    method: 'get',
    path: '/monitoring-calendar',
    successStatus: 200,
  },
  {
    operationId: 'create_monitoring_schedule',
    method: 'post',
    path: '/monitoring-schedules',
    successStatus: 201,
  },
  {
    operationId: 'list_caregiver_notifications',
    method: 'get',
    path: '/caregiver-notifications',
    successStatus: 200,
  },
  {
    operationId: 'create_caregiver_notification',
    method: 'post',
    path: '/caregiver-notifications',
    successStatus: 201,
  },
  {
    operationId: 'retry_caregiver_notification',
    method: 'post',
    path: '/caregiver-notifications/:notification_id/retry',
    successStatus: 200,
  },
  {
    operationId: 'create_visit_package',
    method: 'post',
    path: '/visit-packages',
    successStatus: 201,
  },
  {
    operationId: 'get_visit_package',
    method: 'get',
    path: '/visit-packages/:id',
    successStatus: 200,
  },
  {
    operationId: 'create_agent_task',
    method: 'post',
    path: '/agent/tasks',
    successStatus: 202,
  },
  {
    operationId: 'get_agent_task',
    method: 'get',
    path: '/agent/tasks/:task_id',
    successStatus: 200,
  },
  {
    operationId: 'get_agent_trace',
    method: 'get',
    path: '/agent/tasks/:task_id/trace',
    successStatus: 200,
  },
  {
    operationId: 'stream_agent_events',
    method: 'get',
    path: '/agent/tasks/:task_id/events',
    successStatus: 200,
    sse: true,
  },
  {
    operationId: 'get_agent_preferences',
    method: 'get',
    path: '/members/:member_id/agent-preferences',
    successStatus: 200,
  },
  {
    operationId: 'put_agent_preferences',
    method: 'put',
    path: '/members/:member_id/agent-preferences',
    successStatus: 200,
  },
  {
    operationId: 'list_audit_logs',
    method: 'get',
    path: '/audit-logs',
    successStatus: 200,
  },
  { operationId: 'list_families', method: 'get', path: '/families', successStatus: 200 },
  {
    operationId: 'list_grants',
    method: 'get',
    path: '/members/:member_id/grants',
    successStatus: 200,
  },
  {
    operationId: 'remove_member',
    method: 'delete',
    path: '/families/:family_id/members/:member_id',
    successStatus: 200,
  },
  {
    operationId: 'list_family_invitations',
    method: 'get',
    path: '/me/family-invitations',
    successStatus: 200,
  },
  {
    operationId: 'accept_member',
    method: 'post',
    path: '/members/:member_id/accept',
    successStatus: 200,
  },
  {
    operationId: 'get_member_access',
    method: 'get',
    path: '/members/:member_id/access',
    successStatus: 200,
  },
  {
    operationId: 'get_profile',
    method: 'get',
    path: '/members/:member_id/profile',
    successStatus: 200,
  },
  {
    operationId: 'create_profile',
    method: 'post',
    path: '/members/:member_id/profile',
    successStatus: 201,
  },
  {
    operationId: 'update_profile',
    method: 'patch',
    path: '/members/:member_id/profile',
    successStatus: 200,
  },
  {
    operationId: 'delete_profile',
    method: 'delete',
    path: '/members/:member_id/profile',
    successStatus: 200,
  },
  {
    operationId: 'export_health',
    method: 'get',
    path: '/members/:member_id/health-export',
    successStatus: 200,
  },
]

function readFixture(name: string): Record<string, unknown> {
  const fixture = mockFiles[`../../../docs/api/mock/${name}.json`]
  if (typeof fixture !== 'object' || fixture === null || Array.isArray(fixture)) {
    throw new Error(`缺少 Mock 文件：docs/api/mock/${name}.json`)
  }
  return fixture as Record<string, unknown>
}

function fixtureName(operationId: string, request: Request): string {
  const scenario = request.headers.get('x-mock-scenario')
  if (!scenario) return operationId
  if (scenario.startsWith('error_')) return scenario
  const variant = `${operationId}.${scenario}`
  return mockFiles[`../../../docs/api/mock/${variant}.json`] ? variant : operationId
}

function requestId(fixture: Record<string, unknown>): string {
  return typeof fixture.request_id === 'string'
    ? fixture.request_id
    : '00000000-0000-4000-8000-000000000017'
}

function createMockResponse(operation: MockOperation, request: Request) {
  const name = fixtureName(operation.operationId, request)
  const fixture = readFixture(name)
  const headers = { 'X-Request-ID': requestId(fixture) }
  const code = typeof fixture.code === 'number' ? fixture.code : 0
  if (code !== 0) {
    return HttpResponse.json(fixture, {
      status: getErrorHttpStatus(code) ?? 500,
      headers,
    })
  }
  if (operation.sse) {
    const events = Array.isArray(fixture.events) ? fixture.events : []
    const body = events
      .map((item) => {
        const event = item as { event: string; id: string; data: unknown }
        return `event: ${event.event}\nid: ${event.id}\ndata: ${JSON.stringify(event.data)}\n\n`
      })
      .join('')
    return new HttpResponse(body, {
      status: 200,
      headers: { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8' },
    })
  }
  return HttpResponse.json(fixture, { status: operation.successStatus, headers })
}

function register(operation: MockOperation): HttpHandler {
  const path = `${API_BASE_URL}${operation.path}`
  const resolver = ({ request }: { request: Request }) =>
    createMockResponse(operation, request)
  if (operation.method === 'get') return http.get(path, resolver)
  if (operation.method === 'post') return http.post(path, resolver)
  if (operation.method === 'put') return http.put(path, resolver)
  if (operation.method === 'patch') return http.patch(path, resolver)
  return http.delete(path, resolver)
}

// 仅用于本地 Mock 视觉场景的一像素合成 PNG；真实联调必须关闭 MSW。
const syntheticPreviewPng = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),
  (character) => character.charCodeAt(0),
)

export const handlers: HttpHandler[] = [
  http.get(`${API_BASE_URL}/reports/:report_id/preview/:page`, () => new HttpResponse(syntheticPreviewPng, {
    status: 200,
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' },
  })),
  http.get(`${API_BASE_URL}/visit-packages/:id/download`, ({ request }) => {
    const download = new URL(request.url).searchParams.get('download') !== 'false'
    const syntheticPdf = '%PDF-1.4\n% FamWell synthetic visit package\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n'
    return new HttpResponse(syntheticPdf, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="famwell-synthetic-visit-package.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    })
  }),
  ...operations.map(register),
]
