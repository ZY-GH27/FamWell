import { writeFile } from 'node:fs/promises'
import { expect, request as requestFactory, test, type APIRequestContext, type Page } from '@playwright/test'
import { API, FAMILY_ID, SUBJECT_ID, apiLogin } from './support'

const BASE_URL = process.env.FAMWELL_E2E_WEB_ORIGIN ?? 'http://127.0.0.1:7100'
const PASSWORD = 'FamWell-Local-Demo-02!'
const CAREGIVER_USER_ID = '00000000-0000-4000-8000-000000000003'

async function envelope(response: { json: () => Promise<unknown> }) {
  return (await response.json()) as {
    code: number
    message: string
    data: Record<string, unknown>
    request_id: string
  }
}

async function resetDemo(request: APIRequestContext) {
  const token = await apiLogin(request, 'demo_admin')
  const response = await request.post(`${API}/demo/reset`, {
    data: { reset: true },
    headers: { Authorization: `Bearer ${token}` },
  })
  expect(response.status()).toBe(200)
  expect((await envelope(response)).data.reset).toBe(true)
  return response.headers()['x-request-id']
}

async function loginPage(page: Page, username: string) {
  await page.goto('/login')
  await page.getByLabel('登录账号', { exact: true }).fill(username)
  await page.getByLabel('登录口令', { exact: true }).fill(PASSWORD)
  const dashboardResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `${new URL(API).pathname}/families/${FAMILY_ID}/dashboard` &&
      response.request().method() === 'GET',
  )
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL('/')
  const response = await dashboardResponse
  expect(response.status()).toBe(200)
  return (await envelope(response)).data
}

async function openProfileWithAccess(page: Page) {
  const accessResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/v1/members/${SUBJECT_ID}/access` &&
      response.request().method() === 'GET',
  )
  await page.getByRole('link', { name: '健康档案', exact: true }).click()
  await expect(page.locator('#profile-page-title')).toBeVisible()
  const response = await accessResponse
  expect(response.status()).toBe(200)
  return (await envelope(response)).data
}

test('本人撤销与到期后原会话失效，重置后旧 token 回登录并恢复演示数据', async ({
  browser,
  request,
}, testInfo) => {
  test.setTimeout(120_000)
  const cleanup = await requestFactory.newContext()
  let caregiver: Page | undefined
  let owner: Page | undefined
  const evidence: Record<string, unknown> = { reset_before_request_id: null }
  evidence.reset_before_request_id = await resetDemo(cleanup)

  try {
    caregiver = await browser.newPage({ baseURL: BASE_URL, viewport: { width: 1440, height: 1000 } })
    owner = await browser.newPage({ baseURL: BASE_URL, viewport: { width: 1440, height: 1000 } })
    const runtimeErrors: string[] = []
    for (const page of [caregiver, owner]) {
      page.on('pageerror', (error) => runtimeErrors.push(error.message))
    }

    const caregiverLogin = caregiver.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/v1/auth/login' &&
        response.request().method() === 'POST',
    )
    const initialDashboard = await loginPage(caregiver, 'zhangming')
    const caregiverToken = (await (await caregiverLogin).json()).data.access_token as string
    const reports = initialDashboard.latest_reports as { title: string }[]
    expect(reports.length).toBeGreaterThan(0)
    const reportTitle = reports[0].title
    await openProfileWithAccess(caregiver)
    const initialReportsResponse = caregiver.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/v1/reports' &&
        response.request().method() === 'GET',
    )
    await caregiver.getByRole('tab', { name: '报告列表', exact: true }).click()
    expect((await initialReportsResponse).status()).toBe(200)
    await expect(caregiver.getByText(reportTitle, { exact: true })).toBeVisible()

    await loginPage(owner, 'zhangjianguo')
    await owner.getByRole('link', { name: '共享授权', exact: true }).click()
    await expect(owner.locator('.grant-row')).toContainText('张明')
    await owner.getByRole('button', { name: '撤销授权', exact: true }).click()
    await expect(owner.getByRole('dialog', { name: '确认撤销共享授权？' })).toBeVisible()
    const revokeResponse = owner.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/v1/members/${SUBJECT_ID}/grants` &&
        response.request().method() === 'DELETE',
    )
    await owner.getByRole('button', { name: '确认撤销', exact: true }).click()
    const revoked = await revokeResponse
    expect(revoked.status()).toBe(200)
    evidence.revoke = {
      status: revoked.status(),
      request_id: revoked.headers()['x-request-id'],
    }
    await expect(owner.locator('.grant-row')).toContainText('已撤销')

    // 使用页面本次登录得到的原 access token，直接复核撤销后的报告接口拒绝访问。
    const forbiddenReport = await request.get(`${API}/reports`, {
      params: { member_id: SUBJECT_ID, page: 1, page_size: 20 },
      headers: { Authorization: `Bearer ${caregiverToken}` },
    })
    expect(forbiddenReport.status()).toBe(403)
    const forbiddenEnvelope = await envelope(forbiddenReport)
    expect(forbiddenEnvelope.code).toBe(20002)
    evidence.revoked_report_request = {
      status: forbiddenReport.status(),
      code: forbiddenEnvelope.code,
      request_id: forbiddenReport.headers()['x-request-id'],
    }

    // 离开原档案页再进入，模拟被授权人的真实再次访问。
    await caregiver.getByRole('link', { name: '家庭首页', exact: true }).click()
    await expect(caregiver.locator('.dashboard-card')).toHaveCount(5)
    const revokedAccess = await openProfileWithAccess(caregiver)
    expect(revokedAccess.reports).toBe('revoked')
    await caregiver.getByRole('tab', { name: '报告列表', exact: true }).click()
    await expect(caregiver.getByText(/共享已被撤销/)).toBeVisible()
    await expect(caregiver.getByText(reportTitle, { exact: true })).toHaveCount(0)
    await caregiver.screenshot({ path: testInfo.outputPath('report-sharing-revoked.png'), fullPage: true })

    const revokedDashboardResponse = caregiver.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/v1/families/${FAMILY_ID}/dashboard` &&
        response.request().method() === 'GET',
    )
    await caregiver.getByRole('link', { name: '家庭首页', exact: true }).click()
    const revokedDashboard = (await envelope(await revokedDashboardResponse)).data
    expect(revokedDashboard.latest_reports).toEqual([])
    expect(revokedDashboard.unavailable_sections).toContain('latest_reports')
    await expect(caregiver.locator('.dashboard-card').nth(4)).not.toContainText(reportTitle)
    await expect(caregiver.locator('.dashboard-card').nth(4)).toContainText('该成员未向你开放此项数据')
    evidence.dashboard_after_revoke = {
      latest_reports: revokedDashboard.latest_reports,
      unavailable_sections: revokedDashboard.unavailable_sections,
    }

    const ownerToken = await apiLogin(request, 'zhangjianguo')
    const expiresAt = new Date(Date.now() + 8_000).toISOString()
    const expiringGrant = await request.post(`${API}/members/${SUBJECT_ID}/grants`, {
      data: {
        grantee_user_id: CAREGIVER_USER_ID,
        scopes: ['reports'],
        expires_at: expiresAt,
      },
      headers: { Authorization: `Bearer ${ownerToken}` },
    })
    expect(expiringGrant.status()).toBe(201)
    evidence.expiring_grant = {
      status: expiringGrant.status(),
      request_id: expiringGrant.headers()['x-request-id'],
      expires_at: expiresAt,
    }

    const activeAccess = await openProfileWithAccess(caregiver)
    expect(activeAccess.reports).toBe('active')
    await expect(caregiver.getByText(/正在核对成员授权/)).toHaveCount(0)
    const temporaryReportsResponse = caregiver.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/v1/reports' &&
        response.request().method() === 'GET',
    )
    await caregiver.getByRole('tab', { name: '报告列表', exact: true }).click()
    expect((await temporaryReportsResponse).status()).toBe(200)
    await caregiver.getByRole('link', { name: '家庭首页', exact: true }).click()
    await expect(caregiver.locator('.dashboard-card')).toHaveCount(5)

    const remaining = new Date(expiresAt).getTime() - Date.now()
    if (remaining > 0) await caregiver.waitForTimeout(remaining + 500)
    const expiredAccess = await openProfileWithAccess(caregiver)
    expect(expiredAccess.reports).toBe('expired')
    await caregiver.getByRole('tab', { name: '报告列表', exact: true }).click()
    await expect(caregiver.getByText(/共享已到期/)).toBeVisible()
    await expect(caregiver.getByText(reportTitle, { exact: true })).toHaveCount(0)
    await caregiver.screenshot({ path: testInfo.outputPath('report-sharing-expired.png'), fullPage: true })
    evidence.expired_access = expiredAccess
    expect(runtimeErrors).toEqual([])
  } finally {
    evidence.reset_after_request_id = await resetDemo(cleanup)
    await cleanup.dispose()
  }

  // 重置会提升账号 token 版本；原页面必须刷新失败、清空会话并返回登录。
  const refreshResponse = caregiver.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/v1/auth/refresh' &&
      response.request().method() === 'POST',
  )
  await caregiver.getByRole('link', { name: '家庭首页', exact: true }).click()
  const expiredRefresh = await refreshResponse
  expect(expiredRefresh.status()).toBe(401)
  await expect(caregiver).toHaveURL('/login')
  await expect(caregiver.getByRole('heading', { name: '登录与家庭授权' })).toBeVisible()
  evidence.expired_refresh = {
    status: expiredRefresh.status(),
    request_id: expiredRefresh.headers()['x-request-id'],
  }

  const restoredDashboard = await loginPage(caregiver, 'zhangming')
  expect((restoredDashboard.latest_reports as unknown[]).length).toBeGreaterThan(0)
  await expect(caregiver.locator('.dashboard-card').nth(4)).toContainText('张家合成体检报告')
  evidence.restored = { report_count: (restoredDashboard.latest_reports as unknown[]).length }
  await writeFile(testInfo.outputPath('lifecycle-evidence.json'), JSON.stringify(evidence, null, 2), 'utf8')

  await caregiver.context().close()
  await owner.context().close()
})
