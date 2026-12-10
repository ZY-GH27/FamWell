import { writeFile } from 'node:fs/promises'
import { expect, test, type APIResponse } from '@playwright/test'

const requiredPaths = [
  '/api/v1/auth/login',
  '/api/v1/me',
  '/api/v1/families',
  '/api/v1/families/00000000-0000-4000-8000-000000000001/dashboard',
]

test('张明登录查看父亲家庭首页，访问私有档案时显示无权限', async ({ page }, testInfo) => {
  const runtimeErrors: string[] = []
  page.on('pageerror', (error) => runtimeErrors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') runtimeErrors.push(message.text())
  })

  await page.goto('/login')
  await expect(page.getByRole('heading', { name: '登录与家庭授权' })).toBeVisible()
  await page.getByRole('textbox', { name: '登录账号' }).fill('zhangming')
  await page.getByLabel('登录口令', { exact: true }).fill('FamWell-Local-Demo-02!')

  const responsePromises = requiredPaths.map((path) =>
    page.waitForResponse(
      (response) => new URL(response.url()).pathname === path && response.request().method() !== 'OPTIONS',
      { timeout: 30_000 },
    ),
  )
  await page.getByRole('button', { name: '登录', exact: true }).click()
  const responses = await Promise.all(responsePromises)
  const [loginResponse, meResponse, familiesResponse, dashboardResponse] = responses as [
    APIResponse,
    APIResponse,
    APIResponse,
    APIResponse,
  ]

  await expect(page).toHaveURL('/')
  await expect(page.getByText('真实接口', { exact: true })).toBeVisible()
  await expect(page.locator('.scope-select').nth(1)).toContainText('张建国')
  await expect(page.locator('.dashboard-card')).toHaveCount(5)
  await expect(page.getByRole('heading', { name: '今日用药', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '今日监测', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '待复查', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '风险提醒', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '最近报告', exact: true })).toBeVisible()

  const dashboardEnvelope = await dashboardResponse.json()
  const dashboard = dashboardEnvelope.data
  expect(dashboardEnvelope._mock).toBeUndefined()
  expect(dashboard.members.some((member: { name: string }) => member.name === '张建国')).toBe(true)
  if (dashboard.medication_plans[0]) {
    await expect(page.locator('.dashboard-card').nth(0)).toContainText(
      dashboard.medication_plans[0].medication_name,
    )
  }
  if (dashboard.latest_metrics[0]) {
    await expect(page.locator('.dashboard-card').nth(1)).toContainText(
      dashboard.latest_metrics[0].metric_name,
    )
  }
  if (dashboard.follow_ups[0]) {
    await expect(page.locator('.dashboard-card').nth(2)).toContainText(dashboard.follow_ups[0].title)
  }
  if (dashboard.risk_alerts[0]) {
    await expect(page.locator('.dashboard-card').nth(3)).toContainText(dashboard.risk_alerts[0].message)
  }
  if (dashboard.latest_reports[0]) {
    await expect(page.locator('.dashboard-card').nth(4)).toContainText(
      dashboard.latest_reports[0].title,
    )
  }

  for (const response of responses) {
    expect(response.status()).toBe(200)
    expect(response.headers()['x-request-id']).toBeTruthy()
  }
  const registrations = await page.evaluate(() => navigator.serviceWorker.getRegistrations())
  expect(registrations).toHaveLength(0)
  await page.screenshot({ path: testInfo.outputPath('family-home-real.png'), fullPage: true })

  const networkEvidence = responses.map((response) => ({
    method: response.request().method(),
    path: new URL(response.url()).pathname,
    status: response.status(),
    request_id: response.headers()['x-request-id'],
    mock: false,
  }))
  await writeFile(
    testInfo.outputPath('network-evidence.json'),
    JSON.stringify(networkEvidence, null, 2),
    'utf8',
  )

  // 会话仅存于内存，必须通过 SPA 导航保留登录态，不能整页刷新。
  await page.getByRole('link', { name: '健康档案', exact: true }).click()
  await expect(page).toHaveURL('/profile')
  await expect(page.locator('#profile-page-title')).toHaveText('成员健康档案')
  await expect(page.getByText(/该成员未向你开放此项数据/)).toBeVisible()
  await expect(page.getByText(/私有基础档案、过敏史和慢病史仅本人可查看/)).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('private-profile-no-permission.png'), fullPage: true })

  expect(runtimeErrors).toEqual([])
  expect(loginResponse.request().method()).toBe('POST')
  expect(meResponse.request().method()).toBe('GET')
  expect(familiesResponse.request().method()).toBe('GET')
})
