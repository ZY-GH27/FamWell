import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { collectRuntimeFailures } from '../helpers'
import { mockSession } from '../../src/mocks/session'
import type { components } from '../../src/types/api'

const familyId = '00000000-0000-4000-8000-000000000001'
const taskId = '00000000-0000-4000-8000-000000000013'
const emergencyText = '紧急：请立即拨打 120 或前往急诊'

function fixture<T>(name: string): T {
  return JSON.parse(
    readFileSync(resolve(process.cwd(), '../docs/api/mock', name), 'utf8'),
  ) as T
}

const dashboardFixture =
  fixture<components['schemas']['DashboardResponse']>('get_dashboard.json')
const metricsFixture =
  fixture<components['schemas']['MetricPageResponse']>('list_metrics.json')
const weeklyFixture = fixture<components['schemas']['WeeklyReportResponse']>(
  'get_weekly_report.json',
)
const agentEmergencyFixture = fixture<components['schemas']['AgentTaskResponse']>(
  'get_agent_task.emergency.json',
)
const familiesFixture =
  fixture<components['schemas']['FamilyPageResponse']>('list_families.json')
const membersFixture =
  fixture<components['schemas']['MemberPageResponse']>('list_members.json')
const monitoringAccessFixture =
  fixture<components['schemas']['MemberAccessResponse']>('get_member_access.json')
monitoringAccessFixture.data.metrics = 'active'
const permissionErrorFixture =
  fixture<components['schemas']['Error20002']>('error_20002.json')
const unavailableErrorFixture =
  fixture<components['schemas']['Error10006']>('error_10006.json')

interface OpenFixtureOptions {
  page: Page
  routePath: string
  apiPath: string
  response: unknown | ((requestIndex: number) => unknown)
  responseStatus?: number | ((requestIndex: number) => number)
  onApiRequest?: (requestIndex: number) => void
}

async function openWithFixture({
  page,
  routePath,
  apiPath,
  response,
  responseStatus = 200,
  onApiRequest,
}: OpenFixtureOptions) {
  let targetRequestCount = 0
  await page.route('http://localhost:8000/api/v1/**', async (route) => {
    const corsHeaders = {
      'Access-Control-Allow-Origin': 'http://127.0.0.1:7101',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Accept, Authorization, Content-Type',
    }
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders })
      return
    }

    const pathname = new URL(route.request().url()).pathname
    const isTarget = pathname === apiPath
    if (isTarget) {
      targetRequestCount += 1
      onApiRequest?.(targetRequestCount)
    }
    const backgroundFixture =
      pathname === '/api/v1/families'
        ? familiesFixture
        : pathname === `/api/v1/families/${familyId}/members`
          ? membersFixture
          : routePath === '/metrics' && pathname === `/api/v1/members/${mockSession.currentMemberId}/access`
            ? monitoringAccessFixture
            : undefined
    const payload = isTarget
      ? typeof response === 'function'
        ? await response(targetRequestCount)
        : response
      : (backgroundFixture ?? {
          code: 10007,
          message: '接口尚未实现',
          details: {},
          request_id: '00000000-0000-4000-8000-000000000017',
        })
    const httpStatus = isTarget
      ? typeof responseStatus === 'function'
        ? responseStatus(targetRequestCount)
        : responseStatus
      : backgroundFixture
        ? 200
        : 501
    await route.fulfill({
      status: httpStatus,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  })

  await page.goto('/login')
  await page.evaluate(
    async ({ session, path }) => {
      const modulePath = '/src/stores/session.ts'
      const { useSessionStore } = (await import(
        /* @vite-ignore */ modulePath
      )) as typeof import('../../src/stores/session')
      useSessionStore.setState(session)
      window.history.replaceState(null, '', path)
      window.dispatchEvent(new PopStateEvent('popstate'))
    },
    { session: mockSession, path: routePath },
  )
}

async function triggerStaleRefetch(page: Page) {
  await page.clock.fastForward(31_000)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('offline'))
    window.dispatchEvent(new Event('online'))
  })
}

async function expectEmergencyInterruption(
  page: Page,
  testInfo: TestInfo,
  ordinaryTexts: string[],
  needHumanReview: boolean,
  regionName = '紧急状态',
) {
  const dialog = page.getByRole('alertdialog', { name: '紧急提示' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: emergencyText })).toBeVisible()
  await expect(page.getByRole('link', { name: '拨打 120' })).toHaveAttribute(
    'href',
    'tel:120',
  )
  for (const text of ordinaryTexts) {
    await expect(page.getByText(text, { exact: true })).toHaveCount(0)
  }
  await page.screenshot({
    path: testInfo.outputPath('emergency.png'),
    fullPage: false,
    animations: 'disabled',
  })

  await page.getByRole('button', { name: '我已知晓' }).click()
  await expect(dialog).not.toBeVisible()
  await expect(page.getByRole('region', { name: regionName })).toBeVisible()
  await expect(
    page.getByText('紧急流程已中断普通操作，请优先采取紧急行动。'),
  ).toBeVisible()
  for (const text of ordinaryTexts) {
    await expect(page.getByText(text, { exact: true })).toHaveCount(0)
  }
  if (needHumanReview) {
    await expect(page.getByText('该结果需要医生或药师确认')).toBeVisible()
  } else {
    await expect(page.getByText('该结果需要医生或药师确认')).toHaveCount(0)
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true)
}

for (const viewport of [
  { name: '桌面', width: 1440, height: 960 },
  { name: '375px 移动端', width: 375, height: 812 },
]) {
  test(`${viewport.name}首页仅替换 Dashboard 风险字段后自动中断`, async ({
    page,
  }, testInfo) => {
    const failures = collectRuntimeFailures(page)
    await page.setViewportSize(viewport)
    const response = structuredClone(dashboardFixture)
    response.data.risk_level = 'emergency'
    response.data.need_human_review = true
    await openWithFixture({
      page,
      routePath: '/',
      apiPath: `/api/v1/families/${familyId}/dashboard`,
      response,
    })

    await expectEmergencyInterruption(
      page,
      testInfo,
      ['今日用药', '四个核心照护场景', '查看报告管理'],
      true,
    )
    expect(failures).toEqual([])
  })

  test(`${viewport.name}监测仅替换首条风险字段后自动中断`, async ({ page }, testInfo) => {
    const failures = collectRuntimeFailures(page)
    await page.setViewportSize(viewport)
    const response = structuredClone(metricsFixture)
    response.data.items[0]!.risk_level = 'emergency'
    await openWithFixture({
      page,
      routePath: '/metrics',
      apiPath: '/api/v1/metrics',
      response,
    })

    await expectEmergencyInterruption(page, testInfo, ['静息心率', '查看监测趋势'], false)
    expect(failures).toEqual([])
  })
}

test('首页实际展示的最新监测 emergency 同样自动中断', async ({ page }, testInfo) => {
  const failures = collectRuntimeFailures(page)
  const response = structuredClone(dashboardFixture)
  response.data.latest_metrics[0]!.risk_level = 'emergency'
  await openWithFixture({
    page,
    routePath: '/',
    apiPath: `/api/v1/families/${familyId}/dashboard`,
    response,
  })

  await expectEmergencyInterruption(
    page,
    testInfo,
    ['今日用药', '四个核心照护场景', '查看报告管理'],
    false,
  )
  expect(failures).toEqual([])
})

test('周报 emergency 自动中断且不展示普通周报', async ({ page }, testInfo) => {
  const failures = collectRuntimeFailures(page)
  const response = structuredClone(weeklyFixture)
  response.data.risk_level = 'emergency'
  response.data.need_human_review = true
  await openWithFixture({
    page,
    routePath: '/weekly',
    apiPath: '/api/v1/reports/weekly',
    response,
  })

  await expectEmergencyInterruption(
    page,
    testInfo,
    ['张家合成周报', '查看就诊资料包'],
    true,
  )
  expect(failures).toEqual([])
})

test('Agent emergency 原路径继续自动中断并保留人工复核', async ({ page }, testInfo) => {
  const failures = collectRuntimeFailures(page)
  await openWithFixture({
    page,
    routePath: '/agent/result',
    apiPath: `/api/v1/agent/tasks/${taskId}`,
    response: agentEmergencyFixture,
  })

  await expectEmergencyInterruption(
    page,
    testInfo,
    ['该示例未关联知识库资料'],
    true,
    '紧急任务结果',
  )
  expect(failures).toEqual([])
})

test('非紧急首页保留普通内容和人工复核，不弹紧急层', async ({ page }) => {
  const failures = collectRuntimeFailures(page)
  const response = structuredClone(dashboardFixture)
  response.data.need_human_review = true
  await openWithFixture({
    page,
    routePath: '/',
    apiPath: `/api/v1/families/${familyId}/dashboard`,
    response,
  })

  await expect(page.getByRole('heading', { name: '今日用药' })).toBeVisible()
  await expect(page.getByText('一般信息', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('该结果需要医生或药师确认')).toBeVisible()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  expect(failures).toEqual([])
})

function createEmergencyMetricPair() {
  const first = structuredClone(metricsFixture)
  first.data.items[0]!.risk_level = 'emergency'
  const nextMetric = {
    ...first.data.items[0]!,
    metric_id: '00000000-0000-4000-8000-000000000091',
    measured_at: '2026-11-26T08:01:00+08:00',
    need_human_review: true,
  }
  const second = structuredClone(first)
  second.data.items = [nextMetric, ...first.data.items]
  second.data.total = second.data.items.length
  return { first, second, nextMetric }
}

async function closeEmergency(page: Page) {
  await page.getByRole('button', { name: '我已知晓' }).click()
  await expect(page.getByRole('alertdialog', { name: '紧急提示' })).not.toBeVisible()
  await expect(page.getByRole('region', { name: '紧急状态' })).toBeVisible()
}

for (const viewport of [
  { name: '桌面', width: 1440, height: 960 },
  { name: '375px 移动端', width: 375, height: 812 },
]) {
  test(`${viewport.name}同页新紧急记录重弹且同一记录重取不重弹`, async ({
    page,
  }, testInfo) => {
    const failures = collectRuntimeFailures(page)
    await page.setViewportSize(viewport)
    await page.clock.install({ time: new Date('2026-11-26T00:00:00Z') })
    const { first, second } = createEmergencyMetricPair()
    let requests = 0
    await openWithFixture({
      page,
      routePath: '/metrics',
      apiPath: '/api/v1/metrics',
      response: (requestIndex) => (requestIndex === 1 ? first : second),
      onApiRequest: (requestIndex) => {
        requests = requestIndex
      },
    })

    const dialog = page.getByRole('alertdialog', { name: '紧急提示' })
    await expect(dialog).toBeVisible()
    expect(requests).toBe(1)
    await closeEmergency(page)

    await triggerStaleRefetch(page)
    await expect.poll(() => requests).toBe(2)
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('heading', { name: emergencyText })).toBeVisible()
    await expect(page.getByRole('link', { name: '拨打 120' })).toHaveAttribute(
      'href',
      'tel:120',
    )
    await expect(page.getByText('该结果需要医生或药师确认')).toBeVisible()
    await expect(page.getByText('静息心率', { exact: true })).toHaveCount(0)
    await page.screenshot({
      path: testInfo.outputPath('new-emergency.png'),
      fullPage: false,
      animations: 'disabled',
    })
    await closeEmergency(page)

    await triggerStaleRefetch(page)
    await expect.poll(() => requests).toBe(3)
    await page.waitForTimeout(150)
    await expect(dialog).not.toBeVisible()
    await expect(page.getByRole('link', { name: '拨打 120' })).toHaveCount(0)
    await expect(page.getByRole('region', { name: '紧急状态' })).toBeVisible()
    await expect(page.getByText('该结果需要医生或药师确认')).toBeVisible()
    await expect(page.getByText('静息心率', { exact: true })).toHaveCount(0)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true)
    expect(failures).toEqual([])
  })
}

test('首页同页收到新的最新紧急监测时重新弹出', async ({ page }, testInfo) => {
  const failures = collectRuntimeFailures(page)
  await page.clock.install({ time: new Date('2026-11-26T00:00:00Z') })
  const { nextMetric } = createEmergencyMetricPair()
  const first = structuredClone(dashboardFixture)
  first.data.latest_metrics[0]!.risk_level = 'emergency'
  const second = structuredClone(first)
  second.data.latest_metrics = [nextMetric]
  let requests = 0
  await openWithFixture({
    page,
    routePath: '/',
    apiPath: `/api/v1/families/${familyId}/dashboard`,
    response: (requestIndex) => (requestIndex === 1 ? first : second),
    onApiRequest: (requestIndex) => {
      requests = requestIndex
    },
  })

  const dialog = page.getByRole('alertdialog', { name: '紧急提示' })
  await expect(dialog).toBeVisible()
  await closeEmergency(page)
  await triggerStaleRefetch(page)
  await expect.poll(() => requests).toBe(2)
  await expect(dialog).toBeVisible()
  await expect(page.getByRole('link', { name: '拨打 120' })).toHaveAttribute(
    'href',
    'tel:120',
  )
  await expect(page.getByText('该结果需要医生或药师确认')).toBeVisible()
  await expect(page.getByText('今日用药', { exact: true })).toHaveCount(0)
  await page.screenshot({
    path: testInfo.outputPath('new-emergency.png'),
    fullPage: false,
    animations: 'disabled',
  })
  await closeEmergency(page)

  await triggerStaleRefetch(page)
  await expect.poll(() => requests).toBe(3)
  await page.waitForTimeout(150)
  await expect(dialog).not.toBeVisible()
  await expect(page.getByText('今日用药', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('region', { name: '紧急状态' })).toBeVisible()
  expect(failures).toEqual([])
})

for (const scenario of [
  {
    name: '首页',
    path: '/',
    apiPath: `/api/v1/families/${familyId}/dashboard`,
    action: '查看当前成员档案',
  },
  { name: '监测', path: '/metrics', apiPath: '/api/v1/metrics', action: '查看监测趋势' },
]) {
  test(`${scenario.name}紧急记录重新核对期间继续阻断普通入口`, async ({
    page,
  }, testInfo) => {
    await page.clock.install({ time: new Date('2026-11-26T00:00:00Z') })
    const dashboard = structuredClone(dashboardFixture)
    dashboard.data.risk_level = 'emergency'
    const metrics = createEmergencyMetricPair().first
    const payload = scenario.path === '/' ? dashboard : metrics
    let releaseResponse: () => void = () => {}
    const pending = new Promise<void>((resolve) => {
      releaseResponse = resolve
    })
    let requests = 0
    await openWithFixture({
      page,
      routePath: scenario.path,
      apiPath: scenario.apiPath,
      response: async (index: number) => {
        requests = index
        if (index > 1) await pending
        return payload
      },
    })

    await closeEmergency(page)
    const ordinaryAction = page.getByRole('link', { name: scenario.action, exact: true })
    await expect(ordinaryAction).toHaveCount(0)
    try {
      await triggerStaleRefetch(page)
      await expect.poll(() => requests).toBe(2)
      await page.screenshot({ path: testInfo.outputPath('pending-refetch.png') })
      await expect(ordinaryAction).toHaveCount(0)
    } finally {
      releaseResponse()
    }
  })
}

async function expectPermissionDeniedWithoutStaleData(page: Page, ordinaryText: string) {
  await expect(page.getByRole('heading', { name: '暂无访问权限' })).toBeVisible()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(page.getByRole('link', { name: '拨打 120' })).toHaveCount(0)
  await expect(page.getByText(emergencyText, { exact: true })).toHaveCount(0)
  await expect(
    page.getByText('紧急流程已中断普通操作，请优先采取紧急行动。'),
  ).toHaveCount(0)
  await expect(page.getByText('该结果需要医生或药师确认')).toHaveCount(0)
  await expect(page.getByText(ordinaryText, { exact: true })).toHaveCount(0)
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true)
}

for (const scenario of [
  {
    name: '桌面首页',
    routePath: '/',
    apiPath: `/api/v1/families/${familyId}/dashboard`,
    ordinaryText: '今日用药',
    viewport: { width: 1440, height: 960 },
    createResponse: () => {
      const response = structuredClone(dashboardFixture)
      response.data.risk_level = 'emergency'
      response.data.need_human_review = true
      return response
    },
  },
  {
    name: '375px 移动端监测页',
    routePath: '/metrics',
    apiPath: '/api/v1/metrics',
    ordinaryText: '静息心率',
    viewport: { width: 375, height: 812 },
    createResponse: () => {
      const response = structuredClone(metricsFixture)
      response.data.items[0]!.risk_level = 'emergency'
      response.data.items[0]!.need_human_review = true
      return response
    },
  },
]) {
  test(`${scenario.name} 首次重取 403 即隐藏缓存风险且不重试`, async ({
    page,
  }, testInfo) => {
    const failures = collectRuntimeFailures(page)
    await page.setViewportSize(scenario.viewport)
    await page.clock.install({ time: new Date('2026-11-26T00:00:00Z') })
    const successResponse = scenario.createResponse()
    let requests = 0
    await openWithFixture({
      page,
      routePath: scenario.routePath,
      apiPath: scenario.apiPath,
      response: (requestIndex) =>
        requestIndex === 1 ? successResponse : permissionErrorFixture,
      responseStatus: (requestIndex) => (requestIndex === 1 ? 200 : 403),
      onApiRequest: (requestIndex) => {
        requests = requestIndex
      },
    })

    await expect(page.getByRole('alertdialog', { name: '紧急提示' })).toBeVisible()
    await closeEmergency(page)
    const denial = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === scenario.apiPath &&
        response.status() === 403,
    )
    await triggerStaleRefetch(page)
    await expect((await denial).json()).resolves.toMatchObject({ code: 20002 })
    await expectPermissionDeniedWithoutStaleData(page, scenario.ordinaryText)
    await page.clock.runFor(2_000)
    expect(requests).toBe(2)
    await expectPermissionDeniedWithoutStaleData(page, scenario.ordinaryText)
    await page.screenshot({
      path: testInfo.outputPath('permission-denied.png'),
      fullPage: false,
      animations: 'disabled',
    })
    expect(failures).toEqual(expectedPermissionConsoleFailures)
  })
}

const expectedPermissionConsoleFailures = [
  'console: Failed to load resource: the server responded with a status of 403 (Forbidden)',
]

test('监测页直接 403 对照显示无权限且无紧急内容', async ({ page }, testInfo) => {
  const failures = collectRuntimeFailures(page)
  await page.clock.install({ time: new Date('2026-11-26T00:00:00Z') })
  let requests = 0
  await openWithFixture({
    page,
    routePath: '/metrics',
    apiPath: '/api/v1/metrics',
    response: permissionErrorFixture,
    responseStatus: 403,
    onApiRequest: (requestIndex) => {
      requests = requestIndex
    },
  })

  await expectPermissionDeniedWithoutStaleData(page, '静息心率')
  await page.clock.runFor(2_000)
  expect(requests).toBe(1)
  await expectPermissionDeniedWithoutStaleData(page, '静息心率')
  await page.screenshot({
    path: testInfo.outputPath('permission-denied.png'),
    fullPage: false,
    animations: 'disabled',
  })
  expect(failures).toEqual(expectedPermissionConsoleFailures)
})

test('监测请求遇到 503 时仍可自动重试一次', async ({ page }) => {
  let requests = 0
  await openWithFixture({
    page,
    routePath: '/metrics',
    apiPath: '/api/v1/metrics',
    response: (requestIndex) =>
      requestIndex === 1 ? unavailableErrorFixture : metricsFixture,
    responseStatus: (requestIndex) => (requestIndex === 1 ? 503 : 200),
    onApiRequest: (requestIndex) => {
      requests = requestIndex
    },
  })

  await expect(page.getByText('静息心率', { exact: true })).toBeVisible()
  expect(requests).toBe(2)
})
