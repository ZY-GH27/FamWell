import { expect, test } from '@playwright/test'
import { collectRuntimeFailures } from './helpers'
import { routeCases } from './routes'

const widths = [1280, 1440, 1920, 768, 375, 414, 360, 390]
const responsiveRoutes = routeCases.filter((route) => ![
  'states-removed', 'login', '403', 'error', '404',
].includes(route.slug))

for (const route of responsiveRoutes) {
  test(`逐页桌面、平板、移动端与老人模式：${route.path}`, async ({ page }, testInfo) => {
    const failures = collectRuntimeFailures(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(route.path)
    const heading = page.locator('#main-content').getByRole('heading', { name: route.heading, exact: true })
    await expect(heading).toBeVisible()

    for (const elderMode of [false, true]) {
      if (elderMode) {
        await page.getByRole('switch', { name: '老人模式' }).click()
        await expect(page.locator('html')).toHaveAttribute('data-elder-mode', 'true')
      }
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 })
        await page.waitForTimeout(100)
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
          offenders: Array.from(document.querySelectorAll<HTMLElement>('body *'))
            .map((element) => ({
              element: `${element.tagName.toLowerCase()}.${element.className}`,
              right: Math.round(element.getBoundingClientRect().right),
              width: Math.round(element.getBoundingClientRect().width),
            }))
            .filter((item) => item.right > window.innerWidth + 1)
            .slice(0, 12),
        }))
        expect(
          overflow.scrollWidth <= overflow.viewportWidth,
          `${route.path} 在 ${width}px、老人模式=${elderMode} 下整页横向溢出：${JSON.stringify(overflow)}`,
        ).toBe(true)
      }
    }
    if (['home', 'reports-confirm', 'metrics-trends', 'medications-adherence', 'visit-package'].includes(route.slug)) {
      await page.screenshot({
        path: testInfo.outputPath(`${route.slug}-390-elder.png`),
        fullPage: true,
        animations: 'disabled',
      })
    }
    expect(failures).toEqual([])
  })
}
