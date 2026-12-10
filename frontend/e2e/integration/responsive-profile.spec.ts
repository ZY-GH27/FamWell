import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { goTo, loginPage } from './support'

test('登录、首页、家庭、授权和档案在四档宽度无横向溢出，档案七栏目可读取', async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  const runtimeErrors: string[] = []
  const failedResponses: string[] = []
  const layoutChecks: { width: number; page: string; scroll_width: number; overflow: boolean }[] = []
  page.on('pageerror', (error) => runtimeErrors.push(error.message))
  page.on('response', (response) => {
    if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`)
  })

  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: '登录与家庭授权' })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('login-mobile-375.png'), fullPage: true })
  const loginWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(loginWidth).toBeLessThanOrEqual(375)
  await loginPage(page, 'zhangjianguo')

  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 })
    for (const [label, pageName] of [
      ['家庭首页', 'home'],
      ['家庭成员', 'family'],
      ['共享授权', 'authorization'],
      ['健康档案', 'profile'],
    ] as const) {
      await goTo(page, label)
      await expect(page.locator('#main-content .ant-skeleton-active')).toHaveCount(0)
      await expect(page.locator('#main-content .ant-spin-spinning')).toHaveCount(0)
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
      const overflow = scrollWidth > width
      layoutChecks.push({ width, page: pageName, scroll_width: scrollWidth, overflow })
      expect(overflow, `${width}px ${pageName} 横向溢出`).toBe(false)
      if (width === 375 || width === 1440) {
        await page.screenshot({ path: testInfo.outputPath(`${pageName}-${width}.png`), fullPage: true })
      }
    }
  }

  for (const [tab, endpoint] of [
    ['报告列表', '/api/v1/reports'],
    ['医嘱', '/api/v1/medications'],
    ['指标', '/api/v1/metrics'],
    ['历史任务', '/api/v1/follow-ups'],
  ] as const) {
    const responsePromise = page.waitForResponse(
      (response) => new URL(response.url()).pathname === endpoint && response.request().method() === 'GET',
    )
    await page.getByRole('tab', { name: tab, exact: true }).click()
    expect((await responsePromise).status()).toBe(200)
    await expect(page.locator('.archive-panel .ant-spin-spinning')).toHaveCount(0)
    await expect(page.locator('.archive-panel .state-panel[role="alert"]')).toHaveCount(0)
  }
  await page.getByRole('tab', { name: '报告列表', exact: true }).click()
  const seededReport = page.locator('.ant-list-item').filter({ hasText: '张家合成体检报告' })
  await seededReport.getByRole('button', { name: '查看详情', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '报告详情', exact: true })).toBeVisible()
  await expect(page.getByRole('dialog', { name: '报告详情', exact: true })).toContainText('报告字段')
  await expect(page.getByRole('dialog', { name: '报告详情', exact: true })).toContainText('置信度：未知')
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: '过敏史', exact: true }).click()
  await expect(page.getByText('合成过敏史示例', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: '慢病史', exact: true }).click()
  await expect(page.getByText('合成慢病史示例', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: '基础信息', exact: true }).click()
  await expect(page.getByRole('button', { name: /保存档案/ })).toBeVisible()

  await writeFile(
    testInfo.outputPath('responsive-profile-evidence.json'),
    JSON.stringify({ layouts: layoutChecks, runtime_errors: runtimeErrors, failed_responses: failedResponses }, null, 2),
    'utf8',
  )
  expect(failedResponses).toEqual([])
  expect(runtimeErrors).toEqual([])
})
