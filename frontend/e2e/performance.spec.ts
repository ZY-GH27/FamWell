import { expect, test } from '@playwright/test'

test('Mock 首页与主要路由可及时交互并输出实测值', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('heading', { name: '让每一份健康记录，都接续到下一步照护' })
    .waitFor()
  const metrics = await page.evaluate(() => {
    const navigation = performance.getEntriesByType(
      'navigation',
    )[0] as PerformanceNavigationTiming
    return {
      requestCount: performance.getEntriesByType('resource').length + 1,
      domContentLoadedMs: Math.round(navigation.domContentLoadedEventEnd),
      loadMs: Math.round(navigation.loadEventEnd),
    }
  })
  console.log(`[FE-01 dev:mock 首页加载] ${JSON.stringify(metrics)}`)
  expect(metrics.domContentLoadedMs).toBeLessThanOrEqual(10_000)

  const startedAt = Date.now()
  await page.getByRole('link', { name: '体检报告', exact: true }).click()
  await expect(
    page.locator('#main-content').getByRole('heading', { name: '体检报告', exact: true }),
  ).toBeVisible()
  await expect(page.getByText('张家合成体检报告', { exact: true })).toBeVisible()
  console.log(`[FE-01 报告路由交互] ${Date.now() - startedAt} ms`)
})
