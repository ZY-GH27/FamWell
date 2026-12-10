import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { routeCases } from './routes'

const auditedRoutes = routeCases.filter((route) => ![
  'states-removed', 'login', '403', 'error', '404',
].includes(route.slug))

for (const route of auditedRoutes) {
  test(`axe 主要页面：${route.path}`, async ({ page }, testInfo) => {
    await page.goto(route.path)
    await expect(
      page.locator('#main-content').getByRole('heading', { name: route.heading, exact: true }),
    ).toBeVisible()
    await page.waitForLoadState('networkidle')
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    const serious = results.violations.filter((violation) =>
      violation.impact === 'critical' || violation.impact === 'serious',
    )
    await testInfo.attach('axe-results.json', {
      body: JSON.stringify(results.violations, null, 2),
      contentType: 'application/json',
    })
    expect(serious, JSON.stringify(serious, null, 2)).toEqual([])
  })
}
