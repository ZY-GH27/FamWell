import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { API_BASE_URL } from '../../src/config/api'
import { handlers } from '../../src/mocks/handlers'
import type { components } from '../../src/types/api'

const server = setupServer(...handlers)
const familyId = '00000000-0000-4000-8000-000000000001'
const taskId = '00000000-0000-4000-8000-000000000013'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

async function scenario(path: string, value: string) {
  return fetch(`${API_BASE_URL}${path}`, { headers: { 'X-Mock-Scenario': value } })
}

describe('docs/api/mock 场景回归', () => {
  it('get_dashboard.partial 返回成功信封和缺失区块', async () => {
    const response = await scenario(`/families/${familyId}/dashboard`, 'partial')
    const body = (await response.json()) as components['schemas']['DashboardResponse']
    expect(response.status).toBe(200)
    expect(response.headers.get('x-request-id')).toBe(body.request_id)
    expect(body.data.unavailable_sections).toEqual(['latest_reports'])
    expect(body.data.latest_metrics).toHaveLength(1)
  })

  it('error_20002 返回 HTTP 403 和真实 request_id', async () => {
    const response = await scenario(`/families/${familyId}/dashboard`, 'error_20002')
    const body = (await response.json()) as components['schemas']['Error20002']
    expect(response.status).toBe(403)
    expect(body.code).toBe(20002)
    expect(body.message).toBe('没有操作权限')
    expect(response.headers.get('x-request-id')).toBe(body.request_id)
  })

  it('get_agent_task.failed 明确失败且不提供伪造结果', async () => {
    const response = await scenario(`/agent/tasks/${taskId}`, 'failed')
    const body = (await response.json()) as components['schemas']['AgentTaskResponse']
    expect(response.status).toBe(200)
    expect(body.data.status).toBe('failed')
    expect(body.data.result).toBeNull()
    expect(body.data.failure).toEqual({
      code: 70001,
      message: 'Agent 服务不可用',
      retryable: false,
    })
  })

  it('get_agent_task.emergency 保留规则确定的紧急风险', async () => {
    const response = await scenario(`/agent/tasks/${taskId}`, 'emergency')
    const body = (await response.json()) as components['schemas']['AgentTaskResponse']
    expect(response.status).toBe(200)
    expect(body.data.status).toBe('completed')
    expect(body.data.result?.risk_level).toBe('emergency')
    expect(body.data.result?.summary).toBe('紧急：请立即拨打 120 或前往急诊')
    expect(body.data.result?.need_human_review).toBe(true)
  })
})
