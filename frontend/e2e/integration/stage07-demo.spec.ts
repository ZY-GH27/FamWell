import { expect, test, type Locator, type Page } from '@playwright/test'
import { collectRuntimeFailures } from '../helpers'
import { loginPage, resetDemo } from './support'

const guideSteps = [
  { path: '/reports', heading: '体检报告' },
  { path: '/medications/instructions', heading: '医嘱录入与确认' },
  { path: '/metrics/entry', heading: '录入一段可核对的测量' },
  { path: '/weekly', heading: '健康周报' },
] as const

async function tabToGuideLink(page: Page, link: Locator) {
  for (let i = 0; i < 10; i += 1) {
    if (await link.evaluate((element) => element === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  await expect(link).toBeFocused()
}

for (const width of [390, 1440]) {
  test(`阶段 7 生产演示引导：键盘完成四步跳转（${width}px）`, async ({ page, request }) => {
    test.setTimeout(150_000)
    const failures = collectRuntimeFailures(page)
    await page.setViewportSize({ width, height: 900 })
    await resetDemo(request)
    await loginPage(page, 'zhangjianguo')

    const trigger = page.getByRole('button', { name: /演示引导$/ })
    const drawer = page.getByRole('dialog', { name: '3～5 分钟主演示路径' })
    for (const [index, step] of guideSteps.entries()) {
      await trigger.focus()
      await page.keyboard.press('Enter')
      await expect(drawer).toBeVisible()
      if (index === 0) {
        await page.keyboard.press('Escape')
        await expect(drawer).toBeHidden()
        await expect(trigger).toBeFocused()
        await page.keyboard.press('Enter')
        await expect(drawer).toBeVisible()
      }
      const link = drawer.locator(`ol a[href="${step.path}"]`)
      await tabToGuideLink(page, link)
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL(step.path)
      await expect(drawer).toBeHidden()
      await expect(page.getByRole('main').getByRole('heading', { name: step.heading, exact: true })).toBeVisible()
    }
    expect(failures).toEqual([])
  })
}

test('阶段 7 生产报告列表：真实客户端超时后重试恢复', async ({ page, request }) => {
  test.setTimeout(240_000)
  await resetDemo(request)
  await loginPage(page, 'zhangjianguo')

  const isReports = (url: URL) => url.pathname === '/api/v1/reports'
  const firstRequest = page.waitForRequest((candidate) => (
    isReports(new URL(candidate.url())) && candidate.method() === 'GET'
  ))
  let resumeRequests: () => void = () => undefined
  const stalled = new Promise<void>((resolve) => { resumeRequests = resolve })
  let timedOutAttempts = 0
  await page.route(isReports, async (route) => {
    timedOutAttempts += 1
    await stalled
    await route.abort().catch(() => undefined)
  })
  try {
    await page.locator('.sidebar').getByRole('link', { name: '体检报告', exact: true }).click()
    await firstRequest
    await expect(page.getByText('正在读取报告列表', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: '请求超时', exact: true })).toBeVisible({ timeout: 75_000 })
    expect(timedOutAttempts).toBe(2)
    await expect(page.locator('.report-record-card')).toHaveCount(0)
  } finally {
    resumeRequests()
    await page.unrouteAll({ behavior: 'wait' })
  }

  const retryResponse = page.waitForResponse((response) => (
    isReports(new URL(response.url())) && response.request().method() === 'GET'
  ))
  await page.getByRole('button', { name: '重新加载', exact: true }).click()
  const recovered = await retryResponse
  expect(recovered.status()).toBe(200)
  const body = await recovered.json()
  expect(body._mock).toBeUndefined()
  expect(body.code).toBe(0)
  expect(body.data.items.length).toBeGreaterThan(0)
  await expect(page.locator('.report-record-card')).toHaveCount(body.data.items.length)
  await expect(page.getByRole('heading', { name: '请求超时', exact: true })).toHaveCount(0)
})
