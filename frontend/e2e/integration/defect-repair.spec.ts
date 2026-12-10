import { writeFile } from 'node:fs/promises'
import {
  expect,
  request as requestFactory,
  test,
  type Page,
} from '@playwright/test'
import {
  API,
  FAMILY_ID,
  SUBJECT_ID,
  apiLogin,
  goTo,
  loginPage,
  resetDemo,
} from './support'

const BASE_URL = process.env.FAMWELL_E2E_WEB_ORIGIN ?? 'http://127.0.0.1:7100'

type SharedPage = {
  link: '用药管理' | '健康监测' | '复查随访'
  path: '/medications' | '/metrics' | '/follow-ups'
  endpoint: '/medications' | '/metrics' | '/chronic-plans'
  field: 'name' | 'metric_name' | 'condition_name'
}

const sharedPages: SharedPage[] = [
  { link: '用药管理', path: '/medications', endpoint: '/medications', field: 'name' },
  { link: '健康监测', path: '/metrics', endpoint: '/metrics', field: 'metric_name' },
  { link: '复查随访', path: '/follow-ups', endpoint: '/chronic-plans', field: 'condition_name' },
]

function isGet(responseUrl: string, method: string, pathname: string) {
  return method === 'GET' && new URL(responseUrl).pathname === pathname
}

async function sidebarResponse(page: Page, name: string, pathname: string) {
  const responsePromise = page.waitForResponse((response) =>
    isGet(response.url(), response.request().method(), pathname),
  )
  await page.locator('.sidebar').getByRole('link', { name, exact: true }).click()
  return responsePromise
}

async function revokeSharing(owner: Page) {
  await loginPage(owner, 'zhangjianguo')
  await goTo(owner, '共享授权')
  const row = owner.locator('.grant-row').filter({ hasText: '张明' })
  await expect(row).toContainText('生效中')
  await row.getByRole('button', { name: '撤销授权', exact: true }).click()
  await expect(owner.getByRole('dialog', { name: '确认撤销共享授权？' })).toBeVisible()
  const responsePromise = owner.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' &&
      new URL(response.url()).pathname === `/api/v1/members/${SUBJECT_ID}/grants`,
  )
  await owner.getByRole('button', { name: '确认撤销', exact: true }).click()
  const response = await responsePromise
  expect(response.status()).toBe(200)
  await expect(row).toContainText('已撤销')
  return {
    status: response.status(),
    request_id: response.headers()['x-request-id'],
  }
}

async function closePages(pages: (Page | undefined)[]) {
  for (const page of pages) {
    if (page) await page.context().close()
  }
}

test('D-02-02 撤销后立即复核共享权限，不再请求或展示旧报告数据', async ({
  browser,
  request,
}, testInfo) => {
  test.setTimeout(120_000)
  const cleanup = await requestFactory.newContext()
  let caregiver: Page | undefined
  let owner: Page | undefined
  const evidence: Record<string, unknown> = {}
  await resetDemo(cleanup)

  try {
    caregiver = await browser.newPage({ baseURL: BASE_URL, viewport: { width: 1440, height: 1000 } })
    owner = await browser.newPage({ baseURL: BASE_URL, viewport: { width: 1440, height: 1000 } })
    const loginResponsePromise = caregiver.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/v1/auth/login',
    )
    const dashboard = await loginPage(caregiver, 'zhangming')
    const loginResponse = await loginResponsePromise
    const originalToken = (await loginResponse.json()).data.access_token as string
    const report = dashboard.latest_reports[0]!
    const initialRecords: Record<string, unknown> = {}

    const firstReportResponse = await sidebarResponse(caregiver, '体检报告', '/api/v1/reports')
    expect(firstReportResponse.status()).toBe(200)
    await expect(caregiver).toHaveURL('/reports')
    await expect(caregiver.getByText(report.title, { exact: true })).toBeVisible()
    initialRecords.reports = {
      status: firstReportResponse.status(),
      request_id: firstReportResponse.headers()['x-request-id'],
      title: report.title,
    }

    for (const item of sharedPages) {
      const response = await sidebarResponse(caregiver, item.link, `/api/v1${item.endpoint}`)
      expect(response.status()).toBe(200)
      const envelope = await response.json()
      const firstItem = envelope.data.items[0] as Record<string, string> | undefined
      initialRecords[item.endpoint] = {
        status: response.status(),
        request_id: response.headers()['x-request-id'],
        count: envelope.data.total,
        title: firstItem?.[item.field] ?? null,
      }
    }

    await goTo(caregiver, '健康档案')
    const archiveReportsPromise = caregiver.waitForResponse((response) =>
      isGet(response.url(), response.request().method(), '/api/v1/reports'),
    )
    await caregiver.getByRole('tab', { name: '报告列表', exact: true }).click()
    expect((await archiveReportsPromise).status()).toBe(200)
    const detailResponsePromise = caregiver.waitForResponse((response) =>
      isGet(response.url(), response.request().method(), `/api/v1/reports/${report.report_id}`),
    )
    await caregiver.getByRole('button', { name: '查看详情', exact: true }).first().click()
    const detailResponse = await detailResponsePromise
    expect(detailResponse.status()).toBe(200)
    const detailDrawer = caregiver.getByRole('dialog', { name: '报告详情', exact: true })
    await expect(detailDrawer).toContainText(report.title)
    await expect(detailDrawer).toContainText('报告字段')
    await caregiver.keyboard.press('Escape')
    await expect(detailDrawer).toBeHidden()
    initialRecords.report_detail = {
      status: detailResponse.status(),
      request_id: detailResponse.headers()['x-request-id'],
    }

    await goTo(caregiver, '家庭成员')
    evidence.revoke = await revokeSharing(owner)

    const forbidden = await request.get(`${API}/reports`, {
      params: { member_id: SUBJECT_ID, page: 1, page_size: 20 },
      headers: { Authorization: `Bearer ${originalToken}` },
    })
    expect(forbidden.status()).toBe(403)
    expect((await forbidden.json()).code).toBe(20002)
    evidence.original_token_report = {
      status: forbidden.status(),
      code: 20002,
      request_id: forbidden.headers()['x-request-id'],
    }

    // 新报告页先复核 access；撤销成立后不得再发送已缓存权限下的报告列表请求。
    let reportRequestCount = 0
    const countReportRequest = (request: { url(): string; method(): string }) => {
      if (isGet(request.url(), request.method(), '/api/v1/reports')) reportRequestCount += 1
    }
    caregiver.on('request', countReportRequest)
    const reportPageAccessPromise = caregiver.waitForResponse((response) =>
      isGet(response.url(), response.request().method(), `/api/v1/members/${SUBJECT_ID}/access`),
    )
    await caregiver.locator('.sidebar').getByRole('link', { name: '体检报告', exact: true }).click()
    await expect(caregiver).toHaveURL('/reports')
    await expect(caregiver.getByText(report.title, { exact: true })).toHaveCount(0)
    await expect(caregiver.getByRole('alertdialog')).toHaveCount(0)
    const reportPageAccess = await reportPageAccessPromise
    expect(reportPageAccess.status()).toBe(200)
    expect((await reportPageAccess.json()).data.reports).toBe('revoked')
    await expect(caregiver.getByRole('heading', { name: '暂无访问权限' })).toBeVisible()
    await expect(caregiver.getByText(/共享已被撤销/)).toBeVisible()
    await expect(caregiver.getByText(report.title, { exact: true })).toHaveCount(0)
    caregiver.off('request', countReportRequest)
    expect(reportRequestCount).toBe(0)
    await caregiver.screenshot({ path: testInfo.outputPath('D-02-02-revoked-report.png'), fullPage: true })
    evidence.second_report_read = {
      access_status: reportPageAccess.status(),
      access_scope: 'revoked',
      access_request_id: reportPageAccess.headers()['x-request-id'],
      report_request_count: reportRequestCount,
      stale_title_visible_after_revoke: false,
    }

    const accessPromise = caregiver.waitForResponse((response) =>
      isGet(response.url(), response.request().method(), `/api/v1/members/${SUBJECT_ID}/access`),
    )
    await goTo(caregiver, '健康档案')
    const accessResponse = await accessPromise
    expect(accessResponse.status()).toBe(200)
    expect((await accessResponse.json()).data.reports).toBe('revoked')
    await caregiver.getByRole('tab', { name: '报告列表', exact: true }).click()
    await expect(caregiver.getByText(/共享已被撤销/)).toBeVisible()
    await expect(caregiver.getByText(report.title, { exact: true })).toHaveCount(0)
    await expect(caregiver.getByRole('dialog', { name: '报告详情', exact: true })).toHaveCount(0)

    const revokedRecords: Record<string, unknown> = {}
    for (const item of sharedPages) {
      // A guarded page can stop before sending a resource request. Verify the API
      // independently with the same session, then verify that navigation hides old data.
      const response = await request.get(`${API}${item.endpoint}`, {
        params: { member_id: SUBJECT_ID },
        headers: { Authorization: `Bearer ${originalToken}` },
      })
      expect(response.status()).toBe(403)
      expect((await response.json()).code).toBe(20002)
      await caregiver.locator('.sidebar').getByRole('link', { name: item.link, exact: true }).click()
      await expect(caregiver).toHaveURL(item.path)
      await expect(caregiver.getByRole('heading', { name: '暂无访问权限' })).toBeVisible()
      const oldTitle = (initialRecords[item.endpoint] as { title: string | null }).title
      if (oldTitle) await expect(caregiver.getByText(oldTitle, { exact: true })).toHaveCount(0)
      revokedRecords[item.endpoint] = {
        status: response.status(),
        code: 20002,
        request_id: response.headers()['x-request-id'],
        stale_title_visible: false,
      }
    }
    evidence.revoked_shared_pages = revokedRecords

    const dashboardResponse = await sidebarResponse(
      caregiver,
      '家庭首页',
      `/api/v1/families/${FAMILY_ID}/dashboard`,
    )
    expect(dashboardResponse.status()).toBe(200)
    const revokedDashboard = (await dashboardResponse.json()).data
    expect(revokedDashboard.latest_reports).toEqual([])
    expect(revokedDashboard.latest_metrics).toEqual([])
    expect(revokedDashboard.follow_ups).toEqual([])
    expect(revokedDashboard.medication_plans).toEqual([])
    await expect(caregiver.locator('.dashboard-card')).toHaveCount(5)
    await expect(caregiver.getByText(report.title, { exact: true })).toHaveCount(0)
    evidence.dashboard_after_revoke = {
      status: dashboardResponse.status(),
      request_id: dashboardResponse.headers()['x-request-id'],
      unavailable_sections: revokedDashboard.unavailable_sections,
    }
  } finally {
    await closePages([caregiver, owner])
    await resetDemo(cleanup)
    evidence.reset_after = true
    await writeFile(
      testInfo.outputPath('D-02-02-evidence.json'),
      JSON.stringify(evidence, null, 2),
      'utf8',
    )
    await cleanup.dispose()
  }
})

for (const scenario of [
  { path: '/follow-ups', label: '复查随访', record: '阶段 7 撤权验证合成慢病计划', endpoint: '/chronic-plans' },
  { path: '/metrics', label: '健康监测', record: '静息心率', endpoint: '/metrics' },
]) {
  test(`阶段 7 ${scenario.label}撤权后隐藏缓存记录`, async ({ page, request }, testInfo) => {
    test.setTimeout(120_000)
    await resetDemo(request)
    const ownerHeaders = { Authorization: `Bearer ${await apiLogin(request, 'zhangjianguo')}` }
    if (scenario.endpoint === '/chronic-plans') {
      const startDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date())
      const created = await request.post(`${API}/chronic-plans`, {
        headers: ownerHeaders,
        data: {
          family_id: FAMILY_ID, member_id: SUBJECT_ID, condition_name: scenario.record, start_date: startDate,
          doctor_goal: [{ metric_type: 'weight', target_value: 68, unit: 'kg', source: 'doctor_instruction' }],
        },
      })
      expect(created.status()).toBe(201)
    }
    try {
      const caregiverHeaders = { Authorization: `Bearer ${await apiLogin(request, 'zhangming')}` }
      await loginPage(page, 'zhangming')
      const nav = page.locator('.sidebar').getByRole('link', { name: scenario.label, exact: true })
      const record = page.locator('#main-content').getByText(scenario.record, { exact: true }).first()
      await nav.click()
      await expect(record).toBeVisible()
      await goTo(page, '家庭成员')
      await expect(page).toHaveURL('/family')
      const grantsUrl = `${API}/members/${SUBJECT_ID}/grants`
      const grants = await request.get(grantsUrl, { headers: ownerHeaders })
      expect(grants.status()).toBe(200)
      const active = (await grants.json()).data.items.filter((grant: { revoked_at?: string }) => !grant.revoked_at)
      expect(active).toHaveLength(1)
      const revoked = await request.delete(grantsUrl, { headers: ownerHeaders, params: { grant_id: active[0].grant_id } })
      expect(revoked.status()).toBe(200)
      const forbidden = await request.get(`${API}${scenario.endpoint}`, {
        headers: caregiverHeaders, params: { member_id: SUBJECT_ID },
      })
      expect(forbidden.status()).toBe(403)
      expect((await forbidden.json()).code).toBe(20002)

      // Hold only the real server responses. Keep the previous browser session and query cache.
      let release!: () => void
      const gate = new Promise<void>((resolve) => { release = resolve })
      const respondsTo = (url: URL) => [
        `/api/v1/members/${SUBJECT_ID}/access`, `/api/v1${scenario.endpoint}`,
      ].includes(url.pathname)
      await page.route(respondsTo, async (route) => {
        if (route.request().method() !== 'GET') return route.continue()
        const response = await route.fetch()
        await gate
        await route.fulfill({ response })
      })
      const denied = page.getByRole('heading', { name: '暂无访问权限' })
      let cachedRecordVisible = false
      try {
        await nav.click()
        await expect(page).toHaveURL(scenario.path)
        await page.locator('#main-content h2').first().waitFor()
        cachedRecordVisible = await record.isVisible()
      } finally {
        release()
        await page.unrouteAll({ behavior: 'wait' })
      }
      await writeFile(testInfo.outputPath('revoked-cache.json'), JSON.stringify({
        page: scenario.path, revoke_status: revoked.status(), backend_read_status: forbidden.status(),
        backend_read_code: 20002, cached_record_visible_before_revalidation: cachedRecordVisible,
      }, null, 2), 'utf8')
      expect.soft(cachedRecordVisible, '权限复核期间须隐藏缓存的健康记录').toBe(false)
      await expect(denied).toBeVisible()
    } finally {
      await resetDemo(request)
    }
  })
}

test('D-02-03 首次 401、刷新 200、重放 403 时保留会话并显示无权限', async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000)
  const cleanup = await requestFactory.newContext()
  let caregiver: Page | undefined
  let owner: Page | undefined
  const evidence: Record<string, unknown> = {}
  await resetDemo(cleanup)

  try {
    caregiver = await browser.newPage({ baseURL: BASE_URL, viewport: { width: 1440, height: 1000 } })
    owner = await browser.newPage({ baseURL: BASE_URL, viewport: { width: 1440, height: 1000 } })
    const dashboard = await loginPage(caregiver, 'zhangming')
    const reportTitle = dashboard.latest_reports[0]!.title
    await goTo(caregiver, '健康档案')
    await expect(caregiver.locator('#profile-page-title')).toBeVisible()
    evidence.revoke = await revokeSharing(owner)

    const responseChain: {
      kind: 'reports' | 'refresh'
      status: number
      request_id?: string
      authorization?: string
    }[] = []
    caregiver.on('response', (response) => {
      const pathname = new URL(response.url()).pathname
      if (isGet(response.url(), response.request().method(), '/api/v1/reports')) {
        responseChain.push({
          kind: 'reports',
          status: response.status(),
          request_id: response.headers()['x-request-id'],
          authorization: response.request().headers().authorization,
        })
      }
      if (
        response.request().method() === 'POST' &&
        pathname === '/api/v1/auth/refresh'
      ) {
        responseChain.push({
          kind: 'refresh',
          status: response.status(),
          request_id: response.headers()['x-request-id'],
        })
      }
    })
    let replaced = false
    await caregiver.route(/\/api\/v1\/reports(?:\?.*)?$/, async (route) => {
      if (!replaced) {
        replaced = true
        await route.continue({
          headers: {
            ...route.request().headers(),
            authorization: 'Bearer synthetic-invalid-access-fe02',
          },
        })
        return
      }
      await route.continue()
    })

    await caregiver.getByRole('tab', { name: '报告列表', exact: true }).click()
    await expect.poll(() => responseChain.map((item) => `${item.kind}:${item.status}`)).toEqual([
      'reports:401',
      'refresh:200',
      'reports:403',
    ])
    expect(responseChain[0]!.authorization).toBe('Bearer synthetic-invalid-access-fe02')
    expect(responseChain[2]!.authorization).toMatch(/^Bearer /)
    expect(responseChain[2]!.authorization).not.toBe('Bearer synthetic-invalid-access-fe02')
    await expect(caregiver).toHaveURL('/profile')
    await expect(caregiver.getByText(/共享已被撤销|该成员未向你开放此项数据/)).toBeVisible()
    await expect(caregiver.getByText(reportTitle, { exact: true })).toHaveCount(0)
    await expect(caregiver.getByRole('heading', { name: '登录与家庭授权' })).toHaveCount(0)
    await caregiver.screenshot({ path: testInfo.outputPath('D-02-03-refresh-replay-403.png'), fullPage: true })

    const dashboardResponse = await sidebarResponse(
      caregiver,
      '家庭首页',
      `/api/v1/families/${FAMILY_ID}/dashboard`,
    )
    expect(dashboardResponse.status()).toBe(200)
    await expect(caregiver).toHaveURL('/')
    evidence.response_chain = responseChain.map((item) => ({
      kind: item.kind,
      status: item.status,
      request_id: item.request_id,
    }))
    evidence.replay_used_refreshed_token = true
    evidence.session_preserved = true
    evidence.dashboard_with_refreshed_session = {
      status: dashboardResponse.status(),
      request_id: dashboardResponse.headers()['x-request-id'],
    }
  } finally {
    await closePages([caregiver, owner])
    await resetDemo(cleanup)
    evidence.reset_after = true
    await writeFile(
      testInfo.outputPath('D-02-03-evidence.json'),
      JSON.stringify(evidence, null, 2),
      'utf8',
    )
    await cleanup.dispose()
  }
})
