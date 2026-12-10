import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mockSession } from '../src/mocks/session'

// D-06-04 使用浏览器路由模拟 A 无权限、B 有权限，不代表真实后端联调。
test.use({ serviceWorkers: 'block' })

const taskA = '00000000-0000-4000-8000-000000006013'
const taskB = '00000000-0000-4000-8000-000000006023'
const memberId = '00000000-0000-4000-8000-000000000002'
const sourceB = 'source-b-authorized'
const resultB = {
  summary: '有权任务 B 的浏览器结果',
  findings: ['B 合成发现'], actions: ['由用户确认后续事项'], uncertainties: [],
  evidence: [{
    source_id: sourceB, title: 'B 任务证据', section: '合成章节',
    excerpt: '只应属于 B 的合成摘录', url: null,
  }],
  risk_level: 'attention', need_human_review: true,
  trace_id: '00000000-0000-4000-8000-000000006024',
}
const completedB = {
  task_id: taskB, member_id: memberId, workflow: 'report_to_followup',
  status: 'completed', completion: 'full', progress: 100,
  trace_id: resultB.trace_id, result: resultB, failure: null,
  created_at: '2026-11-30T08:00:00+08:00', subtasks: [],
}
const traceB = {
  trace_id: resultB.trace_id, task_id: taskB,
  events: [{
    step: 'retrieval', status: 'completed', at: '2026-11-30T08:00:01+08:00',
    agent_name: 'report_agent', tool_name: null, knowledge_ids: [sourceB],
    duration_ms: 18, tokens: null, error_code: null, attempt: 1,
    request_id: '00000000-0000-4000-8000-000000000017',
  }],
}

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(resolve(process.cwd(), '../docs/api/mock', name), 'utf8'))
}

async function installRoutes(page: Page, requests: Record<string, number>) {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    const json = (data: unknown, status = 200) => route.fulfill({ status, json: data })
    const denied = () => json({
      code: 20002, message: '任务 A 无权访问', details: {},
      request_id: '00000000-0000-4000-8000-000000000017',
    }, 403)
    if (path === '/api/v1/families') return json(fixture('list_families.json'))
    if (path.endsWith('/members')) return json(fixture('list_members.json'))
    const traceMatch = path.match(/^\/api\/v1\/agent\/tasks\/([^/]+)\/trace$/)
    if (traceMatch) {
      const id = traceMatch[1]!
      requests[`trace:${id}`] = (requests[`trace:${id}`] ?? 0) + 1
      return id === taskB
        ? json({ code: 0, message: 'ok', request_id: '00000000-0000-4000-8000-000000000017', data: traceB })
        : denied()
    }
    const taskMatch = path.match(/^\/api\/v1\/agent\/tasks\/([^/]+)$/)
    if (taskMatch) {
      const id = taskMatch[1]!
      requests[`task:${id}`] = (requests[`task:${id}`] ?? 0) + 1
      return id === taskB
        ? json({ code: 0, message: 'ok', request_id: '00000000-0000-4000-8000-000000000017', data: completedB })
        : denied()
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

async function submitTask(page: Page, id: string, technical = false) {
  const input = page.getByLabel(technical ? '任务 ID' : '使用任务 ID 重查', { exact: true })
  await input.fill(id)
  const button = technical
    ? page.getByRole('button', { name: '加载 Trace', exact: true })
    : page.getByRole('button', { name: /查询原任务/ })
  await button.click()
}

test('D-06-04 结果页原页完成 A→403→B→200，回到 A 仍拒绝', async ({ page }) => {
  const requests: Record<string, number> = {}
  await installRoutes(page, requests)
  await openPage(page, `/agent/tasks/${taskA}`)
  await expect(page.getByText('暂无访问权限', { exact: true })).toBeVisible()

  await submitTask(page, taskB)
  await expect(page).toHaveURL(new RegExp(`/agent/tasks/${taskB}$`))
  await expect(page.getByText(resultB.summary, { exact: true })).toBeVisible()
  await page.getByText('B 任务证据', { exact: true }).click()
  await expect(page.getByText('只应属于 B 的合成摘录', { exact: true })).toBeVisible()
  expect(requests[`task:${taskB}`]).toBeGreaterThan(0)

  await submitTask(page, taskA)
  await expect(page).toHaveURL(new RegExp(`/agent/tasks/${taskA}$`))
  await expect(page.getByText('暂无访问权限', { exact: true })).toBeVisible()
  await expect(page.getByText(resultB.summary, { exact: true })).toHaveCount(0)
  await expect(page.getByText('只应属于 B 的合成摘录', { exact: true })).toHaveCount(0)
})

test('D-06-04 技术视图原页完成 A→403→B→200，回到 A 不残留 B', async ({ page }) => {
  const requests: Record<string, number> = {}
  await installRoutes(page, requests)
  await openPage(page, `/tech-view?task_id=${taskA}`)
  await expect(page.getByText('暂无访问权限', { exact: true })).toBeVisible()

  await submitTask(page, taskB, true)
  await expect(page).toHaveURL(new RegExp(`/tech-view\\?task_id=${taskB}$`))
  await expect(page.getByText(sourceB, { exact: true })).toBeVisible()
  await expect(page.getByText('检索知识依据', { exact: true })).toBeVisible()
  expect(requests[`task:${taskB}`]).toBeGreaterThan(0)
  expect(requests[`trace:${taskB}`]).toBeGreaterThan(0)

  await submitTask(page, taskA, true)
  await expect(page).toHaveURL(new RegExp(`/tech-view\\?task_id=${taskA}$`))
  await expect(page.getByText('暂无访问权限', { exact: true })).toBeVisible()
  await expect(page.getByText(sourceB, { exact: true })).toHaveCount(0)
  await expect(page.getByText('检索知识依据', { exact: true })).toHaveCount(0)
})
