import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { goTo, loginPage } from './support'

test('明确注入的超时、部分可见与急症响应均正确呈现并可恢复', async ({ page }, testInfo) => {
  const runtimeErrors: string[] = []
  page.on('pageerror', (error) => runtimeErrors.push(error.message))
  const original = await loginPage(page, 'zhangming')
  const dashboardRoute = '**/api/v1/families/*/dashboard'
  let testTime = Date.now()
  const returnToDashboardAfterCacheExpires = async () => {
    await goTo(page, '家庭成员')
    // The app reuses fresh dashboard data for 30 seconds. Age only the browser clock.
    testTime += 60_000
    await page.clock.setFixedTime(testTime)
    const dashboardResponse = page.waitForResponse(dashboardRoute)
    await goTo(page, '家庭首页')
    return dashboardResponse
  }

  // 仅下列三个场景使用注入响应；登录、导航和其他接口仍连接真实后端。
  await page.route(dashboardRoute, async (route) => {
    await route.fulfill({
      status: 504,
      contentType: 'application/json',
      headers: { 'X-Request-ID': 'synthetic-timeout-fe02' },
      body: JSON.stringify({
        code: 70002,
        message: '合成超时异常，仅用于验证前端重试',
        details: {},
        request_id: 'synthetic-timeout-fe02',
      }),
    })
  })
  await returnToDashboardAfterCacheExpires()
  await expect(page.getByRole('heading', { name: '请求超时', exact: true })).toHaveCount(5)
  await expect(page.locator('.dashboard-card').first()).toContainText('synthetic-timeout-fe02')
  await expect(page.getByRole('button', { name: '重新加载', exact: true })).toHaveCount(5)
  await page.screenshot({ path: testInfo.outputPath('dashboard-timeout-injected.png'), fullPage: true })
  await page.unroute(dashboardRoute)
  await page.locator('.dashboard-card').first().getByRole('button', { name: '重新加载', exact: true }).click()
  await expect(page.locator('.dashboard-card').nth(4)).toContainText(original.latest_reports[0]?.title ?? '')

  await page.route(dashboardRoute, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'X-Request-ID': 'synthetic-partial-fe02' },
      body: JSON.stringify({
        code: 0,
        message: 'ok',
        data: { ...original, latest_reports: [], unavailable_sections: ['latest_reports'] },
        request_id: 'synthetic-partial-fe02',
      }),
    })
  })
  await returnToDashboardAfterCacheExpires()
  await expect(page.locator('.dashboard-card').nth(0)).toContainText(original.medication_plans[0]?.medication_name ?? '')
  await expect(page.locator('.dashboard-card').nth(4)).toContainText('该成员未向你开放此项数据')
  await expect(page.locator('.dashboard-card').nth(4)).not.toContainText(original.latest_reports[0]?.title ?? '')
  await page.screenshot({ path: testInfo.outputPath('dashboard-partial-injected.png'), fullPage: true })

  await page.unroute(dashboardRoute)
  await page.route(dashboardRoute, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'X-Request-ID': 'synthetic-emergency-fe02' },
      body: JSON.stringify({
        code: 0,
        message: 'ok',
        data: { ...original, risk_level: 'emergency' },
        request_id: 'synthetic-emergency-fe02',
      }),
    })
  })
  await returnToDashboardAfterCacheExpires()
  const emergency = page.getByRole('alertdialog', { name: '紧急提示', exact: true })
  await expect(emergency).toBeVisible()
  await expect(emergency).toContainText('紧急：请立即拨打 120 或前往急诊')
  await expect(emergency.getByRole('link', { name: '拨打 120', exact: true })).toHaveAttribute('href', 'tel:120')
  await expect(page.locator('.dashboard-card')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('dashboard-emergency-injected.png'), fullPage: true })
  await emergency.getByRole('button', { name: '我已知晓', exact: true }).click()
  await expect(page.getByRole('region', { name: '紧急状态', exact: true })).toBeVisible()
  await page.unroute(dashboardRoute)
  await returnToDashboardAfterCacheExpires()
  await expect(page.locator('.dashboard-card')).toHaveCount(5)
  await expect(page.locator('.dashboard-card').nth(4)).toContainText(original.latest_reports[0]?.title ?? '')

  await writeFile(
    testInfo.outputPath('injected-scenarios.json'),
    JSON.stringify({
      real_authentication: true,
      injected_scenarios: ['timeout', 'partial_visibility', 'emergency'],
      restored_real_dashboard: true,
      runtime_errors: runtimeErrors,
    }, null, 2),
    'utf8',
  )
  expect(runtimeErrors).toEqual([])
})
