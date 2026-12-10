import { expect, test } from '@playwright/test'
import { collectRuntimeFailures } from './helpers'
import { routeCases } from './routes'

for (const route of routeCases) {
  test(`Mock 路由与控制台：${route.path}`, async ({ page }, testInfo) => {
    const failures = collectRuntimeFailures(page)
    await page.goto(route.path)
    await expect(
      page
        .locator('#main-content')
        .getByRole('heading', { name: route.heading, exact: true }),
    ).toBeVisible()
    await expect(
      page.getByText('本系统为健康管理辅助工具，不能替代医生诊断和治疗。'),
    ).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(failures).toEqual([])

    if (
      [
        'home',
        'reports-confirm',
        'metrics-trends',
        'agent-result',
        'login',
      ].includes(route.slug)
    ) {
      await page.screenshot({
        path: testInfo.outputPath(`${route.slug}-1440.png`),
        fullPage: true,
        animations: 'disabled',
      })
    }
  })
}

test('375、768、1024、1440 宽度均无页面横向溢出', async ({ page }, testInfo) => {
  const failures = collectRuntimeFailures(page)
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const path of [
      '/',
      '/reports/confirm',
      '/metrics/trends',
      '/agent/result',
      '/medications',
      '/login',
    ]) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        `${path} 在 ${width}px 下存在横向溢出`,
      ).toBe(true)
    }
    await page.goto('/')
    await expect(
      page.getByRole('heading', { name: '让每一份健康记录，都接续到下一步照护' }),
    ).toBeVisible()
    await page.waitForLoadState('networkidle')
    await page.screenshot({
      path: testInfo.outputPath(`home-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    })
  }
  expect(failures).toEqual([])
})
