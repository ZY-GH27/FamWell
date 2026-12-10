import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mockSession } from '../src/mocks/session'

// 使用浏览器路由模拟跨会话撤权；不依赖 MSW，也不冒充真实后端联调。
test.use({ serviceWorkers: 'block' })

const taskId = '00000000-0000-4000-8000-000000000013'
const memberId = '00000000-0000-4000-8000-000000000002'
const sourceId = '00000000-0000-4000-8000-000000006101'
const result = {
  summary: 'D-06-02 合成任务结果',
  findings: ['合成发现'],
  actions: ['复查时由用户与医生确认'],
  uncertainties: ['合成不确定项'],
  evidence: [{
    source_id: sourceId,
    title: '撤权复核证据',
    section: '合成章节',
    excerpt: '撤权后必须隐藏的合成证据摘录',
    url: null,
  }],
  risk_level: 'attention',
  need_human_review: true,
  trace_id: '00000000-0000-4000-8000-000000000014',
}
const completedTask = {
  task_id: taskId,
  member_id: memberId,
  workflow: 'report_to_followup',
  status: 'completed',
  completion: 'full',
  progress: 100,
  trace_id: result.trace_id,
  result,
  failure: null,
  created_at: '2026-11-30T08:00:00+08:00',
  subtasks: [],
}
const trace = {
  trace_id: result.trace_id,
  task_id: taskId,
  events: [{
    step: 'retrieval', status: 'completed', at: '2026-11-30T08:00:01+08:00',
    agent_name: 'report_agent', tool_name: null, knowledge_ids: [sourceId],
    duration_ms: 12, tokens: null, error_code: null, attempt: 1,
    request_id: '00000000-0000-4000-8000-000000000017',
  }],
}

interface RouteState {
  denyTask: boolean
  denyTrace: boolean
  holdTask: boolean
  holdTrace: boolean
  taskRequests: number
  traceRequests: number
  sseRequests: number
  releaseTask?: () => void
  releaseTrace?: () => void
}

function routeState(): RouteState {
  return {
    denyTask: false, denyTrace: false, holdTask: false, holdTrace: false,
    taskRequests: 0, traceRequests: 0, sseRequests: 0,
  }
}

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(resolve(process.cwd(), '../docs/api/mock', name), 'utf8'))
}

async function installRoutes(page: Page, state: RouteState) {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    const json = (data: unknown, status = 200) => route.fulfill({ status, json: data })
    const denied = () => json({
      code: 20002, message: '共享授权已撤销', details: {},
      request_id: '00000000-0000-4000-8000-000000000017',
    }, 403)
    if (path === '/api/v1/families') return json(fixture('list_families.json'))
    if (path.endsWith('/members')) {
      const body = fixture('list_members.json') as {
        data: { items: Array<Record<string, unknown>>; total: number }
      }
      body.data.items.push({
        ...body.data.items[0], member_id: 'another-member', name: '另一合成成员',
      })
      body.data.total = 2
      return json(body)
    }
    if (path === `/api/v1/agent/tasks/${taskId}/events`) {
      state.sseRequests += 1
      return route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
        body: `event: completed\nid: terminal\ndata: ${JSON.stringify({ task_id: taskId, result })}\n\n`,
      })
    }
    if (path === `/api/v1/agent/tasks/${taskId}/trace`) {
      state.traceRequests += 1
      if (state.holdTrace) await new Promise<void>((resolve) => { state.releaseTrace = resolve })
      return state.denyTrace ? denied() : json({ code: 0, message: 'ok', request_id: '00000000-0000-4000-8000-000000000017', data: trace })
    }
    if (path === `/api/v1/agent/tasks/${taskId}`) {
      state.taskRequests += 1
      if (state.holdTask) await new Promise<void>((resolve) => { state.releaseTask = resolve })
      return state.denyTask ? denied() : json({ code: 0, message: 'ok', request_id: '00000000-0000-4000-8000-000000000017', data: completedTask })
    }
    return json({ code: 10003, message: '未登记测试路径', details: {}, request_id: '00000000-0000-4000-8000-000000000017' }, 404)
  })
}

async function openPage(page: Page, path: string) {
  await page.goto('/login')
  await page.evaluate(async ({ session, target }) => {
    const modulePath = '/src/stores/session.ts'
    const { useSessionStore } = await import(/* @vite-ignore */ modulePath) as typeof import('../src/stores/session')
    useSessionStore.setState(session)
    window.history.replaceState(null, '', target)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, { session: mockSession, target: path })
}

test('D-06-02 终态结果展开证据后，跨会话撤权无需操作即可隐藏', async ({ page }) => {
  const state = routeState()
  await installRoutes(page, state)
  await openPage(page, `/agent/tasks/${taskId}`)
  await expect(page.getByText(result.summary, { exact: true })).toBeVisible()
  await page.getByText('撤权复核证据', { exact: true }).click()
  await expect(page.getByText(result.evidence[0]!.excerpt, { exact: true })).toBeVisible()
  expect(state.sseRequests).toBe(0)

  state.denyTask = true
  await expect(page.getByText('暂无访问权限', { exact: true })).toBeVisible({ timeout: 5_000 })
  await expect(page.getByText(result.summary, { exact: true })).toHaveCount(0)
  await expect(page.getByText(result.evidence[0]!.excerpt, { exact: true })).toHaveCount(0)
})

test('D-06-02 技术视图恢复时先复核，仍有权限则恢复，撤权后隐藏 Trace', async ({ page }) => {
  const state = routeState()
  await installRoutes(page, state)
  await openPage(page, `/tech-view?task_id=${taskId}`)
  await expect(page.getByText(sourceId, { exact: true }).first()).toBeVisible()

  state.holdTrace = true
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByText('页面已恢复，正在重新核验 Trace 权限')).toBeVisible()
  await expect(page.getByText(sourceId, { exact: true })).toHaveCount(0)
  await expect.poll(() => state.releaseTrace).toBeDefined()
  state.holdTrace = false
  state.releaseTrace!()
  await expect(page.getByText(sourceId, { exact: true }).first()).toBeVisible()

  state.denyTrace = true
  await expect(page.getByText('暂无访问权限', { exact: true })).toBeVisible({ timeout: 5_000 })
  await expect(page.getByText(sourceId, { exact: true })).toHaveCount(0)
  await expect(page.getByText('检索知识依据', { exact: true })).toHaveCount(0)
})

test('D-06-02 切换成员和账号时旧结果立即失效', async ({ page }) => {
  const state = routeState()
  await installRoutes(page, state)
  await openPage(page, `/agent/tasks/${taskId}`)
  await expect(page.getByText(result.summary, { exact: true })).toBeVisible()

  await page.evaluate(async () => {
    const modulePath = '/src/stores/session.ts'
    const { useSessionStore } = await import(/* @vite-ignore */ modulePath) as typeof import('../src/stores/session')
    useSessionStore.getState().setCurrentMember('another-member', '另一合成成员')
  })
  await expect(page.getByText(result.summary, { exact: true })).toHaveCount(0)
  await expect(page.getByText('暂无访问权限', { exact: true })).toBeVisible()

  state.holdTask = true
  await page.evaluate(async () => {
    const modulePath = '/src/stores/session.ts'
    const { useSessionStore } = await import(/* @vite-ignore */ modulePath) as typeof import('../src/stores/session')
    useSessionStore.getState().setCurrentMember('00000000-0000-4000-8000-000000000002', '张建国')
    useSessionStore.getState().setCurrentUser({
      user_id: 'another-user', username: 'another', display_name: '另一账号', roles: ['caregiver'],
    })
  })
  await expect(page.getByText(result.summary, { exact: true })).toHaveCount(0)
  await expect(page.getByText('正在核验权限并读取任务', { exact: true })).toBeVisible()
  await expect.poll(() => state.releaseTask).toBeDefined()
  state.holdTask = false
  state.releaseTask!()
  await expect(page.getByText(result.summary, { exact: true })).toBeVisible()
})
