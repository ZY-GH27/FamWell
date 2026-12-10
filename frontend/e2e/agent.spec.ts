import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// 本用例使用浏览器路由模拟真实 HTTP/SSE，不启动或依赖 MSW Service Worker。
test.use({ serviceWorkers: 'block' })

const mockDir = resolve(process.cwd(), '../docs/api/mock')
interface MockEnvelope extends Record<string, unknown> {
  data: Record<string, unknown> & { items: Array<Record<string, unknown>> }
}
function fixture(name: string): MockEnvelope {
  return JSON.parse(readFileSync(resolve(mockDir, `${name}.json`), 'utf8')) as MockEnvelope
}

const taskId = '00000000-0000-4000-8000-000000000013'
const reportId = '00000000-0000-4000-8000-000000000004'
const result = {
  summary: '报告解读与复查准备已完成。',
  findings: ['合成指标高于本次报告参考范围。'],
  actions: ['在复查任务页由用户确认后续事项'],
  uncertainties: ['近期症状变化未知'],
  evidence: [{
    source_id: '00000000-0000-4000-8000-000000006101',
    title: '合成指标参考资料', section: '结果解释', excerpt: '合成证据摘录，仅用于测试。', url: null,
  }],
  risk_level: 'attention',
  need_human_review: true,
  trace_id: '00000000-0000-4000-8000-000000000014',
}
const traceEvents = [
  ['authorization', 'orchestrator', 'check_access', 3],
  ['rules', 'orchestrator', null, 2],
  ['tool', 'report_agent', 'compute_trend', 18],
  ['retrieval', 'report_agent', null, 22],
  ['model', 'report_agent', null, 126],
  ['summary', 'orchestrator', null, 4],
].map(([step, agent, tool, duration], index) => ({
  step, agent_name: agent, tool_name: tool, duration_ms: duration,
  status: 'completed', at: new Date(Date.UTC(2026, 10, 30, 0, 0, index)).toISOString(),
  knowledge_ids: step === 'retrieval' ? ['00000000-0000-4000-8000-000000006101'] : [],
  tokens: step === 'model' ? 320 : null, error_code: null, attempt: step === 'model' ? 1 : null,
  request_id: '00000000-0000-4000-8000-000000000017',
}))

test('FE-06 发起报告到复查任务并打开脱敏技术视图', async ({ page }, testInfo) => {
  let createBody: Record<string, unknown> | undefined
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body })

    if (path === '/api/v1/auth/login') return json(fixture('login'))
    if (path === '/api/v1/me') return json(fixture('get_me'))
    if (path === '/api/v1/families') return json(fixture('list_families'))
    if (path.endsWith('/members') && method === 'GET') return json(fixture('list_members'))
    if (path.endsWith('/dashboard')) return json(fixture('get_dashboard'))
    if (path.endsWith('/agent-preferences')) return json(fixture(method === 'PUT' ? 'put_agent_preferences' : 'get_agent_preferences'))
    if (path === '/api/v1/reports') {
      const body = fixture('list_reports')
      body.data.items[0].status = 'completed'
      return json(body)
    }
    if (path === `/api/v1/reports/${reportId}`) {
      const body = fixture('get_report')
      body.data.status = 'completed'
      body.data.confirmed = true
      body.data.progress = 100
      return json(body)
    }
    if (path === '/api/v1/agent/tasks' && method === 'POST') {
      createBody = request.postDataJSON()
      const body = fixture('create_agent_task')
      body.data.session_id = '00000000-0000-4000-8000-000000000018'
      return json(body, 202)
    }
    if (path === `/api/v1/agent/tasks/${taskId}/events`) {
      return route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' },
        body: `event: progress\nid: 1\ndata: ${JSON.stringify({ task_id: taskId, status: 'processing', progress: 50 })}\n\nevent: completed\nid: 2\ndata: ${JSON.stringify({ task_id: taskId, result })}\n\n`,
      })
    }
    if (path === `/api/v1/agent/tasks/${taskId}/trace`) {
      return json({ code: 0, message: 'ok', request_id: '00000000-0000-4000-8000-000000000017', data: { trace_id: result.trace_id, task_id: taskId, events: traceEvents } })
    }
    if (path === `/api/v1/agent/tasks/${taskId}`) {
      return json({ code: 0, message: 'ok', request_id: '00000000-0000-4000-8000-000000000017', data: {
        task_id: taskId, member_id: '00000000-0000-4000-8000-000000000002', session_id: '00000000-0000-4000-8000-000000000018',
        workflow: 'report_to_followup', status: 'completed', completion: 'full', progress: 100,
        trace_id: result.trace_id, created_at: '2026-11-30T08:00:00+08:00', failure: null,
        subtasks: [{ name: 'report_agent', status: 'completed', error_code: null }, { name: 'chronic_agent', status: 'completed', error_code: null }], result,
      } })
    }
    return json({ code: 10003, message: `未登记测试路径：${path}`, details: {}, request_id: '00000000-0000-4000-8000-000000000017' }, 404)
  })

  await page.goto('/login')
  await page.getByLabel('登录账号', { exact: true }).fill('zhangjianguo')
  await page.getByLabel('登录口令', { exact: true }).fill('FamWell-Local-Demo-02!')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL('/')

  await page.locator('.sidebar a[href="/agent"]').click()
  await expect(page.getByRole('heading', { name: 'Agent 助手', exact: true }).last()).toBeVisible()
  await page.getByRole('combobox', { name: '选择已确认报告', exact: true }).click()
  await page.getByText('张家合成体检报告', { exact: true }).last().click()
  await expect(page.getByTestId('agent-current-member')).toContainText('张建国')
  await page.getByRole('button', { name: /启动智能分析/ }).click()
  await expect(page).toHaveURL(new RegExp(`/agent/tasks/${taskId}$`))
  expect(createBody).toMatchObject({
    member_id: '00000000-0000-4000-8000-000000000002', workflow: 'report_to_followup', input: { report_id: reportId },
  })
  expect(createBody).not.toHaveProperty('question')
  await expect(page.getByText(result.summary, { exact: true })).toBeVisible()
  await expect(page.getByText('该结果需要医生或药师确认', { exact: true })).toBeVisible()
  await page.getByText('合成指标参考资料', { exact: true }).click()
  await expect(page.getByText('合成证据摘录，仅用于测试。', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: /打开技术视图/ }).click()
  await expect(page).toHaveURL(new RegExp(`/tech-view\\?task_id=${taskId}$`))
  await expect(page.getByText('健康总控 Agent', { exact: true })).toBeVisible()
  await expect(page.getByText('趋势计算工具', { exact: true })).toBeVisible()
  await expect(page.getByText('检索知识依据', { exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '320', exact: true })).toBeVisible()
  await expect(page.getByText('00000000-0000-4000-8000-000000006101', { exact: true }).first()).toBeVisible()
  await expect(page.getByText(/原始推理、报告正文/)).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('FE-06-trace.png'), fullPage: true, animations: 'disabled' })
})
